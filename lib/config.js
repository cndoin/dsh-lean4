import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULTS = Object.freeze({
  enabled: true,
  injectPrompt: true,
  allowSorry: false,
  elanPath: '',
  lakePath: '',
  leanPath: '',
  defaultWorkspace: '',
  lspTimeoutMs: 30000,
  lspIdleTimeoutMs: 300000,
  lakeTimeoutMs: 120000,
  maxServers: 3,
});

const BOOLEAN_KEYS = ['enabled', 'injectPrompt', 'allowSorry'];
const STRING_KEYS = ['elanPath', 'lakePath', 'leanPath', 'defaultWorkspace'];
const NUMERIC_BOUNDS = {
  lspTimeoutMs: { min: 1000, max: 300000 },
  lspIdleTimeoutMs: { min: 5000, max: 3600000 },
  lakeTimeoutMs: { min: 5000, max: 1800000 },
  maxServers: { min: 1, max: 16 },
};

/**
 * Resolve the DSH home directory from environment or user home.
 * @returns {string}
 */
export function resolveDshHome() {
  const envHome = process.env.DSH_HOME;
  if (typeof envHome === 'string' && envHome.trim()) {
    return path.resolve(envHome.trim());
  }
  return path.join(os.homedir(), '.dsh');
}

/**
 * Resolve the persistent plugin config JSON path under DSH home.
 * @param {string} [dshHome]
 * @returns {string}
 */
export function getConfigPath(dshHome = resolveDshHome()) {
  return path.join(dshHome, 'lean4', 'config.json');
}

function coerceBoolean(value, fallback) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (/^(false|0|no|off)$/.test(trimmed)) return false;
    if (/^(true|1|yes|on)$/.test(trimmed)) return true;
  }
  return fallback;
}

function clampNumber(value, fallback, { min, max }) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const rounded = Math.round(num);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

/**
 * Normalize raw config object into safe defaults and clamped bounds.
 * @param {Record<string, unknown>} [raw]
 * @returns {typeof DEFAULTS}
 */
export function normalizeConfig(raw = {}) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = { ...DEFAULTS };

  for (const key of BOOLEAN_KEYS) {
    if (Object.hasOwn(src, key) && src[key] !== undefined) {
      out[key] = coerceBoolean(src[key], DEFAULTS[key]);
    }
  }

  for (const key of STRING_KEYS) {
    if (Object.hasOwn(src, key) && src[key] !== undefined && src[key] !== null) {
      out[key] = String(src[key]).trim();
    }
  }

  for (const [key, bounds] of Object.entries(NUMERIC_BOUNDS)) {
    if (Object.hasOwn(src, key) && src[key] !== undefined && src[key] !== '') {
      out[key] = clampNumber(src[key], DEFAULTS[key], bounds);
    }
  }

  return out;
}

function readJsonFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return {};
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Load persisted config merged after Cordis/runtime overrides (persisted user edits win).
 * @param {Record<string, unknown>} [overrides]
 * @param {string} [configPath]
 * @returns {typeof DEFAULTS}
 */
export function loadConfig(overrides = {}, configPath = getConfigPath()) {
  const persisted = readJsonFile(configPath);
  return normalizeConfig({ ...overrides, ...persisted });
}

/**
 * Persist a partial configuration patch atomically to disk.
 * @param {Record<string, unknown>} patch
 * @param {string} [configPath]
 * @returns {typeof DEFAULTS}
 */
export function saveConfig(patch = {}, configPath = getConfigPath()) {
  const current = readJsonFile(configPath);
  const next = normalizeConfig({ ...current, ...(patch && typeof patch === 'object' ? patch : {}) });
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, configPath);
  return next;
}
