import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { apply, inject, name } from '../lib/index.js';

const rootDir = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const mockServerPath = fileURLToPath(new URL('./mock-lean-lsp.mjs', import.meta.url));

function createMockContext() {
  const tools = new Map();
  const promptSections = new Map();
  const routes = new Map();
  const listeners = new Map();

  const ctx = {
    tools: {
      register(def) {
        tools.set(def.name, def);
        return () => tools.delete(def.name);
      },
    },
    systemPrompt: {
      section(def) {
        promptSections.set(def.name, def);
        return () => promptSections.delete(def.name);
      },
    },
    webServer: {
      register(def) {
        routes.set(def.path, def);
        return () => routes.delete(def.path);
      },
    },
    inject(deps, cb) {
      if (deps.every((d) => ctx[d])) {
        cb(ctx);
      }
    },
    effect(fn) {
      return fn();
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, []);
      listeners.get(event).push(fn);
    },
    emit(event) {
      for (const fn of listeners.get(event) || []) fn();
    },
  };

  return { ctx, tools, promptSections, routes };
}

function invokeRoute(handler, { method = 'POST', headers = {}, body = '' }) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    req.method = method;
    req.headers = headers;

    const res = {
      statusCode: 200,
      headers: {},
      body: '',
      writeHead(status, hdrs) {
        this.statusCode = status;
        this.headers = hdrs || {};
      },
      end(chunk) {
        this.body = chunk ? String(chunk) : '';
        resolve(this);
      },
    };

    const done = handler(req, res);
    queueMicrotask(() => {
      if (body) req.emit('data', Buffer.from(body, 'utf8'));
      req.emit('end');
    });
    void done;
  });
}

test('plugin registers 5 tools, systemPrompt, HTTP API with CSRF guard, and graceful missing-Lean fallback', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-lean4-int-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  const elanEmpty = path.join(tmpDir, 'no-elan');
  const { ctx, tools, promptSections, routes } = createMockContext();

  assert.equal(name, 'dsh-lean4');
  assert.deepEqual(inject, ['tools']);

  apply(ctx, {
    configPath: cfgPath,
    env: { PATH: '' },
    elanHome: elanEmpty,
  });

  t.after(async () => {
    ctx.emit('dispose');
    await new Promise((r) => setTimeout(r, 60));
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  // 1. All 5 tools registered
  assert.deepEqual(
    Array.from(tools.keys()).sort(),
    ['lean_check', 'lean_env_status', 'lean_goal', 'lean_hover', 'lean_lake'],
  );

  // 2. Graceful behavior when Lean 4 is NOT installed
  const envRes = await tools.get('lean_env_status').execute({}, { cwd: tmpDir });
  assert.equal(envRes.ok, true);
  assert.equal(envRes.ready, false);
  assert.equal(envRes.status, 'lean_not_installed');
  assert.match(envRes.text, /elan-init\.ps1/);

  const checkMissing = await tools.get('lean_check').execute({ code: 'theorem t : True := trivial' }, { cwd: tmpDir });
  assert.equal(checkMissing.ok, false);
  assert.equal(checkMissing.status, 'lean_not_installed');
  assert.equal(checkMissing.verified, false);

  // 3. systemPrompt registered & respects injectPrompt config
  const section = promptSections.get('dsh-lean4-protocol');
  assert.ok(section);
  assert.match(section.text(), /lean_check/);

  // 4. HTTP API CSRF check & saveConfig toggling injectPrompt
  const route = routes.get('/lean4/api');
  assert.ok(route);

  const badOrigin = await invokeRoute(route.handler, {
    method: 'POST',
    headers: { host: '127.0.0.1:3080', origin: 'https://evil.example' },
    body: JSON.stringify({ op: 'status' }),
  });
  assert.equal(badOrigin.statusCode, 403);

  const badMethod = await invokeRoute(route.handler, {
    method: 'GET',
    headers: { host: '127.0.0.1:3080' },
  });
  assert.equal(badMethod.statusCode, 405);

  const statusResp = await invokeRoute(route.handler, {
    method: 'POST',
    headers: { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080' },
    body: JSON.stringify({ op: 'status', workspace: tmpDir }),
  });
  assert.equal(statusResp.statusCode, 200);
  const statusJson = JSON.parse(statusResp.body);
  assert.equal(statusJson.ok, true);
  assert.equal(statusJson.env.ready, false);

  const saveResp = await invokeRoute(route.handler, {
    method: 'POST',
    headers: { host: 'localhost:3080', origin: 'app://dsh' },
    body: JSON.stringify({ op: 'saveConfig', config: { injectPrompt: false, lspTimeoutMs: 45000 } }),
  });
  assert.equal(saveResp.statusCode, 200);
  assert.equal(section.text(), '');
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).lspTimeoutMs, 45000);

  // External edit to config.json is picked up automatically via mtime hot-reload
  await new Promise((r) => setTimeout(r, 20));
  fs.writeFileSync(cfgPath, JSON.stringify({ injectPrompt: true, lspTimeoutMs: 60000 }), 'utf8');
  assert.match(section.text(), /lean_check/);

  const restartResp = await invokeRoute(route.handler, {
    method: 'POST',
    headers: { host: 'localhost:3080' },
    body: JSON.stringify({ op: 'restartLsp' }),
  });
  assert.equal(restartResp.statusCode, 200);
});

