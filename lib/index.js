import fs from 'node:fs';
import { createRequire } from 'node:module';
import { getConfigPath, loadConfig, saveConfig } from './config.js';
import { registerLeanHttpApi } from './http-api.js';
import { LeanLspPool } from './lsp-pool.js';
import { LeanRunTracker } from './monitor.js';
import { registerLeanPrompt } from './prompt.js';
import { registerLeanTools } from './tools.js';

const require = createRequire(import.meta.url);
const manifest = require('../package.json');

export const name = manifest.name;
export const inject = ['tools'];

function readMtimeMs(filePath) {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return -1;
  }
}

/**
 * Cordis plugin entry point for DeepSeek Harness (`dsh`).
 * @param {any} ctx
 * @param {Record<string, unknown>} [cordisConfig]
 */
export function apply(ctx, cordisConfig = {}) {
  const cfgPath = typeof cordisConfig?.configPath === 'string' && cordisConfig.configPath
    ? cordisConfig.configPath
    : getConfigPath();

  let currentConfig = loadConfig(cordisConfig, cfgPath);
  let lastConfigMtimeMs = readMtimeMs(cfgPath);

  // DSH 0.4 owns each Session's effective working directory through
  // `ctx.workingDirectory`; the Session header only keeps the original project.
  // Resolve it lazily so profiles without the service keep loading.
  let workingDirectory = null;
  if (typeof ctx.inject === 'function') {
    ctx.inject(['workingDirectory'], (subCtx) => {
      workingDirectory = subCtx?.workingDirectory ?? null;
      if (typeof subCtx?.effect === 'function') {
        subCtx.effect(() => () => {
          workingDirectory = null;
        }, 'dsh-lean4: working directory');
      }
    });
  }

  const pool = new LeanLspPool({
    spawnFn: typeof cordisConfig?.spawnFn === 'function' ? cordisConfig.spawnFn : undefined,
    env: cordisConfig?.env,
    elanHome: cordisConfig?.elanHome,
    resolveCommand: typeof cordisConfig?.resolveCommand === 'function' ? cordisConfig.resolveCommand : undefined,
  });

  const monitor = new LeanRunTracker();

  const state = {
    pluginVersion: manifest.version,
    pool,
    monitor,
    lastEnvProbe: null,
    env: cordisConfig?.env,
    elanHome: cordisConfig?.elanHome,
    execFileFn: cordisConfig?.execFileFn,
    getWorkingDirectory: () => workingDirectory,
    getConfig: () => {
      const mtimeMs = readMtimeMs(cfgPath);
      if (mtimeMs !== lastConfigMtimeMs) {
        currentConfig = loadConfig(cordisConfig, cfgPath);
        lastConfigMtimeMs = mtimeMs;
      }
      return currentConfig;
    },
    updateConfig: (patch) => {
      currentConfig = saveConfig(patch, cfgPath);
      lastConfigMtimeMs = readMtimeMs(cfgPath);
      return currentConfig;
    },
  };

  const disposeTools = registerLeanTools(ctx, state);

  // Attach optional Cordis services lazily so profiles without webServer/systemPrompt still boot cleanly.
  let disposePrompt = () => {};
  let disposeHttp = () => {};

  if (typeof ctx.inject === 'function') {
    ctx.inject(['systemPrompt'], (subCtx) => {
      if (typeof subCtx?.effect === 'function') {
        subCtx.effect(() => registerLeanPrompt(subCtx, state.getConfig));
      } else {
        disposePrompt = registerLeanPrompt(subCtx, state.getConfig);
      }
    });
    ctx.inject(['webServer'], (subCtx) => {
      if (typeof subCtx?.effect === 'function') {
        subCtx.effect(() => registerLeanHttpApi(subCtx, state));
      } else {
        disposeHttp = registerLeanHttpApi(subCtx, state);
      }
    });
  } else {
    disposePrompt = registerLeanPrompt(ctx, state.getConfig);
    disposeHttp = registerLeanHttpApi(ctx, state);
  }

  const releaseResources = async () => {
    try { disposePrompt(); } catch { /* ignore */ }
    try { disposeHttp(); } catch { /* ignore */ }
    try { disposeTools(); } catch { /* ignore */ }
    await pool.disposeAll().catch(() => {});
  };
  if (typeof ctx.effect === 'function') {
    // Cordis 0.4 unloads effects and awaits their disposers on HMR/disable.
    ctx.effect(() => releaseResources, 'dsh-lean4: resources');
  } else if (typeof ctx.on === 'function') {
    ctx.on('dispose', () => { void releaseResources(); });
  }
}
