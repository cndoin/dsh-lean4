import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { apply } from '../lib/index.js';
import { LeanLspClient } from '../lib/lsp-client.js';
import { LeanLspPool } from '../lib/lsp-pool.js';
import { resolveWorkspace } from '../lib/tools.js';
import { checkLean, runLakeCommand } from '../lib/verifier.js';

const rootDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const mockServerPath = fileURLToPath(new URL('./mock-lean-lsp.mjs', import.meta.url));

function tempDir(t, prefix = 'dsh-lean4-040-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
}

test('package manifest declares DSH 0.4.0-rc.2 compatibility and release metadata', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '0.3.0');
  assert.equal(pkg.engines.node, '>=22');
  assert.equal(pkg.engines.dsh, '^0.4.0-rc.2');
  assert.equal(pkg.dsh?.manifestVersion, 1);
  assert.equal(pkg.dsh.compatibility.dshReleases['0.4.0-rc.2'], 'compatible');
  assert.equal(Object.hasOwn(pkg.dsh.compatibility.dshReleases, '0.3.0-rc.1'), false);
  assert.equal(pkg.exports['./client'], './client.js');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.deepEqual(pkg.dsh.client.inject, [
    '@deepseek-ai/dsh-client-ui-settings',
    '@deepseek-ai/dsh-client-ui-sidebar-right',
  ]);

  const changelog = fs.readFileSync(path.join(rootDir, 'CHANGELOG.md'), 'utf8');
  const start = changelog.indexOf('## [0.3.0]');
  assert.notEqual(start, -1, 'CHANGELOG must lead with the 0.3.0 release');
  const end = changelog.indexOf('## [0.2.0]', start);
  const section = changelog.slice(start, end === -1 ? undefined : end);
  assert.match(section, /0\.4\.0-rc\.2/);
  assert.match(section, /workingDirectory/);
});

test('resolveWorkspace uses DSH 0.4 workingDirectory.ensure and resolves relative workspace against the session directory', async (t) => {
  const tmp = tempDir(t);
  const sessionDir = path.join(tmp, 'session');
  const oldDir = path.join(tmp, 'old');
  const absDir = path.join(tmp, 'abs');
  for (const dir of [sessionDir, oldDir, absDir]) fs.mkdirSync(dir);

  const controller = new AbortController();
  const calls = [];
  const workingDirectory = {
    async ensure(agent, signal) {
      calls.push({ agent, signal });
      return sessionDir;
    },
  };
  const agent = { id: 'agent-1', session: { header: { cwd: oldDir } } };
  const exec = { agent, signal: controller.signal };

  // The effective Session directory wins over the original header cwd.
  assert.equal(await resolveWorkspace({}, exec, {}, workingDirectory), path.resolve(sessionDir));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].agent, agent);
  assert.equal(calls[0].signal, controller.signal);

  // A relative workspace argument resolves against the Session directory.
  assert.equal(
    await resolveWorkspace({ workspace: 'sub/dir' }, exec, {}, workingDirectory),
    path.resolve(sessionDir, 'sub/dir'),
  );
  assert.equal(calls.length, 2);

  // An absolute workspace argument is used as-is without asking the service.
  assert.equal(await resolveWorkspace({ workspace: absDir }, exec, {}, workingDirectory), path.resolve(absDir));
  assert.equal(calls.length, 2);

  // Legacy context fields stay as fallbacks for direct calls without the service.
  assert.equal(
    await resolveWorkspace({}, { agent: { session: { header: { cwd: oldDir } } } }, {}),
    path.resolve(oldDir),
  );
  assert.equal(await resolveWorkspace({}, { cwd: oldDir }, {}), path.resolve(oldDir));
  assert.equal(await resolveWorkspace({}, {}, { defaultWorkspace: oldDir }), path.resolve(oldDir));
});

test('resolveWorkspace falls back to workingDirectory.get when ensure is unavailable or fails', async (t) => {
  const tmp = tempDir(t);
  const sessionDir = path.join(tmp, 'session');
  const oldDir = path.join(tmp, 'old');
  fs.mkdirSync(sessionDir);
  fs.mkdirSync(oldDir);

  const getOnly = { get: (session) => (session.id === 's1' ? sessionDir : '') };
  assert.equal(
    await resolveWorkspace({}, { agent: { session: { id: 's1', header: { cwd: oldDir } } } }, {}, getOnly),
    path.resolve(sessionDir),
  );

  const failingEnsure = {
    async ensure() {
      throw new Error('directory is temporarily missing');
    },
    get: () => sessionDir,
  };
  assert.equal(
    await resolveWorkspace({}, { agent: { session: { header: { cwd: oldDir } } } }, {}, failingEnsure),
    path.resolve(sessionDir),
  );
});