test('plugin works end-to-end through tools with mock LSP server and tracks run history for monitor API', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-lean4-tools-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  const { ctx, tools, routes } = createMockContext();

  apply(ctx, {
    configPath: cfgPath,
    resolveCommand: () => ({ command: process.execPath, args: [mockServerPath], mode: 'mock-lsp' }),
  });

  t.after(async () => {
    ctx.emit('dispose');
    await new Promise((r) => setTimeout(r, 60));
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  const checkRes = await tools.get('lean_check').execute(
    { code: 'theorem ok : 1 = 1 := rfl' },
    { agent: { session: { header: { cwd: tmpDir } } } },
  );
  assert.equal(checkRes.verified, true);

  const goalRes = await tools.get('lean_goal').execute(
    { code: 'theorem ok : 1 = 1 := by rfl', line: 1, column: 25 },
    { cwd: tmpDir },
  );
  assert.equal(goalRes.ok, true);
  assert.equal(goalRes.goalMode, 'tactic');

  const route = routes.get('/lean4/api');
  const monResp = await invokeRoute(route.handler, {
    method: 'POST',
    headers: { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080' },
    body: JSON.stringify({ op: 'monitor', workspace: tmpDir }),
  });
  assert.equal(monResp.statusCode, 200);
  const monJson = JSON.parse(monResp.body);
  assert.equal(monJson.ok, true);
  assert.equal(monJson.monitor.stats.totalRuns, 2);
  assert.equal(monJson.monitor.stats.verifiedRuns, 1);
  assert.equal(monJson.monitor.latestCheck.tool, 'lean_check');
  assert.equal(monJson.monitor.latestGoal.tool, 'lean_goal');
  assert.equal(monJson.pool.activeCount, 1);

  const clearResp = await invokeRoute(route.handler, {
    method: 'POST',
    headers: { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080' },
    body: JSON.stringify({ op: 'clearHistory' }),
  });
  assert.equal(clearResp.statusCode, 200);
  const clearJson = JSON.parse(clearResp.body);
  assert.equal(clearJson.monitor.history.length, 0);
  assert.equal(clearJson.monitor.stats.totalRuns, 0);
});

test('client.js registers settings.section and right-sidebar monitor tab in DSH module loader', () => {
  const clientCode = fs.readFileSync(path.join(rootDir, 'client.js'), 'utf8');
  let loadedModule = null;

  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(mod) {
          loadedModule = mod;
        },
      },
    },
  };
  vm.runInNewContext(clientCode, sandbox);

  assert.equal(loadedModule.id, 'dsh-lean4');
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useCallback: (fn) => fn,
    useEffect: () => {},
    useRef: (init) => ({ current: init }),
    useState: (init) => [init, () => {}],
  };
  const plugin = loadedModule.factory((id) => {
    assert.equal(id, 'react');
    return fakeReact;
  });

  assert.equal(plugin.name, 'dsh-lean4');
  assert.deepEqual(Array.from(plugin.inject), ['slots']);

  const registeredSlots = [];
  const registeredTabTypes = [];
  const mockClientCtx = {
    slots: {
      inject(slotName, factoryFn) {
        const res = factoryFn();
        if (res && typeof res[Symbol.iterator] === 'function') {
          for (const item of res) registeredSlots.push({ slotName, ...item });
        } else if (res) {
          registeredSlots.push({ slotName, ...res });
        }
        return () => {};
      },
      register(meta, Component) {
        return { meta, Component };
      },
    },
    sidebarRightTabs: {
      register(def) {
        registeredTabTypes.push(def);
        return () => {};
      },
    },
    inject(deps, cb) {
      if (deps.every((d) => mockClientCtx[d])) cb(mockClientCtx);
    },
    effect(fn) {
      return fn();
    },
  };

  plugin.apply(mockClientCtx);

  const settingsSlot = registeredSlots.find((s) => s.slotName === 'settings.section');
  assert.ok(settingsSlot);
  assert.equal(settingsSlot.meta.id, 'dsh-lean4');
  assert.equal(settingsSlot.meta.label(), 'Lean 4 证明引擎');
  assert.equal(settingsSlot.Component().type, 'section');

  assert.equal(registeredTabTypes.length, 1);
  assert.equal(registeredTabTypes[0].id, 'dsh-lean4');
  assert.equal(registeredTabTypes[0].kind, 'lean4');
  assert.equal(registeredTabTypes[0].title(), 'Lean 4 运行状态');
  assert.equal(registeredTabTypes[0].guide.length, 1);
  const glyphTree = registeredTabTypes[0].guide[0].icon({ size: 22 });
  assert.equal(glyphTree.type, 'svg');

  const sidebarSlot = registeredSlots.find((s) => s.slotName === 'sidebar.right.pane.tab');
  assert.ok(sidebarSlot);
  assert.equal(sidebarSlot.meta.key, 'dsh-lean4');
  const monitorTree = sidebarSlot.Component();
  assert.equal(monitorTree.type, 'div');
  assert.equal(monitorTree.props['aria-label'], 'Lean 4 运行状态');
});

