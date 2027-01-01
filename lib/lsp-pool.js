import { createRequire } from 'node:module';
import path from 'node:path';
import { abortError, throwIfAborted } from './abort.js';
import { detectProjectInfo, resolveExecutables } from './env.js';
import { LeanLspClient } from './lsp-client.js';

const require = createRequire(import.meta.url);
let pluginVersion = '0.3.0';
try {
  pluginVersion = require('../package.json').version || pluginVersion;
} catch {
  // Keep the fallback when the manifest cannot be read.
}

/**
 * Workspace-scoped pool of resident Lean 4 LSP server processes.
 * Handles lake serve vs lean --server selection, per-workspace serialization,
 * crash recovery, idle eviction, and LRU capacity bounding.
 */
export class LeanLspPool {
  /**
   * @param {{
   *   spawnFn?: typeof import('node:child_process').spawn,
   *   env?: NodeJS.ProcessEnv,
   *   elanHome?: string,
   *   resolveCommand?: (ctx: { project: any, executables: any, config: any }) => { command: string, args: string[], mode: string } | null,
   * }} [options]
   */
  constructor(options = {}) {
    this.spawnFn = options.spawnFn;
    this.env = options.env;
    this.elanHome = options.elanHome;
    this.resolveCommand = options.resolveCommand || null;
    this.servers = new Map();
    this.queues = new Map();
  }

  #pickServerCommand(project, config) {
    const executables = resolveExecutables(config, {
      env: this.env,
      elanHome: this.elanHome,
    });

    if (this.resolveCommand) {
      const custom = this.resolveCommand({ project, executables, config });
      if (custom) return custom;
    }

    if (project.isLakeProject && executables.lake.found) {
      return {
        command: executables.lake.path,
        args: ['serve'],
        mode: 'lake-serve',
      };
    }

    if (executables.lean.found) {
      return {
        command: executables.lean.path,
        args: ['--server'],
        mode: 'lean-server',
      };
    }

