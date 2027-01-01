import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { LeanLspPool } from '../lib/lsp-pool.js';
import {
  checkLean,
  evaluateVerification,
  normalizeDiagnostics,
  queryGoal,
  queryHover,
  runLakeCommand,
  stripLeanCommentsAndStrings,
} from '../lib/verifier.js';

const mockServerPath = fileURLToPath(new URL('./mock-lean-lsp.mjs', import.meta.url));

function createMockPool() {
  return new LeanLspPool({
    resolveCommand: () => ({
      command: process.execPath,
      args: [mockServerPath],
      mode: 'mock-lsp',
    }),
  });
}

test('stripLeanCommentsAndStrings ignores comments, nested block comments, and strings', () => {
  const code = `
    -- sorry in line comment
    /- sorry /- nested sorry -/ still comment admit -/
    def msg := "sorry admit"
    theorem ok : True := trivial
  `;
  const stripped = stripLeanCommentsAndStrings(code);
  assert.equal(/\bsorry\b/.test(stripped), false);
  assert.equal(/\badmit\b/.test(stripped), false);
  assert.equal(/\btrivial\b/.test(stripped), true);
});

test('evaluateVerification handles errors and strict vs lenient sorry', () => {
  const raw = normalizeDiagnostics([
    { range: { start: { line: 1, character: 2 }, end: { line: 1, character: 7 } }, severity: 2, message: "declaration uses 'sorry'" },
  ]);
  assert.equal(raw[0].line, 2);
  assert.equal(raw[0].column, 3);

  const strict = evaluateVerification(raw, 'theorem a : True := by sorry', { allowSorry: false });
  assert.equal(strict.verified, false);
  assert.equal(strict.sorryDetected, true);

  const lenient = evaluateVerification(raw, 'theorem a : True := by sorry', { allowSorry: true });
  assert.equal(lenient.verified, true);
});