test('install-desktop and uninstall-desktop scripts cleanly manage profile link and backup', (t) => {
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-lean4-profile-'));
  t.after(() => fs.rmSync(tmpProfile, { recursive: true, force: true }));

  const pkgPath = path.join(tmpProfile, 'package.json');
  const initialPkg = {
    name: 'dsh-profile-desktop',
    private: true,
    dependencies: { 'existing-pkg': '1.0.0' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
  };
  fs.writeFileSync(pkgPath, JSON.stringify(initialPkg, null, 2) + '\n', 'utf8');

  execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'install-desktop.mjs'), '--profile-dir', tmpProfile]);

  assert.equal(fs.existsSync(path.join(tmpProfile, 'package.json.before-dsh-lean4.bak')), true);
  const installedPkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  assert.ok(installedPkg.dependencies['dsh-lean4'].startsWith('link:'));
  assert.equal(installedPkg.dsh.profile.bundles.includes('dsh-lean4'), true);

  const linkPath = path.join(tmpProfile, 'node_modules', 'dsh-lean4');
  assert.equal(fs.lstatSync(linkPath).isSymbolicLink(), true);
  assert.equal(fs.existsSync(path.join(linkPath, 'lib', 'index.js')), true);

  execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'uninstall-desktop.mjs'), '--profile-dir', tmpProfile]);
  const uninstalledPkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  assert.equal(Object.hasOwn(uninstalledPkg.dependencies, 'dsh-lean4'), false);
  assert.equal(uninstalledPkg.dsh.profile.bundles.includes('dsh-lean4'), false);
  assert.equal(fs.existsSync(linkPath), false);
});

