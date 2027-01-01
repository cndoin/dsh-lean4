import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { abortError, throwIfAborted } from './abort.js';
import { detectProjectInfo, INSTALL_GUIDE, resolveExecutables } from './env.js';

const SEVERITY_MAP = {
  1: 'error',
  2: 'warning',
  3: 'information',
  4: 'hint',
};

const SAFE_TARGET_RE = /^[A-Za-z0-9_./\\:-]+$/;

/**
 * Strip Lean 4 line comments (`--`), nested block comments (`/- ... -/`),
 * and string literals so fallback `sorry`/`admit` checks ignore non-code text.
 * @param {string} source
 * @returns {string}
 */
export function stripLeanCommentsAndStrings(source) {
  const text = String(source || '');
  let out = '';
  let i = 0;
  let blockDepth = 0;

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (blockDepth > 0) {
      if (ch === '/' && next === '-') {
        blockDepth += 1;
        out += '  ';
        i += 2;
        continue;
      }
      if (ch === '-' && next === '/') {
        blockDepth -= 1;
        out += '  ';
        i += 2;
        continue;
      }
      out += ch === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }

    if (ch === '/' && next === '-') {
      blockDepth = 1;
      out += '  ';
      i += 2;
      continue;
    }

    if (ch === '-' && next === '-') {
      while (i < text.length && text[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }

    if (ch === '"') {
      out += ' ';
      i += 1;
      while (i < text.length) {
        if (text[i] === '\\' && i + 1 < text.length) {
          out += '  ';
          i += 2;
          continue;
        }
        if (text[i] === '"') {
          out += ' ';
          i += 1;
          break;
        }
        out += text[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Convert 0-based LSP diagnostics into 1-based normalized diagnostics.
 * @param {Array<any>} rawDiagnostics
 */
export function normalizeDiagnostics(rawDiagnostics = []) {
  if (!Array.isArray(rawDiagnostics)) return [];
  return rawDiagnostics.map((d) => {
    const start = d?.range?.start || { line: 0, character: 0 };
    const end = d?.range?.end || start;
    return {
      severity: SEVERITY_MAP[d?.severity] || 'error',
      line: Number(start.line || 0) + 1,
      column: Number(start.character || 0) + 1,
      endLine: Number(end.line || 0) + 1,
      endColumn: Number(end.character || 0) + 1,
      message: String(d?.message || '').trim(),
    };
  });
}

/**
 * Evaluate verification pass/fail from diagnostics and source text.
 * @param {Array<ReturnType<typeof normalizeDiagnostics>[number]>} diagnostics
 * @param {string} code
 * @param {{ allowSorry?: boolean }} [options]
 */
export function evaluateVerification(diagnostics, code, options = {}) {
  const allowSorry = Boolean(options.allowSorry);
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  let diagSorryCount = 0;

  for (const d of diagnostics) {
    if (d.severity === 'error') errorCount += 1;
    else if (d.severity === 'warning') warningCount += 1;
    else infoCount += 1;

    if (/uses\s+['`]?sorry['`]?|\bsorry\b|\badmit\b/i.test(d.message)) {
      diagSorryCount += 1;
    }
  }

  const stripped = stripLeanCommentsAndStrings(code);
  const codeMatches = stripped.match(/\b(?:sorry|admit)\b/g);
  const codeSorryCount = codeMatches ? codeMatches.length : 0;
  const sorryCount = Math.max(diagSorryCount, codeSorryCount);
  const verified = errorCount === 0 && (allowSorry || sorryCount === 0);

  return {
    verified,
    errorCount,
    warningCount,
    infoCount,
    sorryCount,
    sorryDetected: sorryCount > 0,
    allowSorry,
  };
}

/**
 * Resolve document URI and text from workspace, filePath, and optional inline code.
 * @param {{ workspace: string, filePath?: string, code?: string }} params
 */
export function resolveTargetDocument({ workspace, filePath, code }) {
  const baseDir = path.resolve(workspace || process.cwd());
  if (filePath && String(filePath).trim()) {
    const resolvedPath = path.isAbsolute(filePath)
      ? path.resolve(filePath)
      : path.resolve(baseDir, filePath);
    let source = typeof code === 'string' ? code : null;
    if (source === null) {
      if (!fs.existsSync(resolvedPath)) {
        throw new Error(`找不到 Lean 文件: ${resolvedPath}`);
      }
      source = fs.readFileSync(resolvedPath, 'utf8');
    }
    return {
      filePath: resolvedPath,
      uri: pathToFileURL(resolvedPath).href,
      text: source,
      isScratch: false,
    };
  }

  if (typeof code === 'string') {
    const scratchPath = path.join(baseDir, '.dsh-lean4-scratch.lean');
    return {
      filePath: scratchPath,
      uri: pathToFileURL(scratchPath).href,
      text: code,
      isScratch: true,
    };
  }

  throw new Error('必须提供 filePath 或 code 参数之一');
}

function formatDiagnosticsSummary(diagnostics) {
  if (!diagnostics.length) return '无诊断信息。';
  return diagnostics
    .map((d) => `[${d.severity}] L${d.line}:C${d.column} ${d.message}`)
    .join('\n');
}

function toNotInstalledResult(kind, extra = {}) {
  return {
    ok: false,
    status: 'lean_not_installed',
    ...extra,
    installGuide: INSTALL_GUIDE,
    text:
      `当前机器未检测到 Lean 4 工具链，无法执行 ${kind}。\n` +
      `Windows 安装命令（PowerShell）：\n  ${INSTALL_GUIDE.windows}\n` +
      `macOS / Linux 安装命令：\n  ${INSTALL_GUIDE.unix}\n` +
      `${INSTALL_GUIDE.note}`,
  };
}

/**
 * Verify a Lean 4 file or inline code snippet via the pooled LSP server.
 */
export async function checkLean({
  pool,
  workspace,
  filePath,
  code,
  allowSorry,
  timeoutMs,
  signal,
  config = {},
}) {
  throwIfAborted(signal);
  const resolvedWorkspace = path.resolve(workspace || config.defaultWorkspace || process.cwd());
  const doc = resolveTargetDocument({ workspace: resolvedWorkspace, filePath, code });
  const effectiveAllowSorry = allowSorry !== undefined ? Boolean(allowSorry) : Boolean(config.allowSorry);
  const effectiveTimeout = timeoutMs || config.lspTimeoutMs || 30000;

  try {
    return await pool.withWorkspace(resolvedWorkspace, config, async ({ client, project, mode }) => {
      client.syncDocument(doc.uri, doc.text);
      const { diagnostics: rawDiagnostics, timedOut } = await client.waitForElaboration(doc.uri, {
        timeoutMs: effectiveTimeout,
        signal,
      });

      const diagnostics = normalizeDiagnostics(rawDiagnostics);
      const evalResult = evaluateVerification(diagnostics, doc.text, { allowSorry: effectiveAllowSorry });
      const verified = !timedOut && evalResult.verified;

      let statusLabel = verified ? 'verified' : 'failed';
      if (timedOut) statusLabel = 'timeout';
      else if (evalResult.errorCount === 0 && evalResult.sorryDetected && !effectiveAllowSorry) {
        statusLabel = 'contains_sorry';
      }

      const header = verified
        ? `Lean 4 验证通过 (${statusLabel}) — ${doc.isScratch ? 'inline code' : doc.filePath}`
        : `Lean 4 验证未通过 (${statusLabel}) — errors: ${evalResult.errorCount}, warnings: ${evalResult.warningCount}, sorry: ${evalResult.sorryCount}`;

      return {
        ok: true,
        status: statusLabel,
        verified,
        timedOut,
        mode,
        projectRoot: project.projectRoot,
        filePath: doc.isScratch ? '' : doc.filePath,
        ...evalResult,
        diagnostics,
        text: `${header}\n${formatDiagnosticsSummary(diagnostics)}`,
      };
    }, signal);
  } catch (err) {
    if (signal?.aborted) throw abortError(signal);
    if (err?.code === 'LEAN_NOT_INSTALLED') {
      return toNotInstalledResult('lean_check', { verified: false, errorCount: 0, warningCount: 0, sorryCount: 0, diagnostics: [] });
    }
    throw err;
  }
}

function formatGoalResult(plainGoal, plainTermGoal) {
  if (plainGoal && typeof plainGoal.rendered === 'string' && plainGoal.rendered.trim()) {
    return {
      mode: 'tactic',
      goals: Array.isArray(plainGoal.goals) ? plainGoal.goals : [],
      rendered: plainGoal.rendered,
      termGoal: plainTermGoal?.goal || '',
    };
  }
  if (plainGoal && Array.isArray(plainGoal.goals)) {
    const rendered = plainGoal.goals.length ? plainGoal.goals.join('\n\n') : 'no goals';
    return {
      mode: 'tactic',
      goals: plainGoal.goals,
      rendered,
      termGoal: plainTermGoal?.goal || '',
    };
  }
  if (plainTermGoal && typeof plainTermGoal.goal === 'string' && plainTermGoal.goal.trim()) {
    return {
      mode: 'term',
      goals: [plainTermGoal.goal],
      rendered: plainTermGoal.goal,
      termGoal: plainTermGoal.goal,
    };
  }
  return {
    mode: 'none',
    goals: [],
    rendered: '当前位置没有活跃的 proof goal（可能位于非证明上下文或已全部证完）。',
    termGoal: '',
  };
}

/**
 * Query Lean 4 tactic/term goal at 1-based line and column.
 */
export async function queryGoal({
  pool,
  workspace,
  filePath,
  code,
  line,
  column = 1,
  timeoutMs,
  signal,
  config = {},
}) {
  throwIfAborted(signal);
  const lineNum = Math.max(1, Math.round(Number(line) || 1));
  const colNum = Math.max(1, Math.round(Number(column) || 1));
  const position = { line: lineNum - 1, character: colNum - 1 };
  const resolvedWorkspace = path.resolve(workspace || config.defaultWorkspace || process.cwd());
  const doc = resolveTargetDocument({ workspace: resolvedWorkspace, filePath, code });
  const effectiveTimeout = timeoutMs || config.lspTimeoutMs || 30000;

  try {
    return await pool.withWorkspace(resolvedWorkspace, config, async ({ client, project, mode }) => {
      client.syncDocument(doc.uri, doc.text);
      await client.waitForElaboration(doc.uri, { timeoutMs: effectiveTimeout, signal });

      const [tacticRes, termRes] = await Promise.allSettled([
        client.plainGoal(doc.uri, position, effectiveTimeout, signal),
        client.plainTermGoal(doc.uri, position, effectiveTimeout, signal),
      ]);
      throwIfAborted(signal);

      const plainGoal = tacticRes.status === 'fulfilled' ? tacticRes.value : null;
      const plainTermGoal = termRes.status === 'fulfilled' ? termRes.value : null;
      const formatted = formatGoalResult(plainGoal, plainTermGoal);

      return {
        ok: true,
        status: 'ok',
        lspMode: mode,
        projectRoot: project.projectRoot,
        line: lineNum,
        column: colNum,
        goalMode: formatted.mode,
        goals: formatted.goals,
        rendered: formatted.rendered,
        termGoal: formatted.termGoal,
        text: `L${lineNum}:C${colNum} (${formatted.mode}):\n${formatted.rendered}`,
      };
    }, signal);
  } catch (err) {
    if (signal?.aborted) throw abortError(signal);
    if (err?.code === 'LEAN_NOT_INSTALLED') {
      return toNotInstalledResult('lean_goal', { line: lineNum, column: colNum, goalMode: 'none', goals: [], rendered: '' });
    }
    throw err;
  }
}

function extractHoverText(hoverResult) {
  if (!hoverResult || !hoverResult.contents) return '';
  const { contents } = hoverResult;
  if (typeof contents === 'string') return contents;
  if (Array.isArray(contents)) {
    return contents
      .map((item) => (typeof item === 'string' ? item : item?.value || ''))
      .filter(Boolean)
      .join('\n\n');
  }
  if (typeof contents === 'object' && typeof contents.value === 'string') {
    return contents.value;
  }
  return '';
}

/**
 * Query Lean 4 type/docstring hover info at 1-based line and column.
 */
export async function queryHover({
  pool,
  workspace,
  filePath,
  code,
  line,
  column = 1,
  timeoutMs,
  signal,
  config = {},
}) {
  throwIfAborted(signal);
  const lineNum = Math.max(1, Math.round(Number(line) || 1));
  const colNum = Math.max(1, Math.round(Number(column) || 1));
  const position = { line: lineNum - 1, character: colNum - 1 };
  const resolvedWorkspace = path.resolve(workspace || config.defaultWorkspace || process.cwd());
  const doc = resolveTargetDocument({ workspace: resolvedWorkspace, filePath, code });
  const effectiveTimeout = timeoutMs || config.lspTimeoutMs || 30000;

  try {
    return await pool.withWorkspace(resolvedWorkspace, config, async ({ client, project, mode }) => {
      client.syncDocument(doc.uri, doc.text);
      await client.waitForElaboration(doc.uri, { timeoutMs: effectiveTimeout, signal });

      const hoverResult = await client.hover(doc.uri, position, effectiveTimeout, signal);
      const contents = extractHoverText(hoverResult).trim();

      return {
        ok: true,
        status: 'ok',
        lspMode: mode,
        projectRoot: project.projectRoot,
        line: lineNum,
        column: colNum,
        contents,
        text: contents
          ? `L${lineNum}:C${colNum} Hover:\n${contents}`
          : `L${lineNum}:C${colNum} 无可用的类型或文档悬停信息。`,
      };
    }, signal);
  } catch (err) {
    if (signal?.aborted) throw abortError(signal);
    if (err?.code === 'LEAN_NOT_INSTALLED') {
      return toNotInstalledResult('lean_hover', { line: lineNum, column: colNum, contents: '' });
    }
    throw err;
  }
}

export const LAKE_ACTIONS = Object.freeze(['build', 'cache_get', 'env_lean', 'print_paths']);

function validateLakeTarget(target) {
  if (target === undefined || target === null || String(target).trim() === '') {
    return '';
  }
  const clean = String(target).trim();
  if (!SAFE_TARGET_RE.test(clean) || clean.includes('..') || clean.startsWith('-')) {
    throw new Error(`非法的 Lake target 参数: ${clean}`);
  }
  return clean;
}

/**
 * Run an allowlisted Lake command safely without invoking a shell.
 */
export async function runLakeCommand({
  workspace,
  action,
  target,
  timeoutMs,
  config = {},
  execFileFn = execFile,
  env,
  elanHome,
  signal,
}) {
  throwIfAborted(signal);
  if (!LAKE_ACTIONS.includes(action)) {
    throw new Error(`不支持的 lake action: ${action}（允许: ${LAKE_ACTIONS.join(', ')}）`);
  }

  const cleanTarget = validateLakeTarget(target);
  const resolvedWorkspace = path.resolve(workspace || config.defaultWorkspace || process.cwd());
  const project = detectProjectInfo(resolvedWorkspace);
  const executables = resolveExecutables(config, { env, elanHome });

  if (!executables.lake.found) {
    return toNotInstalledResult('lean_lake', {
      action,
      exitCode: null,
      timedOut: false,
      stdout: '',
      stderr: '',
    });
  }

  let args;
  if (action === 'build') {
    args = cleanTarget ? ['build', cleanTarget] : ['build'];
  } else if (action === 'cache_get') {
    args = cleanTarget ? ['exe', 'cache', 'get', cleanTarget] : ['exe', 'cache', 'get'];
  } else if (action === 'env_lean') {
    if (!cleanTarget) {
      throw new Error('action 为 env_lean 时必须指定 target 文件路径');
    }
    args = ['env', 'lean', cleanTarget];
  } else {
    // Bare `lake env` prints the Lake/Lean environment on every platform;
    // `lake env printenv` fails on Windows, which has no printenv executable.
    args = ['env'];
  }

  const effectiveTimeout = timeoutMs || config.lakeTimeoutMs || 120000;
  const lakeBin = executables.lake.path;

  return new Promise((resolve, reject) => {
    try {
      execFileFn(
        lakeBin,
        args,
        {
          cwd: project.projectRoot,
          timeout: effectiveTimeout,
          signal,
          shell: false,
          windowsHide: true,
          maxBuffer: 4 * 1024 * 1024,
          env: env || process.env,
        },
        (err, stdout = '', stderr = '') => {
          if (signal?.aborted) {
            reject(abortError(signal));
            return;
          }
          const timedOut = Boolean(err && err.code !== 'ABORT_ERR' && err.killed && err.signal);
          const exitCode = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
          const ok = !err && !timedOut;
          const cmdText = `${path.basename(lakeBin)} ${args.join(' ')}`;
          const combined = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n');

          resolve({
            ok,
            status: timedOut ? 'timeout' : (ok ? 'ok' : 'failed'),
            action,
            projectRoot: project.projectRoot,
            command: cmdText,
            exitCode,
            timedOut,
            stdout: String(stdout),
            stderr: String(stderr),
            text: `${cmdText} => ${ok ? '成功' : `失败 (exitCode=${exitCode}${timedOut ? ', timeout' : ''})`}${combined ? `\n${combined}` : ''}`,
          });
        },
      );
    } catch (err) {
      reject(err);
    }
  });
}
