import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const INSTALL_GUIDE = Object.freeze({
  windows: 'irm https://raw.githubusercontent.com/leanprover/elan/master/elan-init.ps1 | iex',
  unix: 'curl https://elan.lean-lang.org/elan-init.sh -sSf | sh',
  docsUrl: 'https://lean-lang.org/lean4/doc/setup.html',
  note: '安装 elan 后请重启 DeepSeek Harness（或在插件设置中填入 lean.exe / lake.exe 路径）。',
});

function isExecutableFile(filePath) {
  try {
    if (!filePath) return false;
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return false;
    if (process.platform === 'win32') return true;
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function candidateNames(toolName) {
  if (process.platform === 'win32') {
    return [`${toolName}.exe`, `${toolName}.cmd`, toolName];
  }
  return [toolName];
}

function findInDirectories(toolName, dirs) {
  const names = candidateNames(toolName);
  for (const dir of dirs) {
    if (!dir) continue;
    for (const fileName of names) {
      const fullPath = path.join(dir, fileName);
      if (isExecutableFile(fullPath)) {
        return { path: fullPath, source: dir };
      }
    }
  }
  return null;
}

function resolveSingleTool(toolName, explicitPath, pathDirs, elanBinDir) {
  if (explicitPath) {
    const resolved = path.resolve(explicitPath);
    if (isExecutableFile(resolved)) {
      return { path: resolved, source: 'config', found: true };
    }
    return { path: resolved, source: 'config-missing', found: false };
  }

  const fromPath = findInDirectories(toolName, pathDirs);
  if (fromPath) {
    return { path: fromPath.path, source: 'PATH', found: true };
  }

  if (elanBinDir) {
    const fromElan = findInDirectories(toolName, [elanBinDir]);
    if (fromElan) {
      return { path: fromElan.path, source: 'elan-home', found: true };
    }
  }

  return { path: '', source: 'not-found', found: false };
}

/**
 * Locate elan, lake, and lean executables from explicit config, PATH, or ~/.elan/bin.
 * @param {Record<string, any>} [config]
 * @param {{ env?: NodeJS.ProcessEnv, elanHome?: string }} [options]
 */
export function resolveExecutables(config = {}, options = {}) {
  const env = options.env || process.env;
  const rawPath = env.PATH || env.Path || '';
  const pathDirs = rawPath
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter(Boolean);
  const elanHome = options.elanHome || env.ELAN_HOME || path.join(os.homedir(), '.elan');
  const elanBinDir = path.join(elanHome, 'bin');

  return {
    elan: resolveSingleTool('elan', config.elanPath, pathDirs, elanBinDir),
    lake: resolveSingleTool('lake', config.lakePath, pathDirs, elanBinDir),
    lean: resolveSingleTool('lean', config.leanPath, pathDirs, elanBinDir),
  };
}

/**
 * Walk upward from workspaceDir to detect Lean 4 / Lake project metadata.
 * @param {string} [workspaceDir]
 */
export function detectProjectInfo(workspaceDir = process.cwd()) {
  const startDir = path.resolve(workspaceDir || process.cwd());
  let current = startDir;
  let projectRoot = '';
  let lakefile = '';
  let toolchainPath = '';

  try {
    if (fs.existsSync(current) && fs.statSync(current).isFile()) {
      current = path.dirname(current);
    }
  } catch {
    // Keep current if stat fails.
  }

  for (let depth = 0; depth < 12; depth += 1) {
    const toml = path.join(current, 'lakefile.toml');
    const leanLake = path.join(current, 'lakefile.lean');
    const tc = path.join(current, 'lean-toolchain');

    if (!lakefile) {
      if (fs.existsSync(toml)) lakefile = toml;
      else if (fs.existsSync(leanLake)) lakefile = leanLake;
    }
    if (!toolchainPath && fs.existsSync(tc)) {
      toolchainPath = tc;
    }
    if (lakefile || toolchainPath) {
      projectRoot = current;
      break;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  const root = projectRoot || startDir;
  let toolchain = '';
  if (toolchainPath) {
    try {
      toolchain = fs.readFileSync(toolchainPath, 'utf8').trim();
    } catch {
      toolchain = '';
    }
  }

  const hasLakeManifest = fs.existsSync(path.join(root, 'lake-manifest.json'));
  const mathlibPkgDir = path.join(root, '.lake', 'packages', 'mathlib');
  const lakeBuildDir = path.join(root, '.lake', 'build');
  const mathlibOlean = path.join(mathlibPkgDir, '.lake', 'build', 'lib', 'lean', 'Mathlib.olean');
  const rootMathlibOlean = path.join(lakeBuildDir, 'lib', 'lean', 'Mathlib.olean');

  return {
    workspace: startDir,
    projectRoot: root,
    isLakeProject: Boolean(lakefile),
    lakefile: lakefile || null,
    toolchainPath: toolchainPath || null,
    toolchain: toolchain || null,
    hasLakeManifest,
    hasMathlibPackage: fs.existsSync(mathlibPkgDir),
    hasLakeBuild: fs.existsSync(lakeBuildDir),
    hasMathlibCache: fs.existsSync(mathlibOlean) || fs.existsSync(rootMathlibOlean),
  };
}

function readVersion(executablePath, timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (!executablePath) {
      resolve(null);
      return;
    }
    execFile(executablePath, ['--version'], { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, version: '', error: err.message });
        return;
      }
      const line = `${stdout || ''}\n${stderr || ''}`
        .split(/\r?\n/)
        .map((s) => s.trim())
        .find(Boolean) || '';
      resolve({ ok: true, version: line, error: '' });
    });
  });
}

/**
 * Probe local Lean 4 toolchain availability and workspace project status.
 * @param {{ workspace?: string, config?: Record<string, any>, env?: NodeJS.ProcessEnv, elanHome?: string, skipVersionCheck?: boolean }} [options]
 */
export async function probeEnvironment(options = {}) {
  const executables = resolveExecutables(options.config || {}, {
    env: options.env,
    elanHome: options.elanHome,
  });
  const project = detectProjectInfo(options.workspace || options.config?.defaultWorkspace || process.cwd());

  const [elanVer, lakeVer, leanVer] = options.skipVersionCheck
    ? [null, null, null]
    : await Promise.all([
        executables.elan.found ? readVersion(executables.elan.path) : null,
        executables.lake.found ? readVersion(executables.lake.path) : null,
        executables.lean.found ? readVersion(executables.lean.path) : null,
      ]);

  const leanReady = executables.lean.found && (leanVer ? leanVer.ok : true);
  const lakeReady = executables.lake.found && (lakeVer ? lakeVer.ok : true);

  return {
    ready: leanReady,
    status: leanReady ? 'ready' : 'lean_not_installed',
    platform: process.platform,
    arch: process.arch,
    executables: {
      elan: { ...executables.elan, version: elanVer?.version || '', versionError: elanVer?.error || '' },
      lake: { ...executables.lake, version: lakeVer?.version || '', versionError: lakeVer?.error || '' },
      lean: { ...executables.lean, version: leanVer?.version || '', versionError: leanVer?.error || '' },
    },
    lakeReady,
    project,
    installGuide: INSTALL_GUIDE,
  };
}
