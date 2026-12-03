#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_NAME = 'dsh-lean4';
const pluginDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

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

  let existingStat = null;
  try {
    existingStat = fs.lstatSync(linkPath);
  } catch {
    existingStat = null;
  }

  if (existingStat) {
    if (!existingStat.isSymbolicLink()) {
      console.error(`拒绝覆盖非符号链接目录: ${linkPath}`);
      process.exit(1);
    }
    fs.rmSync(linkPath, { recursive: true, force: true });
  }

  fs.symlinkSync(pluginDir, linkPath, 'junction');
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

  console.log(`已将 ${PLUGIN_NAME} 挂载到 DSH desktop profile:`);
  console.log(`  package.json: ${pkgPath}`);
  console.log(`  junction:     ${linkPath} -> ${pluginDir}`);
  console.log('重启 DeepSeek Harness 桌面端即可生效。');
}

main();