const ALLOWED_SCHEMA_KEYWORDS = new Set([
  'type', 'oneOf', 'properties', 'required', 'additionalProperties',
  'items', 'enum', 'const', 'description', 'title', 'default', 'examples',
]);
const ALLOWED_SCHEMA_TYPES = new Set([
  'object', 'array', 'string', 'number', 'integer', 'boolean', 'null',
]);

function assertStrictDshSchemaSubset(node, loc) {
  assert.equal(typeof node, 'object', `${loc} must be an object`);
  assert.notEqual(node, null, `${loc} must not be null`);
  for (const key of Object.keys(node)) {
    assert.equal(ALLOWED_SCHEMA_KEYWORDS.has(key), true, `${loc}.${key} is not in DSH JSON Schema subset`);
  }
  if (Object.hasOwn(node, 'type')) {
    assert.equal(typeof node.type, 'string', `${loc}.type must be a single string`);
    assert.equal(ALLOWED_SCHEMA_TYPES.has(node.type), true, `${loc}.type (${node.type}) invalid`);
  }
  if (Object.hasOwn(node, 'oneOf')) {
    assert.equal(Array.isArray(node.oneOf), true, `${loc}.oneOf must be an array`);
    assert.ok(node.oneOf.length >= 2, `${loc}.oneOf must have at least 2 branches`);
    node.oneOf.forEach((branch, idx) => assertStrictDshSchemaSubset(branch, `${loc}.oneOf[${idx}]`));
  }
  if (Object.hasOwn(node, 'properties')) {
    for (const [prop, sub] of Object.entries(node.properties)) {
      assertStrictDshSchemaSubset(sub, `${loc}.properties.${prop}`);
    }
  }
  if (Object.hasOwn(node, 'items')) {
    assertStrictDshSchemaSubset(node.items, `${loc}.items`);
  }
}

test('all registered tools strictly conform to DSH JSON Schema subset', () => {
  const { ctx, tools } = createMockContext();
  apply(ctx, {});
  try {
    for (const [toolName, def] of tools.entries()) {
      assertStrictDshSchemaSubset(def.parameters, `${toolName}.parameters`);
      assertStrictDshSchemaSubset(def.output.schema, `${toolName}.output.schema`);
      assert.equal(typeof def.output.render, 'function');
    }
  } finally {
    ctx.emit('dispose');
  }
});

test('package.json, locale files, and icon.svg follow dsh-package-manifest rules', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  assert.equal(pkg.dsh?.manifestVersion, 1);
  assert.equal(pkg.icon, 'icon.svg');
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.equal(pkg.exports['./icon'], './icon.svg');
  assert.equal(pkg.exports['./cordis.patch.yml'], './cordis.patch.yml');

  const iconPath = path.join(rootDir, pkg.icon);
  const iconBytes = fs.readFileSync(iconPath);
  assert.ok(iconBytes.length > 0 && iconBytes.length <= 256 * 1024);

  for (const lang of ['en', 'zh']) {
    const loc = JSON.parse(fs.readFileSync(path.join(rootDir, 'locale', `${lang}.json`), 'utf8'));
    assert.equal(typeof loc.meta?.title, 'string');
    assert.ok(loc.meta.title.trim().length > 0);
    assert.equal(typeof loc.meta?.description, 'string');
    assert.ok(loc.meta.description.trim().length > 0);
  }
});