test('LeanLspPool + verifier handle Unicode UTF-8 Content-Length, pass/error/sorry, goal, hover, reuse, and crash recovery', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-lean4-test-'));
  const pool = createMockPool();
  t.after(async () => {
    await pool.disposeAll();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // 1. Verified proof with Unicode math & CJK comments
  const passRes = await checkLean({
    pool,
    workspace: tmpDir,
    code: '-- 中文注释 ∀ ∃ → ⊢ ℕ\ntheorem add_zero_nat (n : ℕ) : n + 0 = n := by simp',
    allowSorry: false,
  });
  assert.equal(passRes.ok, true);
  assert.equal(passRes.verified, true);
  assert.equal(passRes.status, 'verified');
  assert.equal(passRes.errorCount, 0);

  const statusAfterFirst = pool.getStatus();
  assert.equal(statusAfterFirst.activeCount, 1);
  const firstPid = statusAfterFirst.servers[0].pid;

  // 2. Failing proof with 1-based line diagnostics (reusing same PID)
  const failRes = await checkLean({
    pool,
    workspace: tmpDir,
    code: 'theorem broken : 1 = 2 := by\n  -- ERROR_AT_LINE\n  rfl',
  });
  assert.equal(failRes.verified, false);
  assert.equal(failRes.status, 'failed');
  assert.equal(failRes.errorCount, 1);
  assert.equal(failRes.diagnostics[0].line, 2);
  assert.equal(pool.getStatus().servers[0].pid, firstPid);

  // 3. Strict sorry rejection
  const sorryRes = await checkLean({
    pool,
    workspace: tmpDir,
    code: 'theorem todo : 1 = 1 := by\n  sorry',
    allowSorry: false,
  });
  assert.equal(sorryRes.verified, false);
  assert.equal(sorryRes.status, 'contains_sorry');

  // 4. Tactic goal & Term goal fallback
  const tacticGoal = await queryGoal({
    pool,
    workspace: tmpDir,
    code: 'theorem g (n : ℕ) : n + 0 = n := by\n  simp',
    line: 2,
    column: 3,
  });
  assert.equal(tacticGoal.ok, true);
  assert.equal(tacticGoal.goalMode, 'tactic');
  assert.match(tacticGoal.rendered, /n \+ 0 = n/);

  const termGoal = await queryGoal({
    pool,
    workspace: tmpDir,
    code: '-- NO_TACTIC_GOAL\ntheorem g (n : ℕ) : n + 0 = n := rfl',
    line: 2,
    column: 34,
  });
  assert.equal(termGoal.ok, true);
  assert.equal(termGoal.goalMode, 'term');
  assert.match(termGoal.rendered, /∀ \(n : ℕ\)/);

  // 5. Hover info
  const hoverRes = await queryHover({
    pool,
    workspace: tmpDir,
    code: 'example (n : ℕ) := Nat.add_zero n',
    line: 1,
    column: 22,
  });
  assert.equal(hoverRes.ok, true);
  assert.match(hoverRes.contents, /Nat\.add_zero/);

  // 6. Simulate server crash and verify next call auto-recovers with new PID
  await assert.rejects(
    () => checkLean({ pool, workspace: tmpDir, code: '-- CRASH_ON_SYNC' }),
    /进程已退出|LSP/,
  );

  const recovered = await checkLean({
    pool,
    workspace: tmpDir,
    code: 'theorem recovered : True := trivial',
  });
  assert.equal(recovered.verified, true);
  const secondPid = pool.getStatus().servers[0].pid;
  assert.notEqual(secondPid, firstPid);
});

test('runLakeCommand enforces allowlist and safe targets', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-lean4-lake-'));
  const fakeLake = path.join(tmpDir, process.platform === 'win32' ? 'lake.exe' : 'lake');
  fs.writeFileSync(fakeLake, 'stub', 'utf8');
  // On POSIX a file is only executable if its mode says so, and isExecutableFile() checks X_OK
  // rather than merely existing — correctly, because a non-executable file cannot be run. Without
  // this the stub fails the lookup, runLakeCommand returns "lake not installed", and the injected
  // execFileFn below is never called. On Windows any regular file counts, which is why this test
  // passed there and failed on CI.
  if (process.platform !== 'win32') {
    fs.chmodSync(fakeLake, 0o755);
  }
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  await assert.rejects(
    () => runLakeCommand({ workspace: tmpDir, action: 'evil_shell', config: { lakePath: fakeLake } }),
    /不支持的 lake action/,
  );

  await assert.rejects(
    () => runLakeCommand({ workspace: tmpDir, action: 'build', target: '../foo;whoami', config: { lakePath: fakeLake } }),
    /非法的 Lake target/,
  );

  let capturedArgs = null;
  const res = await runLakeCommand({
    workspace: tmpDir,
    action: 'cache_get',
    target: 'Mathlib.Data.Nat.Basic',
    config: { lakePath: fakeLake },
    execFileFn: (_bin, args, opts, cb) => {
      capturedArgs = { args, shell: opts.shell };
      cb(null, 'cache downloaded\n', '');
    },
  });

  assert.equal(res.ok, true);
  assert.deepEqual(capturedArgs.args, ['exe', 'cache', 'get', 'Mathlib.Data.Nat.Basic']);
  assert.equal(capturedArgs.shell, false);

  let printPathsArgs = null;
  const paths = await runLakeCommand({
    workspace: tmpDir,
    action: 'print_paths',
    config: { lakePath: fakeLake },
    execFileFn: (_bin, args, opts, cb) => {
      printPathsArgs = args;
      cb(null, 'LEAN_SYSROOT=/fake/lean\n', '');
    },
  });
  assert.equal(paths.ok, true);
  // Bare `lake env` prints NAME=VALUE pairs without a platform-specific printenv.
  assert.deepEqual(printPathsArgs, ['env']);
  assert.match(paths.stdout, /LEAN_SYSROOT=/);
});