test('plugin tools resolve the Session directory once per call and rethrow aborts instead of returning failures', async (t) => {
  const tmp = tempDir(t);
  const sessionDir = path.join(tmp, 'session');
  const oldDir = path.join(tmp, 'old');
  fs.mkdirSync(sessionDir);
  fs.mkdirSync(oldDir);

  const tools = new Map();
  const listeners = new Map();
  const effectDisposers = [];
  const ensureCalls = [];
  const workingDirectoryService = {
    async ensure(agent, signal) {
      ensureCalls.push({ agent, signal });
      return sessionDir;
    },
  };
  let readingInjectedService = false;
  const ctx = {
    tools: {
      register(def) {
        tools.set(def.name, def);
        return () => tools.delete(def.name);
      },
    },
    // Cordis forbids reading a Service before declaring it with ctx.inject.
    get workingDirectory() {
      if (!readingInjectedService) {
        throw new Error('cannot get property "workingDirectory" without inject');
      }
      return workingDirectoryService;
    },
    inject(deps, cb) {
      if (!deps.includes('workingDirectory')) return;
      const previous = readingInjectedService;
      readingInjectedService = true;
      try {
        cb(ctx);
      } finally {
        readingInjectedService = previous;
      }
    },
    effect(fn) {
      const result = fn();
      if (typeof result === 'function') effectDisposers.push(result);
      return result;
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    },
    emit(event) {
      for (const fn of listeners.get(event) || []) fn();
      if (event === 'dispose') {
        return Promise.all(
          effectDisposers.splice(0).reverse().map((dispose) => Promise.resolve().then(() => dispose())),
        ).then(() => undefined);
      }
    },
  };

  apply(ctx, {
    configPath: path.join(tmp, 'config.json'),
    env: { PATH: '' },
    elanHome: path.join(tmp, 'no-elan'),
  });
  t.after(() => ctx.emit('dispose'));

  assert.deepEqual(Array.from(tools.keys()).sort(), ['lean_check', 'lean_env_status', 'lean_goal', 'lean_hover', 'lean_lake']);
  // No `host` declaration means local-only in DSH 0.4: a remote execution-host call is refused by the Host.
  for (const def of tools.values()) assert.equal(def.host, undefined);

  const controller = new AbortController();
  const agent = { id: 'agent-1', session: { header: { cwd: oldDir } } };
  const exec = { agent, signal: controller.signal, cwd: tmp };

  const envResult = await tools.get('lean_env_status').execute({}, exec);
  assert.equal(envResult.ok, true);
  assert.equal(envResult.project.workspace, path.resolve(sessionDir));
  assert.equal(ensureCalls.length, 1);
  assert.equal(ensureCalls[0].agent, agent);
  assert.equal(ensureCalls[0].signal, controller.signal);

  const missing = await tools.get('lean_check').execute({ code: 'theorem t : True := trivial' }, exec);
  assert.equal(missing.status, 'lean_not_installed');
  // The wrapper resolves once and the tool body reuses that value.
  assert.equal(ensureCalls.length, 2);

  const aborted = new AbortController();
  aborted.abort(new Error('tool cancelled by user'));
  await assert.rejects(
    () => tools.get('lean_env_status').execute({}, { agent, signal: aborted.signal }),
    /tool cancelled by user/,
  );
  await assert.rejects(
    () => tools.get('lean_check').execute({ code: 'theorem t : True := trivial' }, { agent, signal: aborted.signal }),
    /tool cancelled by user/,
  );
  assert.equal(ensureCalls.length, 2, 'pre-aborted calls must not touch workingDirectory.ensure');
});

test('LeanLspClient.waitForElaboration rejects on abort and removes its waiter', async () => {
  const client = new LeanLspClient({ command: process.execPath, cwd: os.tmpdir(), clientInfoVersion: '0.3.0' });
  const uri = 'file:///dsh-lean4-abort-wait.lean';
  const controller = new AbortController();
  const pending = client.waitForElaboration(uri, { timeoutMs: 60000, signal: controller.signal });
  const timer = setTimeout(() => controller.abort(new Error('cancelled by test')), 10);
  try {
    await assert.rejects(pending, /cancelled by test/);
  } finally {
    clearTimeout(timer);
  }
  const rec = client.documents.get(uri);
  assert.ok(rec);
  assert.equal(rec.waiters.size, 0);
});

test('checkLean rejects an already aborted signal before touching the pool', async () => {
  const controller = new AbortController();
  controller.abort(new Error('cancelled check'));
  let touched = false;
  const pool = {
    withWorkspace() {
      touched = true;
      throw new Error('pool must not be called after abort');
    },
  };
  await assert.rejects(
    () => checkLean({ pool, workspace: os.tmpdir(), code: 'theorem t : True := trivial', signal: controller.signal }),
    /cancelled check/,
  );
  assert.equal(touched, false);
});

