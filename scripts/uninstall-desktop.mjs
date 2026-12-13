#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PLUGIN_NAME = 'dsh-lean4';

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
  const linkPath = path.join(profileDir, 'node_modules', PLUGIN_NAME);

  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.dependencies && Object.hasOwn(pkg.dependencies, PLUGIN_NAME)) {
      delete pkg.dependencies[PLUGIN_NAME];
    }
    if (Array.isArray(pkg.dsh?.profile?.bundles)) {
      pkg.dsh.profile.bundles = pkg.dsh.profile.bundles.filter((name) => name !== PLUGIN_NAME);
    }
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
    console.log(`已从 ${pkgPath} 移除 ${PLUGIN_NAME}`);
  }

  try {
    const stat = fs.lstatSync(linkPath);
    if (stat.isSymbolicLink()) {
      // Unlink the reparse point itself: a junction whose target is gone still
      // occupies the name, and `rmSync` follows the link before removing it.
      try {
        fs.unlinkSync(linkPath);
      } catch {
        fs.rmSync(linkPath, { recursive: true, force: true });
      }
      console.log(`已移除链接: ${linkPath}`);
    } else {
      console.warn(`跳过非符号链接目录: ${linkPath}`);
    }
  } catch {
    // Link does not exist.
  }

  console.log('卸载完成，重启 DeepSeek Harness 桌面端即可生效。');
}

main();
