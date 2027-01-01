import path from 'node:path';
import { abortError } from './abort.js';
import { probeEnvironment } from './env.js';
import { checkLean, LAKE_ACTIONS, queryGoal, queryHover, runLakeCommand } from './verifier.js';

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const text = nonEmptyString(value);
    if (text) return text;
  }
  return '';
}

/**
 * Read the Session's effective working directory through DSH 0.4's
 * `workingDirectory` service, preferring `ensure()` so a missing directory can
 * be restored before Lean runs in it.
 * @param {any} exec
 * @param {any} workingDirectory
 * @returns {Promise<string>}
 */
async function resolveSessionWorkingDirectory(exec, workingDirectory) {
  const agent = exec?.agent;
  if (!workingDirectory || !agent) return '';

  if (typeof workingDirectory.ensure === 'function') {
    try {
      const directory = await workingDirectory.ensure(agent, exec?.signal);
      if (nonEmptyString(directory)) return nonEmptyString(directory);
    } catch {
      if (exec?.signal?.aborted) throw abortError(exec.signal);
      // Fall back to the projection and legacy context fields below.
    }
  }

  if (agent.session && typeof workingDirectory.get === 'function') {
    try {
      const directory = workingDirectory.get(agent.session);
      if (nonEmptyString(directory)) return nonEmptyString(directory);
    } catch {
      // Fall through to the legacy context fields.
    }
  }
  return '';
}

/**
 * Resolve the effective workspace directory.
 *
 * DSH 0.4 moved a Session's current directory out of the header into the
 * `workingDirectory` service: the header still names the original project after
 * the model or a worktree changes directory. An explicit absolute
 * `args.workspace` wins; a relative one resolves against the Session directory.
 * Legacy context fields remain as fallbacks for direct service/test calls.
 * @param {any} args
 * @param {any} exec
 * @param {any} config
 * @param {any} [workingDirectory]
 * @returns {Promise<string>}
 */
export async function resolveWorkspace(args, exec, config, workingDirectory = null) {
  const explicit = nonEmptyString(args?.workspace);
  if (explicit && path.isAbsolute(explicit)) {
    return path.resolve(explicit);
  }

  const sessionDirectory = await resolveSessionWorkingDirectory(exec, workingDirectory);
  const base = sessionDirectory || firstNonEmpty(
    exec?.host?.cwd,
    exec?.workspace?.root,
    exec?.workspaceRoot,
    exec?.agent?.session?.header?.cwd,
    exec?.session?.header?.cwd,
    exec?.cwd,
  );

  if (explicit) {
    return path.resolve(base || firstNonEmpty(config?.defaultWorkspace) || process.cwd(), explicit);
  }
  return path.resolve(base || firstNonEmpty(config?.defaultWorkspace) || process.cwd());
}

function renderText(_args, result) {
  return [{ type: 'text', text: String(result?.text ?? '') }];
}

/**
 * Register all 5 Lean 4 tools onto Cordis `ctx.tools`.
 * @param {any} ctx
 * @param {{
 *   pool: import('./lsp-pool.js').LeanLspPool,
 *   getConfig: () => Record<string, any>,
 *   env?: NodeJS.ProcessEnv,
 *   elanHome?: string,
 *   execFileFn?: any,
 * }} state
 */