test('LeanLspPool.withWorkspace rejects a queued call on abort without running it', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-lean4-040-pool-'));
  const pool = new LeanLspPool({
    resolveCommand: () => ({ command: process.execPath, args: [mockServerPath], mode: 'mock-lsp' }),
  });

  let releaseGate;
  const gate = new Promise((resolve) => {
    releaseGate = resolve;
  });
  try {
    const first = pool.withWorkspace(tmp, {}, async () => {
      await gate;
      return 'first-done';
    });

    let secondRan = false;
    const controller = new AbortController();
    const second = pool.withWorkspace(tmp, {}, async () => {
      secondRan = true;
      return 'second-done';
    }, controller.signal);

    // Give the first call time to acquire the mock server and enter its callback.
    await new Promise((resolve) => setTimeout(resolve, 150));
    controller.abort(new Error('queued call cancelled'));
    await assert.rejects(second, /queued call cancelled/);

    releaseGate();
    assert.equal(await first, 'first-done');
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(secondRan, false);
  } finally {
    releaseGate();
    // Stop the mock server before deleting its working directory.
    await pool.disposeAll();
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
});

test('runLakeCommand forwards the abort signal and reports cancellation instead of a timeout result', async (t) => {
  const tmp = tempDir(t);
  const fakeLake = path.join(tmp, process.platform === 'win32' ? 'lake.exe' : 'lake');
  fs.writeFileSync(fakeLake, 'stub', 'utf8');
  if (process.platform !== 'win32') fs.chmodSync(fakeLake, 0o755);

  const controller = new AbortController();
  const pending = runLakeCommand({
    workspace: tmp,
    action: 'build',
    config: { lakePath: fakeLake },
    signal: controller.signal,
    execFileFn: (_bin, _args, opts, cb) => {
      assert.equal(opts.signal, controller.signal);
      opts.signal.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.code = 'ABORT_ERR';
        err.killed = true;
        err.signal = 'SIGTERM';
        cb(err, '', '');
      }, { once: true });
    },
  });
  controller.abort(new Error('cancel lake build'));
  await assert.rejects(pending, /cancel lake build/);
});

test('client plugin owns its stylesheet through ctx.effect and tab body key matches the tab definition id', () => {
  const clientCode = fs.readFileSync(path.join(rootDir, 'client.js'), 'utf8');
  let loadedModule = null;
  const createdElements = [];
  const sandbox = {
    document: {
      head: {
        appendChild(el) {
          el.appended = true;
        },
      },
      getElementById(id) {
        return createdElements.find((el) => el.id === id && !el.removed) || null;
      },
      createElement() {
        const el = {
          id: '',
          textContent: '',
          removed: false,
          remove() {
            this.removed = true;
          },
        };
        createdElements.push(el);
        return el;
      },
    },
    window: {
      __ModuleLoader__: {
        load(mod) {
          loadedModule = mod;
        },
      },
    },
  };
  vm.runInNewContext(clientCode, sandbox);
  assert.equal(loadedModule.id, 'dsh-lean4');

  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useCallback: (fn) => fn,
    useEffect: () => {},
    useRef: (init) => ({ current: init }),
    useState: (init) => [init, () => {}],
  };
  const plugin = loadedModule.factory((id) => {
    assert.equal(id, 'react');
    return fakeReact;
  });

  const registeredSlots = [];
  const registeredTabTypes = [];
  const effects = [];
  const mockClientCtx = {
    slots: {
      inject(slotName, factoryFn) {
        const res = factoryFn();
        if (res && typeof res[Symbol.iterator] === 'function') {
          for (const item of res) registeredSlots.push({ slotName, ...item });
        } else if (res) {
          registeredSlots.push({ slotName, ...res });
        }
        return () => {};
      },
      register(meta, Component) {
        return { meta, Component };
      },
    },
    sidebarRightTabs: {
      register(def) {
        registeredTabTypes.push(def);
        return () => {};
      },
    },
    inject(deps, cb) {
      if (deps.every((dep) => mockClientCtx[dep])) cb(mockClientCtx);
    },
    effect(fn, label) {
      const cleanup = fn();
      if (typeof cleanup === 'function') effects.push({ label, cleanup });
      return cleanup;
    },
  };

  plugin.apply(mockClientCtx);

  const styleEffects = effects.filter((e) => e.label === 'dsh-lean4: styles');
  assert.equal(styleEffects.length, 1);
  const styles = createdElements.filter((el) => el.id === 'dsh-lean4-styles');
  assert.equal(styles.length, 1);
  assert.equal(styles[0].appended, true);
  assert.match(styles[0].textContent, /\.dsh-lean4-root/);

  assert.equal(registeredTabTypes.length, 1);
  const tabDef = registeredTabTypes[0];
  assert.equal(tabDef.id, 'dsh-lean4');
  assert.equal(tabDef.kind, 'lean4');
  assert.equal(tabDef.priority, 'extension');
  assert.equal(tabDef.title('sidebar://lean4'), 'Lean 4 运行状态');

  const sidebarSlot = registeredSlots.find((s) => s.slotName === 'sidebar.right.pane.tab');
  assert.ok(sidebarSlot);
  assert.equal(sidebarSlot.meta.key, tabDef.id);

  // DSH 0.4 replaces plugin modules live; unloading must remove the injected style.
  styleEffects[0].cleanup();
  assert.equal(sandbox.document.getElementById('dsh-lean4-styles'), null);
  assert.equal(styles[0].removed, true);
});
