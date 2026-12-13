#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_NAME = 'dsh-lean4';
const pluginDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

/**
 * Remove an existing entry at `linkPath`, including a dangling Windows junction.
 *
 * A junction whose target no longer exists (for example after the checkout moved
 * to another drive) still occupies the name. `rmSync` follows the link before
 * unlinking, so it fails on such a junction and leaves it in place; the plain
 * `unlinkSync` removes the reparse point itself without touching any target.
 * @param {string} linkPath - absolute path to remove.
 */
function removeExistingLink(linkPath) {
  let stat;
  try {
    stat = fs.lstatSync(linkPath);
  } catch {
    return;
  }
  if (!stat.isSymbolicLink()) {
    throw new Error(`拒绝覆盖非符号链接目录: ${linkPath}`);
  }
  try {
    fs.unlinkSync(linkPath);
    return;
  } catch {
    // A directory junction can refuse unlink; fall back to a recursive remove.
  }
  fs.rmSync(linkPath, { recursive: true, force: true });
}

function resolveDesktopProfileDir() {
  const idx = process.argv.indexOf('--profile-dir');
  if (idx >= 0 && process.argv[idx + 1]) {
    return path.resolve(process.argv[idx + 1]);
  }
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  return path.join(dshHome, 'profiles', 'desktop');
}

function main() {
  const profileDir = resolveDesktopProfileDir();
  const pkgPath = path.join(profileDir, 'package.json');
  const backupPath = path.join(profileDir, 'package.json.before-dsh-lean4.bak');
  const nodeModulesDir = path.join(profileDir, 'node_modules');
  const linkPath = path.join(nodeModulesDir, PLUGIN_NAME);

  if (!fs.existsSync(pkgPath)) {
    console.error(`找不到 DSH desktop profile 的 package.json: ${pkgPath}`);
    process.exit(1);
  }

  const rawPkg = fs.readFileSync(pkgPath, 'utf8');
  let pkg;
  try {
    pkg = JSON.parse(rawPkg);
  } catch (err) {
    console.error(`解析 ${pkgPath} 失败: ${err.message}`);
    process.exit(1);
  }

  if (!fs.existsSync(backupPath)) {
    fs.writeFileSync(backupPath, rawPkg, 'utf8');
    console.log(`已创建备份: ${backupPath}`);
  }

  if (!pkg.dependencies || typeof pkg.dependencies !== 'object') {
    pkg.dependencies = {};
  }
  const linkTarget = `link:${pluginDir.replace(/\\/g, '/')}`;
  pkg.dependencies[PLUGIN_NAME] = linkTarget;

  if (!pkg.dsh || typeof pkg.dsh !== 'object') pkg.dsh = {};
  if (!pkg.dsh.profile || typeof pkg.dsh.profile !== 'object') pkg.dsh.profile = {};
  if (!Array.isArray(pkg.dsh.profile.bundles)) pkg.dsh.profile.bundles = [];
  if (!pkg.dsh.profile.bundles.includes(PLUGIN_NAME)) {
    pkg.dsh.profile.bundles.push(PLUGIN_NAME);
  }

  fs.mkdirSync(nodeModulesDir, { recursive: true });

  try {
    removeExistingLink(linkPath);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }

  fs.symlinkSync(pluginDir, linkPath, 'junction');
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

  console.log(`已将 ${PLUGIN_NAME} 挂载到 DSH desktop profile:`);
  console.log(`  package.json: ${pkgPath}`);
  console.log(`  junction:     ${linkPath} -> ${pluginDir}`);
  console.log('重启 DeepSeek Harness 桌面端即可生效。');
}

main();