    return null;
  }

  async #evictIfNeeded(maxServers, keepKey) {
    while (this.servers.size >= maxServers) {
      let oldestKey = null;
      let oldestTime = Infinity;
      for (const [key, entry] of this.servers.entries()) {
        if (key === keepKey) continue;
        if (entry.lastUsedAt < oldestTime) {
          oldestTime = entry.lastUsedAt;
          oldestKey = key;
        }
      }
      if (!oldestKey) break;
      await this.#removeEntry(oldestKey);
    }
  }

  async #removeEntry(key) {
    const entry = this.servers.get(key);
    if (!entry) return;
    this.servers.delete(key);
    if (entry.idleTimer) clearTimeout(entry.idleTimer);
    await entry.client.dispose();
  }

  #bumpIdleTimer(key, entry, idleTimeoutMs) {
    if (entry.idleTimer) clearTimeout(entry.idleTimer);
    entry.lastUsedAt = Date.now();
    entry.idleTimer = setTimeout(() => {
      this.#removeEntry(key).catch(() => {});
    }, idleTimeoutMs);
    entry.idleTimer.unref?.();
  }

  async #acquireLocked(project, config) {
    const key = path.resolve(project.projectRoot);
    const existing = this.servers.get(key);
    if (existing) {
      if (existing.client.alive && !existing.client.disposed) {
        this.#bumpIdleTimer(key, existing, config.lspIdleTimeoutMs || 300000);
        return existing;
      }
      await this.#removeEntry(key);
    }

    const spec = this.#pickServerCommand(project, config);
    if (!spec) {
      const err = new Error('未找到可用的 Lean 4 可执行文件 (lean / lake)');
      err.code = 'LEAN_NOT_INSTALLED';
      throw err;
    }

    await this.#evictIfNeeded(config.maxServers || 3, key);

    const client = new LeanLspClient({
      command: spec.command,
      args: spec.args,
      cwd: project.projectRoot,
      env: this.env,
      spawnFn: this.spawnFn,
      initTimeoutMs: config.lspTimeoutMs || 30000,
      clientInfoVersion: pluginVersion,
    });
    await client.start();

    const entry = {
      key,
      workspace: project.projectRoot,
      mode: spec.mode,
      command: spec.command,
      args: spec.args,
      client,
      startedAt: Date.now(),
      lastUsedAt: Date.now(),
      idleTimer: null,
    };
    this.servers.set(key, entry);
    this.#bumpIdleTimer(key, entry, config.lspIdleTimeoutMs || 300000);
    return entry;
  }

  /**
   * Run an async callback against the workspace's serialized LSP client.
   * Automatically retries once if the cached server died between calls.
   * @template T
   * @param {string} workspaceDir
   * @param {Record<string, any>} config
   * @param {(ctx: { client: LeanLspClient, project: any, mode: string }) => Promise<T>} fn
   * @param {AbortSignal} [signal] - caller cancellation forwarded from the tool execution.
   * @returns {Promise<T>}
   */
  withWorkspace(workspaceDir, config, fn, signal) {
    if (signal?.aborted) return Promise.reject(abortError(signal));
    const project = detectProjectInfo(workspaceDir);
    const key = path.resolve(project.projectRoot);

    const prev = this.queues.get(key) || Promise.resolve();
    const run = prev.then(async () => {
      throwIfAborted(signal);
      let entry = await this.#acquireLocked(project, config);
      try {
        const result = await fn({ client: entry.client, project, mode: entry.mode });
        throwIfAborted(signal);
        this.#bumpIdleTimer(key, entry, config.lspIdleTimeoutMs || 300000);
        return result;
      } catch (err) {
        if (signal?.aborted) throw abortError(signal);
        if (!entry.client.alive && !entry.client.disposed) {
          await this.#removeEntry(key);
          entry = await this.#acquireLocked(project, config);
          const result = await fn({ client: entry.client, project, mode: entry.mode });
          throwIfAborted(signal);
          this.#bumpIdleTimer(key, entry, config.lspIdleTimeoutMs || 300000);
          return result;
        }
        throw err;
      }
    });

    const settled = run.catch(() => {});
    this.queues.set(key, settled);
    settled.finally(() => {
      if (this.queues.get(key) === settled) {
        this.queues.delete(key);
      }
    });

    if (!signal) return run;

    return new Promise((resolve, reject) => {
      const onAbort = () => reject(abortError(signal));
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
      run.then(
        (value) => {
          signal.removeEventListener('abort', onAbort);
          resolve(value);
        },
        (err) => {
          signal.removeEventListener('abort', onAbort);
          reject(err);
        },
      );
    });
  }

  /**
   * Return live status summary for all pooled LSP servers.
   */
  getStatus() {
    const servers = [];
    for (const entry of this.servers.values()) {
      servers.push({
        workspace: entry.workspace,
        mode: entry.mode,
        command: entry.command,
        pid: entry.client.process?.pid ?? null,
        alive: entry.client.alive,
        openDocuments: entry.client.documents.size,
        startedAt: entry.startedAt,
        lastUsedAt: entry.lastUsedAt,
      });
    }
    return {
      activeCount: servers.filter((s) => s.alive).length,
      totalCount: servers.length,
      servers,
    };
  }

  /**
   * Restart a specific workspace LSP server or all pooled servers.
   * @param {string} [workspaceDir]
   */
  async restart(workspaceDir) {
    if (!workspaceDir) {
      await this.disposeAll();
      return { restarted: 'all' };
    }
    const project = detectProjectInfo(workspaceDir);
    const key = path.resolve(project.projectRoot);
    await this.#removeEntry(key);
    return { restarted: key };
  }

  /**
   * Dispose all pooled LSP processes and clear idle timers.
   */
  async disposeAll() {
    const entries = Array.from(this.servers.keys());
    await Promise.all(entries.map((key) => this.#removeEntry(key)));
  }
}