test('plugin disposes a failed LSP initialization before returning and can retry', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-lean4-init-fail-'));
  const { ctx, tools, routes } = createMockContext();
  const children = [];
  let failureMode = '--reject-initialize';

  apply(ctx, {
    configPath: path.join(tmpDir, 'config.json'),
    lspTimeoutMs: 1000,
    resolveCommand: () => ({
      command: process.execPath,
      args: [mockServerPath, ...(failureMode ? [failureMode] : [])],
      mode: 'mock-lsp',
    }),
    spawnFn: (...args) => {
      const child = spawn(...args);
      children.push(child);
      return child;
    },
  });

  t.after(async () => {
    ctx.emit('dispose');
    // Always clean up even when a regression leaves an untracked subprocess.
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    }
    await Promise.all(children.map((child) => (
      child.exitCode !== null || child.signalCode !== null
        ? Promise.resolve()
        : new Promise((resolve) => child.once('exit', resolve))
    )));
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  const runCheck = () => tools.get('lean_check').execute(
    { code: 'theorem ok : True := trivial' },
    { cwd: tmpDir },
  );
  for (const [mode, message] of [
    ['--reject-initialize', /mock initialize rejected/],
    ['--ignore-initialize', /请求超时.*initialize/],
  ]) {
    failureMode = mode;
    const failed = await runCheck();
    assert.equal(failed.ok, false);
    assert.match(failed.text, message);
    const child = children.at(-1);
    assert.ok(child.exitCode !== null || child.signalCode !== null, 'failed initialization leaked a child process');
    const status = await invokeRoute(routes.get('/lean4/api').handler, {
      method: 'POST',
      headers: { host: 'localhost:3080' },
      body: JSON.stringify({ op: 'monitor', workspace: tmpDir }),
    });
    assert.equal(JSON.parse(status.body).pool.totalCount, 0);
  }

  failureMode = '';
  const recovered = await runCheck();
  assert.equal(recovered.verified, true);
  assert.equal(children.length, 3);
});

test('lean_check never reports a timed-out elaboration as verified, including monitor history', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-lean4-timeout-'));
  const { ctx, tools, routes } = createMockContext();

  apply(ctx, {
    configPath: path.join(tmpDir, 'config.json'),
    resolveCommand: () => ({ command: process.execPath, args: [mockServerPath], mode: 'mock-lsp' }),
  });

  t.after(async () => {
    ctx.emit('dispose');
    await new Promise((r) => setTimeout(r, 60));
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });

  const check = (code) => tools.get('lean_check').execute({ code, timeoutMs: 1000 }, { cwd: tmpDir });
  const noDiagnostics = await check('-- MOCK_STALLED_ELABORATION\ntheorem ok : True := trivial');
  assert.equal(noDiagnostics.status, 'timeout');
  assert.equal(noDiagnostics.timedOut, true);
  assert.equal(noDiagnostics.errorCount, 0);
  assert.deepEqual(noDiagnostics.diagnostics, []);
  assert.match(noDiagnostics.text, /验证未通过.*timeout/);
  assert.equal(noDiagnostics.verified, false, 'lack of errors before completion does not verify a proof');

  const partial = await check('-- MOCK_STALLED_ELABORATION\n-- MOCK_PARTIAL_WARNING\ntheorem ok : True := trivial');
  assert.equal(partial.status, 'timeout');
  assert.equal(partial.timedOut, true);
  assert.equal(partial.verified, false);
  assert.equal(partial.errorCount, 0);
  assert.equal(partial.warningCount, 1);
  assert.equal(partial.diagnostics[0].message, 'mock partial warning');

  const monitor = async () => {
    const resp = await invokeRoute(routes.get('/lean4/api').handler, {
      method: 'POST',
      headers: { host: 'localhost:3080' },
      body: JSON.stringify({ op: 'monitor', workspace: tmpDir }),
    });
    return JSON.parse(resp.body).monitor;
  };
  const pendingHistory = await monitor();
  assert.equal(pendingHistory.stats.verifiedRuns, 0);
  assert.equal(pendingHistory.stats.failedRuns, 2);
  assert.equal(pendingHistory.latestCheck.status, 'timeout');
  assert.equal(pendingHistory.latestCheck.verified, false);
  assert.equal(pendingHistory.latestCheck.warningCount, 1);

  const recovered = await check('theorem ok : True := trivial');
  assert.equal(recovered.status, 'verified');
  assert.equal(recovered.timedOut, false);
  assert.equal(recovered.verified, true);
  assert.deepEqual(recovered.diagnostics, []);
  const successHistory = await monitor();
  assert.equal(successHistory.stats.verifiedRuns, 1);
  assert.equal(successHistory.stats.failedRuns, 2);
});
