import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { abortError } from './abort.js';

const HEADER_END_CRLF = Buffer.from('\r\n\r\n', 'ascii');
const HEADER_END_LF = Buffer.from('\n\n', 'ascii');
const MAX_STDERR_BYTES = 8192;

/**
 * Pure Node.js JSON-RPC stdio client for Lean 4 (`lake serve` / `lean --server`).
 * Uses strict UTF-8 byte-length framing so Unicode math symbols never corrupt headers.
 */
export class LeanLspClient {
  /**
   * @param {{
   *   command: string,
   *   args?: string[],
   *   cwd: string,
   *   env?: NodeJS.ProcessEnv,
   *   spawnFn?: typeof spawn,
   *   initTimeoutMs?: number,
   * }} options
   */
  constructor(options) {
    this.command = options.command;
    this.args = Array.isArray(options.args) ? options.args : [];
    this.cwd = options.cwd;
    this.env = options.env || process.env;
    this.spawnFn = options.spawnFn || spawn;
    this.initTimeoutMs = options.initTimeoutMs || 30000;
    this.clientInfoVersion = options.clientInfoVersion || '0.3.0';

    this.process = null;
    this.alive = false;
    this.disposed = false;
    this.nextId = 1;
    this.pending = new Map();
    this.rxBuffer = Buffer.alloc(0);
    this.stderrTail = '';
    this.documents = new Map();
    this.startPromise = null;
    this.serverCapabilities = null;
  }

  /**
   * Spawn the LSP server and complete the LSP initialize handshake.
   */
  async start() {
    if (this.disposed) {
      throw new Error('LSP client has been disposed');
    }
    if (this.startPromise) return this.startPromise;

    this.startPromise = this.#startInternal();
    try {
      await this.startPromise;
    } catch (err) {
      this.startPromise = null;
      throw err;
    }
    return this;
  }

  async #startInternal() {
    const child = this.spawnFn(this.command, this.args, {
      cwd: this.cwd,
      env: this.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });
    this.process = child;
    this.alive = true;

    await new Promise((resolve, reject) => {
      const onError = (err) => {
        this.alive = false;
        reject(new Error(`启动 Lean LSP 失败 (${this.command}): ${err.message}`));
      };
      const onSpawn = () => {
        child.removeListener('error', onError);
        resolve();
      };
      child.once('error', onError);
      child.once('spawn', onSpawn);
    });

    child.stdout.on('data', (chunk) => this.#onStdout(chunk));
    child.stderr.on('data', (chunk) => this.#onStderr(chunk));
    child.stdin.on('error', () => {
      // Ignore EPIPE when child terminates concurrently; exit handler rejects pending calls.
    });
    child.once('error', (err) => {
      this.#handleExit(null, null, err);
    });
    child.once('exit', (code, signal) => {
      this.#handleExit(code, signal, null);
    });

    const rootUri = pathToFileURL(this.cwd).href;
    const initResult = await this.request(
      'initialize',
      {
        processId: process.pid,
        clientInfo: { name: 'dsh-lean4', version: this.clientInfoVersion },
        rootUri,
        workspaceFolders: [{ uri: rootUri, name: 'workspace' }],
        capabilities: {
          textDocument: {
            synchronization: { dynamicRegistration: false, didSave: true },
            publishDiagnostics: { relatedInformation: true, versionSupport: true },
            hover: { contentFormat: ['markdown', 'plaintext'] },
          },
          experimental: {
            supportsFileProgress: true,
          },
        },
      },
      this.initTimeoutMs,
    );
    this.serverCapabilities = initResult?.capabilities || {};
    this.notify('initialized', {});
  }

  #onStderr(chunk) {
    const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    this.stderrTail = (this.stderrTail + text).slice(-MAX_STDERR_BYTES);
  }

  #onStdout(chunk) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    this.rxBuffer = this.rxBuffer.length ? Buffer.concat([this.rxBuffer, buf]) : buf;

