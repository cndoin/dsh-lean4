import { probeEnvironment } from './env.js';

const MAX_BODY_BYTES = 64 * 1024;
const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

/**
 * Validate same-origin / local desktop origin to block cross-site POST CSRF.
 * Matches DSH host conventions: local Host + matching Origin (or app:// / null for Electron).
 * @param {import('node:http').IncomingMessage} req
 */
export function isAllowedLocalOrigin(req) {
  const headers = req?.headers || {};
  const host = typeof headers.host === 'string' ? headers.host.trim() : '';
  if (!LOCAL_HOST_RE.test(host)) return false;

  const origin = typeof headers.origin === 'string' ? headers.origin.trim() : '';
  if (!origin) return true;
  if (origin === 'null' || /^app:\/\//i.test(origin) || /^file:\/\//i.test(origin)) {
    return true;
  }

  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

function readJsonBody(req, limitBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > limitBytes) {
        settled = true;
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(Object.assign(new Error('JSON body must be an object'), { status: 400 }));
          return;
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

/**
 * Create the HTTP handler for `POST /lean4/api`.
 * Exposed separately for direct unit testing.
 */
export function createLeanHttpHandler(state) {
  return async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'POST only' });
      return;
    }

    if (!isAllowedLocalOrigin(req)) {
      sendJson(res, 403, { ok: false, error: 'Forbidden origin' });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, err?.status || 400, { ok: false, error: err?.message || 'Bad request' });
      return;
    }

    const op = typeof body.op === 'string' ? body.op.trim() : 'status';

    try {
      if (op === 'status') {
        const config = state.getConfig();
        const env = await probeEnvironment({
          workspace: body.workspace || config.defaultWorkspace || process.cwd(),
          config,
          env: state.env,
          elanHome: state.elanHome,
        });
        state.lastEnvProbe = env;
        sendJson(res, 200, {
          ok: true,
          op: 'status',
          pluginVersion: state.pluginVersion,
          config,
          env,
          pool: state.pool.getStatus(),
          monitor: state.monitor?.getSnapshot() || null,
        });
        return;
      }

      if (op === 'monitor') {
        const config = state.getConfig();
        let env = state.lastEnvProbe;
        if (!env) {
          env = await probeEnvironment({
            workspace: body.workspace || config.defaultWorkspace || process.cwd(),
            config,
            env: state.env,
            elanHome: state.elanHome,
          });
          state.lastEnvProbe = env;
        }
        sendJson(res, 200, {
          ok: true,
          op: 'monitor',
          pluginVersion: state.pluginVersion,
          env,
          pool: state.pool.getStatus(),
          monitor: state.monitor?.getSnapshot() || null,
        });
        return;
      }

      if (op === 'clearHistory') {
        state.monitor?.clear();
        sendJson(res, 200, {
          ok: true,
          op: 'clearHistory',
          pool: state.pool.getStatus(),
          monitor: state.monitor?.getSnapshot() || null,
        });
        return;
      }

      if (op === 'saveConfig') {
        const patch = body.config && typeof body.config === 'object' ? body.config : {};
        const nextConfig = state.updateConfig(patch);
        const env = await probeEnvironment({
          workspace: nextConfig.defaultWorkspace || process.cwd(),
          config: nextConfig,
          env: state.env,
          elanHome: state.elanHome,
        });
        state.lastEnvProbe = env;
        sendJson(res, 200, {
          ok: true,
          op: 'saveConfig',
          config: nextConfig,
          env,
          pool: state.pool.getStatus(),
          monitor: state.monitor?.getSnapshot() || null,
        });
        return;
      }

      if (op === 'restartLsp') {
        const result = await state.pool.restart(body.workspace);
        sendJson(res, 200, {
          ok: true,
          op: 'restartLsp',
          ...result,
          pool: state.pool.getStatus(),
          monitor: state.monitor?.getSnapshot() || null,
        });
        return;
      }

      sendJson(res, 400, { ok: false, error: `Unsupported op: ${op}` });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || String(err) });
    }
  };
}

/**
 * Register `POST /lean4/api` on Cordis `webServer`.
 */
export function registerLeanHttpApi(ctx, state) {
  const ws = ctx?.webServer;
  if (!ws || typeof ws.register !== 'function') return () => {};

  return ws.register({
    kind: 'exact',
    path: '/lean4/api',
    handler: createLeanHttpHandler(state),
  });
}
