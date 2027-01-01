window.__ModuleLoader__.load({
  id: 'dsh-lean4',
  factory: (require) => {
    const { createElement: h, useCallback, useEffect, useRef, useState } = require('react');

    const STYLE_ID = 'dsh-lean4-styles';

    const CSS_TEXT = `
@keyframes dshLeanPulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.84); }
}

.dsh-lean4-root,
.dsh-lean4-settings {
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 13px;
  line-height: 1.45;
  box-sizing: border-box;
}

.dsh-lean4-root {
  display: grid;
  gap: 10px;
  padding: 12px;
  align-content: start;
  overflow-y: auto;
  height: 100%;
}

.dsh-lean4-settings {
  display: grid;
  gap: 14px;
  width: 100%;
  max-width: 740px;
}

.dsh-lean4-card {
  background: var(--dsw-alias-bg-layer-1, rgba(127, 127, 127, 0.06));
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(127, 127, 127, 0.24));
  border-radius: var(--dsw-radius-xl, 12px);
  padding: 12px;
  display: grid;
  gap: 10px;
}

.dsh-lean4-hero {
  background: linear-gradient(135deg, rgba(56, 189, 248, 0.11), rgba(99, 102, 241, 0.06) 55%, var(--dsw-alias-bg-layer-1, rgba(127, 127, 127, 0.06)));
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(127, 127, 127, 0.26));
  border-radius: var(--dsw-radius-xl, 12px);
  padding: 12px;
  display: grid;
  gap: 10px;
}

.dsh-lean4-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.dsh-lean4-between {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.dsh-lean4-emblem {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  background: linear-gradient(135deg, #0f172a, #1e293b);
  border: 1px solid rgba(56, 189, 248, 0.45);
  color: #f8fafc;
  font-family: Georgia, serif;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: -0.5px;
}

.dsh-lean4-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}

.dsh-lean4-muted {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, rgba(127, 127, 127, 0.85));
}

.dsh-lean4-btn {
  appearance: none;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(127, 127, 127, 0.32));
  background: var(--dsw-alias-bg-module-platform, rgba(127, 127, 127, 0.08));
  color: var(--dsw-alias-label-primary, inherit);
  border-radius: 8px;
  padding: 5px 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, opacity 140ms ease;
}

.dsh-lean4-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.16));
}

.dsh-lean4-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.dsh-lean4-btn-primary {
  background: rgba(56, 189, 248, 0.16);
  border-color: rgba(56, 189, 248, 0.48);
  color: #38bdf8;
}

.dsh-lean4-btn-primary:hover:not(:disabled) {
  background: rgba(56, 189, 248, 0.24);
}

.dsh-lean4-btn-active {
  background: rgba(34, 197, 94, 0.14);
  border-color: rgba(34, 197, 94, 0.42);
  color: #22c55e;
}

.dsh-lean4-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.dsh-lean4-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  display: inline-block;
  flex: 0 0 auto;
}

.dsh-lean4-dot-pulse {
  animation: dshLeanPulse 1.3s ease-in-out infinite;
}

.dsh-lean4-kpis {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.dsh-lean4-kpi {
  background: var(--dsw-alias-bg-module-platform, rgba(127, 127, 127, 0.05));
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.2));
  border-radius: 10px;
  padding: 8px 10px;
  display: grid;
  gap: 2px;
}

.dsh-lean4-kpi-val {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
}

.dsh-lean4-kpi-label {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary, rgba(127, 127, 127, 0.85));
}

.dsh-lean4-subcard {
  background: var(--dsw-alias-bg-module-platform, rgba(127, 127, 127, 0.05));
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.2));
  border-radius: 9px;
  padding: 8px 10px;
  display: grid;
  gap: 5px;
}

.dsh-lean4-history-item {
  background: var(--dsw-alias-bg-module-platform, rgba(127, 127, 127, 0.05));
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.2));
  border-left-width: 3px;
  border-radius: 9px;
  padding: 8px 10px;
  display: grid;
  gap: 6px;
  transition: background-color 140ms ease;
}

.dsh-lean4-history-item:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.1));
}

.dsh-lean4-history-btn {
  appearance: none;
  background: transparent;
  border: 0;
  padding: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  display: grid;
  gap: 4px;
  width: 100%;
}

.dsh-lean4-code {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.45);
  border: 0.5px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.25));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-x: auto;
}

.dsh-lean4-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
}

.dsh-lean4-truncate {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.dsh-lean4-grid2 {
  display: grid;
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}

.dsh-lean4-field {
  display: grid;
  gap: 4px;
  font-size: 12.5px;
}

.dsh-lean4-input {
  width: 100%;
  box-sizing: border-box;
  padding: 7px 10px;
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(127, 127, 127, 0.35));
  border-radius: 8px;
  background: var(--dsw-alias-bg-module-platform, rgba(127, 127, 127, 0.06));
  color: var(--dsw-alias-label-primary, inherit);
  font: inherit;
}

.dsh-lean4-input:focus {
  outline: none;
  border-color: rgba(56, 189, 248, 0.7);
}
`;

    function ensureStyles() {
      if (typeof document === 'undefined' || !document.head) return;
      if (document.getElementById(STYLE_ID)) return;
      const el = document.createElement('style');
      el.id = STYLE_ID;
      el.textContent = CSS_TEXT;
      document.head.appendChild(el);
    }

    const TEST_PROMPTS = [
      {
        id: 'env',
        label: '检测 Lean 环境',
        text: '请调用 lean_env_status 工具检测当前机器的 Lean 4（elan/lean/lake）和工程状态，并返回原始检测结果。',
      },
      {
        id: 'check',
        label: '验证简单定理',
        text: '请用 lean_check 验证以下代码（allowSorry=false）：\ntheorem add_zero_demo (n : Nat) : n + 0 = n := by simp',
      },
      {
        id: 'goal',
        label: '查询 Tactic Goal',
        text: '请用 lean_goal 查询以下代码中第 2 行第 3 列的证明目标：\ntheorem demo (p q : Prop) (hp : p) (hq : q) : p ∧ q := by\n  constructor\n  · exact hp\n  · exact hq',
      },
    ];

    const TONES = {
      running: { fg: '#38bdf8', bg: 'rgba(56,189,248,0.14)', border: 'rgba(56,189,248,0.45)', accent: '#38bdf8' },
      ok: { fg: '#22c55e', bg: 'rgba(34,197,94,0.13)', border: 'rgba(34,197,94,0.42)', accent: '#22c55e' },
      warn: { fg: '#f59e0b', bg: 'rgba(245,158,11,0.13)', border: 'rgba(245,158,11,0.42)', accent: '#f59e0b' },
      error: { fg: '#ef4444', bg: 'rgba(239,68,68,0.13)', border: 'rgba(239,68,68,0.42)', accent: '#ef4444' },
      neutral: { fg: '#94a3b8', bg: 'rgba(148,163,184,0.12)', border: 'rgba(148,163,184,0.35)', accent: '#94a3b8' },
    };

    function pickTone(status, ok, verified) {
      if (status === 'running') return TONES.running;
      if (verified === true || (ok && (status === 'verified' || status === 'ok' || status === 'ready'))) {
        return TONES.ok;
      }
      if (status === 'contains_sorry' || status === 'lean_not_installed') return TONES.warn;
      if (!ok || status === 'failed' || status === 'error' || status === 'timeout') return TONES.error;
      return TONES.neutral;
    }

    function statusLabel(status, ok, verified) {
      if (status === 'running') return '运行中';
      if (verified === true || status === 'verified') return 'verified';
      if (status === 'contains_sorry') return '含 sorry';
      if (status === 'lean_not_installed') return '未安装';
      if (status === 'timeout') return '超时';
      if (status === 'failed' || status === 'error' || !ok) return '未通过';
      return status || 'ok';
    }

    function formatClock(ts) {
      if (!ts) return '';
      try {
        return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false });
      } catch {
        return '';
      }
    }

    function compactPath(p) {
      const s = String(p || '');
      if (s.length <= 40) return s;
      return `...${s.slice(-37)}`;
    }

    function compactLeanVersion(ver) {
      const m = /Lean\s*\(version\s*([^,\s)]+)/i.exec(String(ver || ''));
      return m ? `Lean ${m[1]}` : String(ver || '').slice(0, 36);
    }

    async function callLeanApi(payload) {
      const res = await fetch('/lean4/api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `请求失败 (${res.status})`);
      }
      return data;
    }

    async function copyToClipboard(text, fallbackInput) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        fallbackInput?.focus?.();
        fallbackInput?.select?.();
        return false;
      }
    }

    function StatusPill({ text, tone, pulse }) {
      return h(
        'span',
        {
          className: 'dsh-lean4-pill',
          style: { color: tone.fg, background: tone.bg, border: `0.5px solid ${tone.border}` },
        },
        h('span', {
          className: `dsh-lean4-dot${pulse ? ' dsh-lean4-dot-pulse' : ''}`,
          style: { background: tone.fg },
        }),
        text,
      );
    }

    function Lean4Glyph(props) {
      const size = props?.size || 22;
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          className: props?.className,
          'aria-hidden': true,
        },
        h('rect', {
          x: 1.5,
          y: 1.5,
          width: 21,
          height: 21,
          rx: 5,
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeOpacity: 0.65,
        }),
        h(
          'text',
          {
            x: 4.5,
            y: 16,
            fill: 'currentColor',
            fontSize: 11,
            fontFamily: 'Georgia, serif',
            fontWeight: 700,
          },
          '∀⊢',
        ),
      );
    }

    function Lean4SettingsSection() {
      ensureStyles();
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [statusMsg, setStatusMsg] = useState('');
      const [data, setData] = useState(null);
      const [showGuide, setShowGuide] = useState(false);
      const [selectedPromptId, setSelectedPromptId] = useState('env');
      const [copyFeedback, setCopyFeedback] = useState('');
      const [form, setForm] = useState({
        leanPath: '',
        lakePath: '',
        elanPath: '',
        defaultWorkspace: '',
        lspTimeoutMs: 30000,
        injectPrompt: true,
        allowSorry: false,
      });
      const promptRef = useRef(null);

      const syncFromResponse = useCallback((res) => {
        setData(res);
        if (res.config) {
          setForm({
            leanPath: res.config.leanPath || '',
            lakePath: res.config.lakePath || '',
            elanPath: res.config.elanPath || '',
            defaultWorkspace: res.config.defaultWorkspace || '',
            lspTimeoutMs: res.config.lspTimeoutMs ?? 30000,
            injectPrompt: res.config.injectPrompt !== false,
            allowSorry: Boolean(res.config.allowSorry),
          });
        }
        if (res.env && !res.env.ready) {
          setShowGuide(true);
        }
      }, []);

      const refreshStatus = useCallback(async () => {
        setLoading(true);
        setStatusMsg('');
        try {
          const res = await callLeanApi({ op: 'status' });
          syncFromResponse(res);
        } catch (err) {
          setStatusMsg(`状态获取失败: ${err.message}`);
        } finally {
          setLoading(false);
        }
      }, [syncFromResponse]);

      useEffect(() => {
        refreshStatus();
      }, [refreshStatus]);

      async function handleSave(event) {
        event.preventDefault();
        setBusy(true);
        setStatusMsg('');
        try {
          const res = await callLeanApi({
            op: 'saveConfig',
            config: {
              leanPath: form.leanPath,
              lakePath: form.lakePath,
              elanPath: form.elanPath,
              defaultWorkspace: form.defaultWorkspace,
              lspTimeoutMs: Number(form.lspTimeoutMs) || 30000,
              injectPrompt: Boolean(form.injectPrompt),
              allowSorry: Boolean(form.allowSorry),
            },
          });
          syncFromResponse(res);
          setStatusMsg('配置已保存并立即生效。');
        } catch (err) {
          setStatusMsg(`保存失败: ${err.message}`);
        } finally {
          setBusy(false);
        }
      }

      async function handleRestartLsp() {
        setBusy(true);
        setStatusMsg('');
        try {
          await callLeanApi({ op: 'restartLsp' });
          await refreshStatus();
          setStatusMsg('常驻 Lean LSP 进程池已重置。');
        } catch (err) {
          setStatusMsg(`重启失败: ${err.message}`);
        } finally {
          setBusy(false);
        }
      }

      const selectedPrompt = TEST_PROMPTS.find((p) => p.id === selectedPromptId) || TEST_PROMPTS[0];

      async function copyPrompt() {
        const ok = await copyToClipboard(selectedPrompt.text, promptRef.current);
        setCopyFeedback(ok ? '已复制测试指令，粘贴到 DSH 对话即可验证。' : '已选中指令，请按 Ctrl+C 复制。');
      }

      const env = data?.env;
      const pool = data?.pool;
      const exes = env?.executables;
      const readyTone = loading ? TONES.neutral : env?.ready ? TONES.ok : TONES.warn;

      return h(
        'section',
        { className: 'dsh-lean4-settings', 'aria-label': 'Lean 4 证明引擎' },
        h(
          'div',
          { className: 'dsh-lean4-hero' },
          h(
            'div',
            { className: 'dsh-lean4-between' },
            h(
              'div',
              { className: 'dsh-lean4-row' },
              h('span', { className: 'dsh-lean4-emblem' }, '∀⊢'),
              h(
                'div',
                null,
                h('div', { className: 'dsh-lean4-title' }, 'Lean 4 证明引擎'),
                h(
                  'div',
                  { className: 'dsh-lean4-muted' },
                  loading
                    ? '正在探测本机 Lean 4 工具链...'
                    : env?.ready
                      ? `${compactLeanVersion(exes?.lean?.version)} · 插件 v${data?.pluginVersion || '0.3.0'}`
                      : `未检测到本机 Lean 4 · 插件 v${data?.pluginVersion || '0.3.0'}`,
                ),
              ),
            ),
            h(StatusPill, {
              text: loading ? '探测中' : env?.ready ? '工具链就绪' : '未安装 Lean 4',
              tone: readyTone,
              pulse: loading,
            }),
          ),
          h(
            'div',
            { className: 'dsh-lean4-muted' },
            'AI 推理直接复用 DeepSeek Harness 当前所选模型，无需单独配置 API Key；右侧边栏可打开「Lean 4 运行状态」实时监视面板。',
          ),
          exes &&
            h(
              'div',
              { className: 'dsh-lean4-subcard dsh-lean4-mono' },
              h('div', null, `lean : ${exes.lean.found ? `${exes.lean.path}` : '未找到'}`),
              h('div', null, `lake : ${exes.lake.found ? `${exes.lake.path}` : '未找到'}`),
              h('div', null, `elan : ${exes.elan.found ? `${exes.elan.path}` : '未找到'}`),
              h('div', { className: 'dsh-lean4-muted' }, `活跃 LSP: ${pool?.activeCount ?? 0} · 工程根: ${env.project?.projectRoot || '-'}`),
            ),
          h(
            'div',
            { className: 'dsh-lean4-row' },
            h('button', { type: 'button', className: 'dsh-lean4-btn', disabled: loading || busy, onClick: refreshStatus }, '刷新状态'),
            h('button', { type: 'button', className: 'dsh-lean4-btn', disabled: loading || busy, onClick: handleRestartLsp }, '重启 LSP 池'),
            env &&
              h(
                'button',
                { type: 'button', className: 'dsh-lean4-btn', onClick: () => setShowGuide((v) => !v) },
                showGuide ? '收起安装指引' : '查看 elan 安装指引',
              ),
          ),
          showGuide &&
            env &&
            h(
              'div',
              { className: 'dsh-lean4-subcard' },
              h('div', { className: 'dsh-lean4-muted' }, 'Windows (PowerShell):'),
              h('pre', { className: 'dsh-lean4-code' }, env.installGuide?.windows || ''),
              h('div', { className: 'dsh-lean4-muted' }, 'macOS / Linux:'),
              h('pre', { className: 'dsh-lean4-code' }, env.installGuide?.unix || ''),
            ),
        ),
        h(
          'form',
          { className: 'dsh-lean4-card', onSubmit: handleSave },
          h('strong', { className: 'dsh-lean4-title' }, '引擎与路径配置'),
          h(
            'div',
            { className: 'dsh-lean4-grid2' },
            h(
              'label',
              { className: 'dsh-lean4-field' },
              'lean 可执行路径（留空自动探测）',
              h('input', {
                className: 'dsh-lean4-input',
                value: form.leanPath,
                placeholder: '例如 C:\\Users\\...\\.elan\\bin\\lean.exe',
                onChange: (e) => setForm({ ...form, leanPath: e.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'dsh-lean4-field' },
              'lake 可执行路径（留空自动探测）',
              h('input', {
                className: 'dsh-lean4-input',
                value: form.lakePath,
                placeholder: '例如 C:\\Users\\...\\.elan\\bin\\lake.exe',
                onChange: (e) => setForm({ ...form, lakePath: e.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'dsh-lean4-field' },
              'elan 可执行路径（留空自动探测）',
              h('input', {
                className: 'dsh-lean4-input',
                value: form.elanPath,
                onChange: (e) => setForm({ ...form, elanPath: e.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'dsh-lean4-field' },
              '默认 Lean 工作区目录',
              h('input', {
                className: 'dsh-lean4-input',
                value: form.defaultWorkspace,
                placeholder: '默认跟随当前 DSH 会话工作区',
                onChange: (e) => setForm({ ...form, defaultWorkspace: e.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'dsh-lean4-field' },
              'LSP 单次检查超时 (ms)',
              h('input', {
                type: 'number',
                min: 1000,
                max: 300000,
                className: 'dsh-lean4-input',
                value: form.lspTimeoutMs,
                onChange: (e) => setForm({ ...form, lspTimeoutMs: e.target.value }),
              }),
            ),
          ),
          h(
            'div',
            { className: 'dsh-lean4-row' },
            h(
              'label',
              { className: 'dsh-lean4-row', style: { cursor: 'pointer', gap: 6 } },
              h('input', {
                type: 'checkbox',
                checked: form.injectPrompt,
                onChange: (e) => setForm({ ...form, injectPrompt: e.target.checked }),
              }),
              '注入形式化证明闭环约束（要求先 lean_check 再宣称证完）',
            ),
            h(
              'label',
              { className: 'dsh-lean4-row', style: { cursor: 'pointer', gap: 6 } },
              h('input', {
                type: 'checkbox',
                checked: form.allowSorry,
                onChange: (e) => setForm({ ...form, allowSorry: e.target.checked }),
              }),
              '允许 sorry / admit 通过校验（草稿模式）',
            ),
          ),
          h(
            'div',
            { className: 'dsh-lean4-row' },
            h('button', { type: 'submit', className: 'dsh-lean4-btn dsh-lean4-btn-primary', disabled: busy }, '保存配置'),
            statusMsg && h('span', { role: 'status', className: 'dsh-lean4-muted' }, statusMsg),
          ),
        ),
        h(
          'div',
          { className: 'dsh-lean4-card' },
          h('strong', { className: 'dsh-lean4-title' }, '快速测试指令'),
          h(
            'div',
            { className: 'dsh-lean4-row' },
            TEST_PROMPTS.map((item) =>
              h(
                'button',
                {
                  key: item.id,
                  type: 'button',
                  className: `dsh-lean4-btn${selectedPromptId === item.id ? ' dsh-lean4-btn-primary' : ''}`,
                  onClick: () => {
                    setSelectedPromptId(item.id);
                    setCopyFeedback('');
                  },
                },
                item.label,
              ),
            ),
          ),
          h('textarea', {
            ref: promptRef,
            readOnly: true,
            rows: 3,
            value: selectedPrompt.text,
            className: 'dsh-lean4-input dsh-lean4-mono',
          }),
          h(
            'div',
            { className: 'dsh-lean4-row' },
            h('button', { type: 'button', className: 'dsh-lean4-btn', onClick: copyPrompt }, '复制测试指令'),
            copyFeedback && h('span', { role: 'status', className: 'dsh-lean4-muted' }, copyFeedback),
          ),
        ),
      );
    }

    function Lean4MonitorPanel() {
      ensureStyles();
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [autoRefresh, setAutoRefresh] = useState(true);
      const [snapshot, setSnapshot] = useState(null);
      const [errorMsg, setErrorMsg] = useState('');
      const [expandedId, setExpandedId] = useState(null);
      const [filterMode, setFilterMode] = useState('all');
      const [copiedKey, setCopiedKey] = useState('');

      const loadSnapshot = useCallback(async (opName = 'monitor') => {
        try {
          const res = await callLeanApi({ op: opName });
          setSnapshot((prev) => ({
            ...(prev || {}),
            ...res,
            env: res.env || prev?.env || null,
          }));
          setErrorMsg('');
        } catch (err) {
          setErrorMsg(err?.message || String(err));
        } finally {
          setLoading(false);
        }
      }, []);

      useEffect(() => {
        loadSnapshot('status');
      }, [loadSnapshot]);

      useEffect(() => {
        if (!autoRefresh) return undefined;
        const timer = setInterval(() => {
          loadSnapshot('monitor');
        }, 2000);
        return () => clearInterval(timer);
      }, [autoRefresh, loadSnapshot]);

      async function handleRestartLsp() {
        setBusy(true);
        try {
          await callLeanApi({ op: 'restartLsp' });
          await loadSnapshot('monitor');
        } catch (err) {
          setErrorMsg(err?.message || String(err));
        } finally {
          setBusy(false);
        }
      }

      async function handleClearHistory() {
        setBusy(true);
        try {
          const res = await callLeanApi({ op: 'clearHistory' });
          setSnapshot((prev) => ({ ...(prev || {}), ...res }));
          setExpandedId(null);
        } catch (err) {
          setErrorMsg(err?.message || String(err));
        } finally {
          setBusy(false);
        }
      }

      async function handleCopyText(key, text) {
        const ok = await copyToClipboard(text);
        if (ok) {
          setCopiedKey(key);
          setTimeout(() => setCopiedKey((cur) => (cur === key ? '' : cur)), 1800);
        }
      }

      const env = snapshot?.env;
      const pool = snapshot?.pool;
      const monitor = snapshot?.monitor;
      const activeRuns = monitor?.activeRuns || [];
      const history = monitor?.history || [];
      const latestCheck = monitor?.latestCheck;
      const latestGoal = monitor?.latestGoal;
      const servers = pool?.servers || [];
      const stats = monitor?.stats || { totalRuns: 0, verifiedRuns: 0, failedRuns: 0 };
      const isRunning = activeRuns.length > 0;

      const filteredHistory = history.filter((item) => {
        if (filterMode === 'check') return item.tool === 'lean_check';
        if (filterMode === 'issue') return !item.ok || item.verified === false || item.status === 'contains_sorry';
        return true;
      });

      const headerTone = isRunning
        ? TONES.running
        : loading
          ? TONES.neutral
          : env?.ready
            ? TONES.ok
            : TONES.warn;
      const headerPillText = isRunning
        ? `执行中 (${activeRuns.length})`
        : loading
          ? '探测中'
          : env?.ready
            ? '就绪'
            : '未安装';

      return h(
        'div',
        { className: 'dsh-lean4-root', 'aria-label': 'Lean 4 运行状态' },
        h(
          'div',
          { className: 'dsh-lean4-hero' },
          h(
            'div',
            { className: 'dsh-lean4-between' },
            h(
              'div',
              { className: 'dsh-lean4-row' },
              h('span', { className: 'dsh-lean4-emblem' }, '∀⊢'),
              h(
                'div',
                { style: { minWidth: 0 } },
                h('div', { className: 'dsh-lean4-title' }, 'Lean 4 运行监视'),
                h(
                  'div',
                  { className: 'dsh-lean4-muted dsh-lean4-truncate' },
                  env?.ready
                    ? compactLeanVersion(env.executables?.lean?.version)
                    : loading
                      ? '正在检测工具链...'
                      : '未检测到 elan / lean',
                ),
              ),
            ),
            h(StatusPill, { text: headerPillText, tone: headerTone, pulse: isRunning || loading }),
          ),
          h(
            'div',
            { className: 'dsh-lean4-kpis' },
            h(
              'div',
              { className: 'dsh-lean4-kpi' },
              h('span', { className: 'dsh-lean4-kpi-val', style: { color: (pool?.activeCount ?? 0) > 0 ? '#38bdf8' : 'inherit' } }, String(pool?.activeCount ?? 0)),
              h('span', { className: 'dsh-lean4-kpi-label' }, '常驻 LSP'),
            ),
            h(
              'div',
              { className: 'dsh-lean4-kpi' },
              h('span', { className: 'dsh-lean4-kpi-val', style: { color: stats.verifiedRuns > 0 ? '#22c55e' : 'inherit' } }, String(stats.verifiedRuns)),
              h('span', { className: 'dsh-lean4-kpi-label' }, '验证通过'),
            ),
            h(
              'div',
              { className: 'dsh-lean4-kpi' },
              h('span', { className: 'dsh-lean4-kpi-val', style: { color: stats.failedRuns > 0 ? '#f59e0b' : 'inherit' } }, String(stats.failedRuns)),
              h('span', { className: 'dsh-lean4-kpi-label' }, `未通过 / 共 ${stats.totalRuns}`),
            ),
          ),
          h(
            'div',
            { className: 'dsh-lean4-row' },
            h(
              'button',
              { type: 'button', className: 'dsh-lean4-btn', disabled: busy, onClick: () => loadSnapshot('status') },
              '刷新',
            ),
            h(
              'button',
              {
                type: 'button',
                className: `dsh-lean4-btn${autoRefresh ? ' dsh-lean4-btn-active' : ''}`,
                onClick: () => setAutoRefresh((v) => !v),
              },
              autoRefresh ? '自动刷新: 开' : '自动刷新: 关',
            ),
            h(
              'button',
              { type: 'button', className: 'dsh-lean4-btn', disabled: busy, onClick: handleRestartLsp },
              '重启 LSP',
            ),
            h(
              'button',
              { type: 'button', className: 'dsh-lean4-btn', disabled: busy || history.length === 0, onClick: handleClearHistory },
              '清空',
            ),
          ),
          errorMsg && h('div', { style: { color: '#ef4444', fontSize: 12 } }, `同步失败: ${errorMsg}`),
        ),
        isRunning &&
          h(
            'div',
            { className: 'dsh-lean4-card', style: { borderColor: 'rgba(56,189,248,0.45)' } },
            h('strong', { className: 'dsh-lean4-title' }, '正在执行任务'),
            activeRuns.map((run) =>
              h(
                'div',
                { key: run.id, className: 'dsh-lean4-subcard' },
                h(
                  'div',
                  { className: 'dsh-lean4-between' },
                  h('span', { className: 'dsh-lean4-mono', style: { fontWeight: 600 } }, `${run.tool}${run.target ? ` · ${run.target}` : ''}`),
                  h(StatusPill, { text: formatClock(run.startedAt), tone: TONES.running, pulse: true }),
                ),
              ),
            ),
          ),
        env &&
          !env.ready &&
          h(
            'div',
            { className: 'dsh-lean4-card' },
            h(
              'div',
              { className: 'dsh-lean4-between' },
              h('strong', { className: 'dsh-lean4-title' }, '安装本机 Lean 4'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dsh-lean4-btn',
                  onClick: () => handleCopyText('install', env.installGuide?.windows || ''),
                },
                copiedKey === 'install' ? '已复制' : '复制命令',
              ),
            ),
            h('pre', { className: 'dsh-lean4-code' }, env.installGuide?.windows || ''),
            h('div', { className: 'dsh-lean4-muted' }, env.installGuide?.note || ''),
          ),
        h(
          'div',
          { className: 'dsh-lean4-card' },
          h(
            'div',
            { className: 'dsh-lean4-between' },
            h('strong', { className: 'dsh-lean4-title' }, `常驻 LSP 进程 (${servers.length})`),
            h('span', { className: 'dsh-lean4-muted' }, servers.length > 0 ? '热复用中' : '按需启动'),
          ),
          servers.length === 0
            ? h('div', { className: 'dsh-lean4-muted' }, '首次调用 lean_check / lean_goal 时自动拉起并复用。')
            : servers.map((srv) => {
                const srvTone = srv.alive ? TONES.ok : TONES.error;
                return h(
                  'div',
                  { key: `${srv.workspace}-${srv.pid}`, className: 'dsh-lean4-subcard' },
                  h(
                    'div',
                    { className: 'dsh-lean4-between' },
                    h('span', { className: 'dsh-lean4-mono', style: { fontWeight: 600 } }, `${srv.mode} · PID ${srv.pid ?? '-'}`),
                    h(StatusPill, { text: srv.alive ? '活跃' : '已退出', tone: srvTone, pulse: false }),
                  ),
                  h(
                    'div',
                    { className: 'dsh-lean4-between' },
                    h('span', { className: 'dsh-lean4-muted dsh-lean4-truncate', title: srv.workspace }, compactPath(srv.workspace)),
                    h('span', { className: 'dsh-lean4-muted' }, `文档 ${srv.openDocuments}`),
                  ),
                );
              }),
        ),
        (latestCheck || latestGoal) &&
          h(
            'div',
            { className: 'dsh-lean4-card' },
            h('strong', { className: 'dsh-lean4-title' }, '最新证明快照'),
            latestCheck &&
              h(
                'div',
                {
                  className: 'dsh-lean4-history-item',
                  style: { borderLeftColor: pickTone(latestCheck.status, latestCheck.ok, latestCheck.verified).accent },
                },
                h(
                  'div',
                  { className: 'dsh-lean4-between' },
                  h('span', { className: 'dsh-lean4-mono', style: { fontWeight: 600 } }, latestCheck.target || 'inline code'),
                  h(StatusPill, {
                    text: statusLabel(latestCheck.status, latestCheck.ok, latestCheck.verified),
                    tone: pickTone(latestCheck.status, latestCheck.ok, latestCheck.verified),
                    pulse: false,
                  }),
                ),
                h(
                  'div',
                  { className: 'dsh-lean4-muted' },
                  `errors ${latestCheck.errorCount} · warnings ${latestCheck.warningCount} · sorry ${latestCheck.sorryCount} · ${latestCheck.durationMs}ms · ${formatClock(latestCheck.finishedAt)}`,
                ),
                Array.isArray(latestCheck.diagnostics) &&
                  latestCheck.diagnostics.length > 0 &&
                  h(
                    'div',
                    { style: { display: 'grid', gap: 4 } },
                    latestCheck.diagnostics.slice(0, 4).map((diag, idx) =>
                      h(
                        'div',
                        {
                          key: idx,
                          className: 'dsh-lean4-mono',
                          style: {
                            fontSize: 11.5,
                            color: diag.severity === 'error' ? '#ef4444' : '#f59e0b',
                          },
                        },
                        `L${diag.line}:C${diag.column} [${diag.severity}] ${diag.message}`,
                      ),
                    ),
                  ),
              ),
            latestGoal &&
              latestGoal.rendered &&
              h(
                'div',
                { className: 'dsh-lean4-subcard' },
                h(
                  'div',
                  { className: 'dsh-lean4-between' },
                  h('span', { className: 'dsh-lean4-muted' }, `Proof Goal (${latestGoal.goalMode || 'tactic'})`),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-lean4-btn',
                      style: { padding: '2px 8px', fontSize: 11 },
                      onClick: () => handleCopyText('goal', latestGoal.rendered),
                    },
                    copiedKey === 'goal' ? '已复制' : '复制',
                  ),
                ),
                h('pre', { className: 'dsh-lean4-code' }, latestGoal.rendered),
              ),
          ),
        h(
          'div',
          { className: 'dsh-lean4-card' },
          h(
            'div',
            { className: 'dsh-lean4-between' },
            h('strong', { className: 'dsh-lean4-title' }, `调用时间线 (${filteredHistory.length})`),
            h(
              'div',
              { className: 'dsh-lean4-row', style: { gap: 4 } },
              [
                { id: 'all', label: '全部' },
                { id: 'check', label: '校验' },
                { id: 'issue', label: '异常' },
              ].map((tab) =>
                h(
                  'button',
                  {
                    key: tab.id,
                    type: 'button',
                    className: `dsh-lean4-btn${filterMode === tab.id ? ' dsh-lean4-btn-primary' : ''}`,
                    style: { padding: '2px 8px', fontSize: 11 },
                    onClick: () => setFilterMode(tab.id),
                  },
                  tab.label,
                ),
              ),
            ),
          ),
          filteredHistory.length === 0
            ? h('div', { className: 'dsh-lean4-muted' }, history.length === 0 ? '暂无调用记录；在对话中让 AI 使用 Lean 4 工具后会在此实时显示。' : '当前筛选下没有记录。')
            : filteredHistory.map((item) => {
                const isExpanded = expandedId === item.id;
                const itemTone = pickTone(item.status, item.ok, item.verified);
                return h(
                  'div',
                  {
                    key: item.id,
                    className: 'dsh-lean4-history-item',
                    style: { borderLeftColor: itemTone.accent },
                  },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-lean4-history-btn',
                      onClick: () => setExpandedId(isExpanded ? null : item.id),
                    },
                    h(
                      'div',
                      { className: 'dsh-lean4-between' },
                      h('span', { className: 'dsh-lean4-mono dsh-lean4-truncate', style: { fontWeight: 600 } }, `${item.tool}${item.target ? ` · ${item.target}` : ''}`),
                      h(
                        'div',
                        { className: 'dsh-lean4-row', style: { gap: 6, flexShrink: 0 } },
                        h(StatusPill, { text: statusLabel(item.status, item.ok, item.verified), tone: itemTone, pulse: false }),
                        h('span', { className: 'dsh-lean4-muted' }, `${item.durationMs}ms`),
                      ),
                    ),
                    h(
                      'div',
                      { className: 'dsh-lean4-between' },
                      h('span', { className: 'dsh-lean4-muted dsh-lean4-truncate' }, item.summary),
                      h('span', { className: 'dsh-lean4-muted', style: { flexShrink: 0 } }, formatClock(item.finishedAt)),
                    ),
                  ),
                  isExpanded &&
                    item.textPreview &&
                    h(
                      'div',
                      { style: { display: 'grid', gap: 6 } },
                      h('pre', { className: 'dsh-lean4-code' }, item.textPreview),
                      h(
                        'div',
                        { className: 'dsh-lean4-row' },
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'dsh-lean4-btn',
                            style: { padding: '2px 8px', fontSize: 11 },
                            onClick: () => handleCopyText(`run-${item.id}`, item.textPreview),
                          },
                          copiedKey === `run-${item.id}` ? '已复制输出' : '复制完整输出',
                        ),
                      ),
                    ),
                );
              }),
        ),
        h(
          'div',
          { className: 'dsh-lean4-muted', style: { textAlign: 'center', paddingBottom: 4 } },
          'AI 推理直接复用当前 DSH 会话所选模型 · 无需额外配置',
        ),
      );
    }

    function apply(ctx) {
      // DSH 0.4 replaces plugin modules live (HMR). Own the injected <style>
      // through the plugin context so unloading or rebuilding removes it.
      const installStyles = () => {
        ensureStyles();
        return () => {
          if (typeof document === 'undefined') return;
          const existing = document.getElementById(STYLE_ID);
          if (existing) existing.remove();
        };
      };
      if (typeof ctx.effect === 'function') {
        ctx.effect(installStyles, 'dsh-lean4: styles');
      } else {
        installStyles();
      }

      const registerSettings = () =>
        ctx.slots.inject('settings.section', function* registerLeanSection() {
          yield ctx.slots.register(
            {
              name: 'settings.section',
              id: 'dsh-lean4',
              order: 45,
              label: () => 'Lean 4 证明引擎',
              inject: () => ({}),
            },
            Lean4SettingsSection,
          );
        });

      if (typeof ctx.effect === 'function') {
        ctx.effect(registerSettings);
      } else {
        registerSettings();
      }

      if (typeof ctx.inject === 'function') {
        ctx.inject(['sidebarRightTabs'], (subCtx) => {
          const registerSidebar = () => {
            const disposeType = subCtx.sidebarRightTabs.register({
              id: 'dsh-lean4',
              kind: 'lean4',
              priority: 'extension',
              title: () => 'Lean 4 运行状态',
              guide: [
                {
                  id: 'lean4-monitor',
                  order: 55,
                  title: () => 'Lean 4 运行状态',
                  description: () => '查看 Lean 4 LSP 进程、实时校验状态、诊断与 Proof Goal',
                  icon: Lean4Glyph,
                },
              ],
            });
            const disposeBody = subCtx.slots.inject('sidebar.right.pane.tab', () =>
              subCtx.slots.register(
                {
                  name: 'sidebar.right.pane.tab',
                  // DSH 0.4 dispatches tab bodies by the tab definition's `id`.
                  key: 'dsh-lean4',
                },
                Lean4MonitorPanel,
              ),
            );
            return () => {
              try { disposeBody?.(); } catch {}
              try { disposeType?.(); } catch {}
            };
          };

          if (typeof subCtx?.effect === 'function') {
            subCtx.effect(registerSidebar);
          } else {
            registerSidebar();
          }
        });
      }
    }

    return { name: 'dsh-lean4', inject: ['slots'], apply };
  },
});