    while (this.rxBuffer.length > 0) {
      let headerEnd = this.rxBuffer.indexOf(HEADER_END_CRLF);
      let sepLen = 4;
      if (headerEnd === -1) {
        headerEnd = this.rxBuffer.indexOf(HEADER_END_LF);
        sepLen = 2;
      }
      if (headerEnd === -1) break;

      const headerText = this.rxBuffer.subarray(0, headerEnd).toString('ascii');
      const match = /content-length:\s*(\d+)/i.exec(headerText);
      if (!match) {
        // Discard malformed header up to separator to avoid infinite loop.
        this.rxBuffer = this.rxBuffer.subarray(headerEnd + sepLen);
        continue;
      }

      const contentLength = Number.parseInt(match[1], 10);
      const bodyStart = headerEnd + sepLen;
      const bodyEnd = bodyStart + contentLength;
      if (this.rxBuffer.length < bodyEnd) break;

      const bodyText = this.rxBuffer.subarray(bodyStart, bodyEnd).toString('utf8');
      this.rxBuffer = this.rxBuffer.subarray(bodyEnd);

      try {
        const message = JSON.parse(bodyText);
        this.#handleMessage(message);
      } catch {
        // Ignore unparseable JSON message from server.
      }
    }
  }

  #handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    if (Object.hasOwn(msg, 'id') && !msg.method) {
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      this.#cleanupEntry(entry);
      if (msg.error) {
        const err = new Error(msg.error.message || 'LSP request failed');
        err.code = msg.error.code;
        err.data = msg.error.data;
        entry.reject(err);
      } else {
        entry.resolve(msg.result);
      }
      return;
    }

    // Server-to-client requests: respond minimally so server never blocks.
    if (Object.hasOwn(msg, 'id') && msg.method) {
      this.#send({ jsonrpc: '2.0', id: msg.id, result: null });
      return;
    }

    if (msg.method === 'textDocument/publishDiagnostics') {
      this.#onPublishDiagnostics(msg.params);
    } else if (msg.method === '$/lean/fileProgress') {
      this.#onFileProgress(msg.params);
    }
  }

  #cleanupEntry(entry) {
    if (entry?.timer) clearTimeout(entry.timer);
    if (entry?.signal && entry?.onAbort) {
      entry.signal.removeEventListener('abort', entry.onAbort);
    }
  }

  #ensureDocRecord(uri) {
    let rec = this.documents.get(uri);
    if (!rec) {
      rec = {
        uri,
        version: 0,
        text: null,
        open: false,
        diagnostics: [],
        diagVersion: null,
        sawDiagnostics: false,
        sawFileProgress: false,
        progressActive: false,
        elaborated: false,
        waiters: new Set(),
      };
      this.documents.set(uri, rec);
    }
    return rec;
  }

  #notifyWaiters(rec) {
    for (const notify of rec.waiters) {
      notify();
    }
  }

  #onPublishDiagnostics(params) {
    const uri = params?.uri;
    if (!uri) return;
    const rec = this.#ensureDocRecord(uri);
    if (typeof params.version === 'number' && params.version < rec.version) {
      return;
    }
    rec.diagnostics = Array.isArray(params.diagnostics) ? params.diagnostics : [];
    rec.diagVersion = typeof params.version === 'number' ? params.version : rec.version;
    rec.sawDiagnostics = true;
    this.#notifyWaiters(rec);
  }

  #onFileProgress(params) {
    const uri = params?.textDocument?.uri;
    if (!uri) return;
    const rec = this.#ensureDocRecord(uri);
    const version = params?.textDocument?.version;
    if (typeof version === 'number' && version < rec.version) {
      return;
    }
    const processing = Array.isArray(params.processing) ? params.processing : [];
    rec.sawFileProgress = true;
    rec.progressActive = processing.length > 0;
    if (!rec.progressActive) {
      rec.elaborated = true;
    }
    this.#notifyWaiters(rec);
  }

  #handleExit(code, signal, err) {
    if (!this.alive && this.pending.size === 0) return;
    this.alive = false;
    const tail = this.stderrTail.trim();
    const reason = err
      ? `Lean LSP 进程异常: ${err.message}`
      : `Lean LSP 进程已退出 (code=${code}, signal=${signal})${tail ? `: ${tail}` : ''}`;

    for (const [id, entry] of this.pending.entries()) {
      this.#cleanupEntry(entry);
      this.pending.delete(id);
      entry.reject(new Error(reason));
    }

    for (const rec of this.documents.values()) {
      for (const notify of rec.waiters) {
        notify(new Error(reason));
      }
      rec.waiters.clear();
    }
  }

  #send(payload) {
    if (!this.alive || !this.process?.stdin || this.process.stdin.destroyed) {
      throw new Error('Lean LSP 进程未运行');
    }
    const body = JSON.stringify(payload);
    const byteLength = Buffer.byteLength(body, 'utf8');
    const frame = `Content-Length: ${byteLength}\r\n\r\n${body}`;
    this.process.stdin.write(frame, 'utf8');
  }

  /**
   * Send a JSON-RPC request and await its response.
   * @param {string} method
   * @param {unknown} params
   * @param {number} [timeoutMs]
   */
  request(method, params, timeoutMs = 30000, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(abortError(signal));
        return;
      }
      if (!this.alive) {
        reject(new Error(`无法发送 ${method}：Lean LSP 进程未运行`));
        return;
      }
      const id = this.nextId++;
      const entry = { resolve, reject, timer: null, signal, onAbort: null };
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.#cleanupEntry(entry);
        reject(new Error(`Lean LSP 请求超时 (${method}, ${timeoutMs}ms)`));
      }, timeoutMs);
      timer.unref?.();
      entry.timer = timer;

      if (signal && typeof signal.addEventListener === 'function') {
        entry.onAbort = () => {
          this.pending.delete(id);
          this.#cleanupEntry(entry);
          reject(abortError(signal));
        };
        signal.addEventListener('abort', entry.onAbort, { once: true });
      }

      this.pending.set(id, entry);
      try {
        this.#send({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        this.#cleanupEntry(entry);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  /**
   * Send a JSON-RPC notification.
   * @param {string} method
   * @param {unknown} params
   */
  notify(method, params) {
    this.#send({ jsonrpc: '2.0', method, params });
  }

  /**
   * Open or update a Lean document in the LSP session.
   * Returns whether content changed or was freshly opened.
   * @param {string} uri
   * @param {string} text
   */
  syncDocument(uri, text) {
    const rec = this.#ensureDocRecord(uri);
    if (rec.open && rec.text === text) {
      return { changed: false, version: rec.version, elaborated: rec.elaborated };
    }

    rec.version += 1;
    rec.text = text;
    rec.sawDiagnostics = false;
    rec.sawFileProgress = false;
    rec.progressActive = false;
    rec.elaborated = false;

    if (!rec.open) {
      rec.open = true;
      this.notify('textDocument/didOpen', {
        textDocument: {
          uri,
          languageId: 'lean4',
          version: rec.version,
          text,
        },
      });
    } else {
      this.notify('textDocument/didChange', {
        textDocument: { uri, version: rec.version },
        contentChanges: [{ text }],
      });
    }

    return { changed: true, version: rec.version, elaborated: false };
  }

  /**
   * Wait until Lean finishes elaborating the document and diagnostics settle.
   * @param {string} uri
   * @param {{ timeoutMs?: number, settleMs?: number }} [options]
   */
  waitForElaboration(uri, options = {}) {
    const timeoutMs = options.timeoutMs || 30000;
    const settleMs = options.settleMs ?? 80;
    const signal = options.signal;
    if (signal?.aborted) {
      return Promise.reject(abortError(signal));
    }
    const rec = this.#ensureDocRecord(uri);
    const targetVersion = rec.version;

    if (rec.elaborated && !rec.progressActive && rec.sawDiagnostics) {
      return Promise.resolve({ diagnostics: rec.diagnostics, timedOut: false, version: rec.version });
    }

    return new Promise((resolve, reject) => {
      let settledTimer = null;
      let finished = false;

      const cleanup = () => {
        finished = true;
        clearTimeout(overallTimer);
        if (settledTimer) clearTimeout(settledTimer);
        rec.waiters.delete(onUpdate);
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      };

      const finish = (timedOut) => {
        if (finished) return;
        cleanup();
        rec.elaborated = !timedOut;
        resolve({ diagnostics: rec.diagnostics, timedOut, version: rec.version });
      };

      const scheduleSettle = (delay) => {
        if (settledTimer) clearTimeout(settledTimer);
        settledTimer = setTimeout(() => {
          if (rec.version !== targetVersion) return;
          if (!rec.progressActive) {
            finish(false);
          }
        }, delay);
        settledTimer.unref?.();
      };

      const onUpdate = (err) => {
        if (finished) return;
        if (err) {
          cleanup();
          reject(err);
          return;
        }
        if (rec.version !== targetVersion) return;

        if (rec.sawFileProgress && !rec.progressActive) {
          if (rec.sawDiagnostics) {
            // Give a brief micro-window for trailing diagnostic updates, or finish quickly.
            scheduleSettle(Math.min(settleMs, 25));
          } else {
            scheduleSettle(settleMs);
          }
          return;
        }

        if (!rec.sawFileProgress && rec.sawDiagnostics) {
          scheduleSettle(settleMs);
        }
      };

      const onAbort = () => {
        if (finished) return;
        cleanup();
        reject(abortError(signal));
      };

      const overallTimer = setTimeout(() => {
        finish(true);
      }, timeoutMs);
      overallTimer.unref?.();

      rec.waiters.add(onUpdate);
      if (signal && typeof signal.addEventListener === 'function') {
        signal.addEventListener('abort', onAbort, { once: true });
      }
      onUpdate();
    });
  }

  /**
   * Query Lean 4 tactic goal at 0-based position.
   */
  async plainGoal(uri, position, timeoutMs = 15000, signal) {
    return this.request(
      '$/lean/plainGoal',
      { textDocument: { uri }, position },
      timeoutMs,
      signal,
    );
  }

  /**
   * Query Lean 4 term goal at 0-based position.
   */
  async plainTermGoal(uri, position, timeoutMs = 15000, signal) {
    return this.request(
      '$/lean/plainTermGoal',
      { textDocument: { uri }, position },
      timeoutMs,
      signal,
    );
  }

  /**
   * Query LSP hover info at 0-based position.
   */
  async hover(uri, position, timeoutMs = 15000, signal) {
    return this.request(
      'textDocument/hover',
      { textDocument: { uri }, position },
      timeoutMs,
      signal,
    );
  }

  /**
   * Close a previously opened document.
   * @param {string} uri
   */
  closeDocument(uri) {
    const rec = this.documents.get(uri);
    if (!rec || !rec.open) return;
    rec.open = false;
    if (this.alive) {
      try {
        this.notify('textDocument/didClose', { textDocument: { uri } });
      } catch {
        // Ignore if stream closed.
      }
    }
    this.documents.delete(uri);
  }

  /**
   * Gracefully shut down the LSP server and force-kill if it lingers.
   */
  async dispose() {
    if (this.disposed) return;
    this.disposed = true;

    for (const uri of Array.from(this.documents.keys())) {
      this.closeDocument(uri);
    }

    if (this.alive && this.process) {
      try {
        await this.request('shutdown', null, 800);
        this.notify('exit', null);
      } catch {
        // Fall through to force kill.
      }
    }

    this.alive = false;
    const child = this.process;
    if (child && child.exitCode === null && child.signalCode === null) {
      const waitForExit = new Promise((resolve) => {
        const done = () => {
          clearTimeout(forceTimer);
          resolve();
        };
        const forceTimer = setTimeout(done, 1000);
        forceTimer.unref?.();
        child.once('exit', done);
      });
      if (!child.killed) {
        try {
          child.kill();
        } catch {
          // Ignore kill error if already exited.
        }
      }
      await waitForExit;
    }
    this.#handleExit(null, 'DISPOSED', null);
  }
}