export function registerLeanTools(ctx, state) {
  const disposers = [];
  const register = (toolDef) => {
    const wrapped = {
      ...toolDef,
      async execute(args = {}, exec) {
        if (exec?.signal?.aborted) throw abortError(exec.signal);
        const config = state.getConfig();
        const workspace = await resolveWorkspace(args, exec, config, state.getWorkingDirectory?.());
        const target = typeof args?.filePath === 'string' && args.filePath.trim()
          ? args.filePath.trim()
          : (typeof args?.target === 'string' && args.target.trim()
              ? args.target.trim()
              : (typeof args?.action === 'string' ? args.action : ''));
        const runId = state.monitor?.beginRun({ tool: toolDef.name, workspace, target });
        let result = null;
        let caught = null;
        try {
          // Resolve once per call: `workingDirectory.ensure` may restore a
          // directory and is guarded per Session.
          result = await toolDef.execute(args, exec, workspace);
          return result;
        } catch (err) {
          caught = err;
          throw err;
        } finally {
          if (runId !== undefined) {
            state.monitor?.finishRun(runId, result, caught);
          }
        }
      },
    };
    const d = ctx.tools.register(wrapped);
    if (typeof d === 'function') disposers.push(d);
  };

  register({
    name: 'lean_env_status',
    description: '探测本机 Lean 4 环境（elan / lean / lake 版本与路径）、当前工作区 Lake/Mathlib 工程状态，以及插件常驻 LSP 进程池状态。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        workspace: { type: 'string', description: '可选：待检测的 Lean 项目目录，默认使用当前会话工作区。' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        required: ['ok', 'ready', 'status', 'text'],
        properties: {
          ok: { type: 'boolean' },
          ready: { type: 'boolean' },
          status: { type: 'string' },
          text: { type: 'string' },
        },
      },
      render: renderText,
    },
    isConcurrencySafe: () => true,
    async execute(args = {}, exec, preResolvedWorkspace = '') {
      const config = state.getConfig();
      const workspace = preResolvedWorkspace || await resolveWorkspace(args, exec, config, state.getWorkingDirectory?.());
      const envInfo = await probeEnvironment({
        workspace,
        config,
        env: state.env,
        elanHome: state.elanHome,
      });
      state.lastEnvProbe = envInfo;
      const pool = state.pool.getStatus();

      const lines = [
        `Lean 4 环境状态: ${envInfo.ready ? '就绪' : '未安装 Lean 4'} (${envInfo.status})`,
        `- lean: ${envInfo.executables.lean.found ? `${envInfo.executables.lean.path} (${envInfo.executables.lean.version || 'detected'})` : '未找到'}`,
        `- lake: ${envInfo.executables.lake.found ? `${envInfo.executables.lake.path} (${envInfo.executables.lake.version || 'detected'})` : '未找到'}`,
        `- elan: ${envInfo.executables.elan.found ? `${envInfo.executables.elan.path} (${envInfo.executables.elan.version || 'detected'})` : '未找到'}`,
        `- 工程根目录: ${envInfo.project.projectRoot} (Lake工程: ${envInfo.project.isLakeProject ? '是' : '否'}${envInfo.project.toolchain ? `, toolchain=${envInfo.project.toolchain}` : ''})`,
        `- Mathlib: ${envInfo.project.hasMathlibPackage ? (envInfo.project.hasMathlibCache ? '已引入且检测到编译缓存' : '已引入但未检测到 Mathlib.olean 缓存') : '未引入'}`,
        `- 常驻 LSP 进程: ${pool.activeCount} 个活跃`,
      ];
      if (!envInfo.ready) {
        lines.push(
          '',
          '安装指引：',
          `Windows PowerShell: ${envInfo.installGuide.windows}`,
          `macOS / Linux: ${envInfo.installGuide.unix}`,
          envInfo.installGuide.note,
        );
      }

      return {
        ok: true,
        ready: envInfo.ready,
        status: envInfo.status,
        executables: envInfo.executables,
        project: envInfo.project,
        pool,
        installGuide: envInfo.installGuide,
        text: lines.join('\n'),
      };
    },
  });

  register({
    name: 'lean_check',
    description: '使用常驻 Lean 4 LSP 内核校验 Lean 4 代码或文件，返回精确行列号诊断与 verified 判定（默认拒绝 sorry/admit）。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        filePath: { type: 'string', description: '待检查的 .lean 文件路径（相对工作区或绝对路径）。' },
        code: { type: 'string', description: '直接校验的 Lean 4 源码；若同时传 filePath，则按该文件上下文校验此代码内容。' },
        workspace: { type: 'string', description: '可选：Lean 项目根目录。' },
        allowSorry: { type: 'boolean', description: '是否允许存在 sorry/admit。默认 false（严格证明模式）。' },
        timeoutMs: { type: 'integer', description: '可选：LSP 校验超时毫秒数（建议范围 1000-300000）。' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        required: ['ok', 'status', 'verified', 'text'],
        properties: {
          ok: { type: 'boolean' },
          status: { type: 'string' },
          verified: { type: 'boolean' },
          errorCount: { type: 'integer' },
          warningCount: { type: 'integer' },
          sorryCount: { type: 'integer' },
          diagnostics: { type: 'array' },
          text: { type: 'string' },
        },
      },
      render: renderText,
    },
    async execute(args = {}, exec, preResolvedWorkspace = '') {
      const config = state.getConfig();
      const workspace = preResolvedWorkspace || await resolveWorkspace(args, exec, config, state.getWorkingDirectory?.());
      try {
        return await checkLean({
          pool: state.pool,
          workspace,
          filePath: args.filePath,
          code: args.code,
          allowSorry: args.allowSorry,
          timeoutMs: args.timeoutMs,
          signal: exec?.signal,
          config,
        });
      } catch (err) {
        if (exec?.signal?.aborted) throw abortError(exec.signal);
        return {
          ok: false,
          status: 'error',
          verified: false,
          errorCount: 1,
          warningCount: 0,
          sorryCount: 0,
          diagnostics: [],
          text: `lean_check 执行失败: ${err?.message || String(err)}`,
        };
      }
    },
  });

  register({
    name: 'lean_goal',
    description: '查询 Lean 4 指定 1-based 行列位置的 Tactic Goal / Term Goal（等效于 InfoView 证明状态视图）。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['line'],
      properties: {
        line: { type: 'integer', description: '1-based 行号（>= 1）。' },
        column: { type: 'integer', description: '1-based 列号（>= 1），默认 1。' },
        filePath: { type: 'string', description: '.lean 文件路径。' },
        code: { type: 'string', description: '可选：直接查询的 Lean 4 源码内容。' },
        workspace: { type: 'string', description: '可选：Lean 项目根目录。' },
        timeoutMs: { type: 'integer', description: '可选：LSP 查询超时毫秒数（建议范围 1000-300000）。' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        required: ['ok', 'status', 'line', 'column', 'text'],
        properties: {
          ok: { type: 'boolean' },
          status: { type: 'string' },
          line: { type: 'integer' },
          column: { type: 'integer' },
          goalMode: { type: 'string' },
          goals: { type: 'array' },
          rendered: { type: 'string' },
          text: { type: 'string' },
        },
      },
      render: renderText,
    },
    async execute(args = {}, exec, preResolvedWorkspace = '') {
      const config = state.getConfig();
      const workspace = preResolvedWorkspace || await resolveWorkspace(args, exec, config, state.getWorkingDirectory?.());
      try {
        return await queryGoal({
          pool: state.pool,
          workspace,
          filePath: args.filePath,
          code: args.code,
          line: args.line,
          column: args.column ?? 1,
          timeoutMs: args.timeoutMs,
          signal: exec?.signal,
          config,
        });
      } catch (err) {
        if (exec?.signal?.aborted) throw abortError(exec.signal);
        return {
          ok: false,
          status: 'error',
          line: Number(args.line) || 1,
          column: Number(args.column) || 1,
          goalMode: 'none',
          goals: [],
          rendered: '',
          text: `lean_goal 执行失败: ${err?.message || String(err)}`,
        };
      }
    },
  });

  register({
    name: 'lean_hover',
    description: '查询 Lean 4 指定 1-based 行列位置符号的类型签名、隐式参数或文档注释。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['line'],
      properties: {
        line: { type: 'integer', description: '1-based 行号（>= 1）。' },
        column: { type: 'integer', description: '1-based 列号（>= 1），默认 1。' },
        filePath: { type: 'string', description: '.lean 文件路径。' },
        code: { type: 'string', description: '可选：Lean 4 源码内容。' },
        workspace: { type: 'string', description: '可选：Lean 项目根目录。' },
        timeoutMs: { type: 'integer', description: '可选：LSP 查询超时毫秒数（建议范围 1000-300000）。' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        required: ['ok', 'status', 'line', 'column', 'text'],
        properties: {
          ok: { type: 'boolean' },
          status: { type: 'string' },
          line: { type: 'integer' },
          column: { type: 'integer' },
          contents: { type: 'string' },
          text: { type: 'string' },
        },
      },
      render: renderText,
    },
    async execute(args = {}, exec, preResolvedWorkspace = '') {
      const config = state.getConfig();
      const workspace = preResolvedWorkspace || await resolveWorkspace(args, exec, config, state.getWorkingDirectory?.());
      try {
        return await queryHover({
          pool: state.pool,
          workspace,
          filePath: args.filePath,
          code: args.code,
          line: args.line,
          column: args.column ?? 1,
          timeoutMs: args.timeoutMs,
          signal: exec?.signal,
          config,
        });
      } catch (err) {
        if (exec?.signal?.aborted) throw abortError(exec.signal);
        return {
          ok: false,
          status: 'error',
          line: Number(args.line) || 1,
          column: Number(args.column) || 1,
          contents: '',
          text: `lean_hover 执行失败: ${err?.message || String(err)}`,
        };
      }
    },
  });

  register({
    name: 'lean_lake',
    description: '受控运行白名单 Lake 命令：build（构建模块）、cache_get（拉取 Mathlib 缓存）、env_lean（单独检查文件）、print_paths（查看 Lean 环境路径）。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: { type: 'string', enum: [...LAKE_ACTIONS], description: '允许执行的操作类型。' },
        target: { type: 'string', description: '可选目标模块或文件路径（env_lean 时必填）。' },
        workspace: { type: 'string', description: '可选：Lean 项目根目录。' },
        timeoutMs: { type: 'integer', description: '可选：Lake 命令超时毫秒数（建议范围 5000-1800000）。' },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        required: ['ok', 'status', 'action', 'text'],
        properties: {
          ok: { type: 'boolean' },
          status: { type: 'string' },
          action: { type: 'string' },
          exitCode: { oneOf: [{ type: 'integer' }, { type: 'null' }] },
          timedOut: { type: 'boolean' },
          text: { type: 'string' },
        },
      },
      render: renderText,
    },
    async execute(args = {}, exec, preResolvedWorkspace = '') {
      const config = state.getConfig();
      const workspace = preResolvedWorkspace || await resolveWorkspace(args, exec, config, state.getWorkingDirectory?.());
      try {
        return await runLakeCommand({
          workspace,
          action: args.action,
          target: args.target,
          timeoutMs: args.timeoutMs,
          config,
          execFileFn: state.execFileFn,
          env: state.env,
          elanHome: state.elanHome,
          signal: exec?.signal,
        });
      } catch (err) {
        if (exec?.signal?.aborted) throw abortError(exec.signal);
        return {
          ok: false,
          status: 'error',
          action: String(args.action || ''),
          exitCode: null,
          timedOut: false,
          stdout: '',
          stderr: '',
          text: `lean_lake 执行失败: ${err?.message || String(err)}`,
        };
      }
    },
  });

  return () => {
    for (const d of disposers) {
      try { d(); } catch { /* ignore */ }
    }
  };
}
