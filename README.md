# dsh-lean4

将 **Lean 4** 形式化证明助手接入 **DeepSeek Harness (`dsh`)** 的原生 Cordis 插件。通过按工作区复用的常驻 Lean 4 LSP 进程池（`lake serve` / `lean --server`），让 DeepSeek Harness 当前对话所选的任意 AI 模型拥有确定性的形式化内核校验、Proof Goal（InfoView）查询、类型悬停、受控 Lake 构建以及右侧边栏实时运行监视能力。

> **无需额外配置 AI**：插件不独立接入模型或 API Key，直接由你在 DeepSeek Harness 中当前选中的模型调用 Lean 4 工具完成推理与自检。

---

## 核心特性

- **零外部运行时依赖**：纯 Node.js ESM 标准库实现，不依赖第三方 npm 包，挂载/热更新极快。
- **常驻 Lean 4 LSP 引擎**（`lib/lsp-client.js`、`lib/lsp-pool.js`）
  - 自动按工作区向上探测 `lakefile.toml` / `lakefile.lean` / `lean-toolchain`，Lake 工程自动使用 `lake serve`，独立片段使用 `lean --server`。
  - 严格基于 UTF-8 字节数计算 LSP `Content-Length`（完整支持 `∀ ∃ → ⊢ ℕ` 与中文注释）。
  - 按工作区串行队列同步文档、空闲自动回收、异常退出自动重启。
- **DeepSeek Harness 0.4 适配**
  - 通过 `ctx.workingDirectory.ensure(agent, signal)` 跟随会话当前工作目录（含会话中途切换目录与工作树），不再只读取原始 `header.cwd`；`workspace` 参数为相对路径时相对于该目录解析。
  - 工具执行透传 `exec.signal` 到 LSP 请求、诊断等待、Goal/Hover 查询与 Lake 子进程，取消调用会按 DSH 的取消语义结束。
  - 宿主资源（工具、提示词、HTTP 路由、常驻 LSP 进程池）和客户端注入样式均由 `ctx.effect` 管理，插件热替换或禁用时自动清理并终止 LSP 进程。
  - 修复 `lean_lake print_paths` 在 Windows 上因缺少 `printenv` 而失败的问题，改用跨平台的 `lake env`。
- **5 个原生 Agent 工具**（`lib/tools.js`）
  | 工具名 | 作用 |
  | :--- | :--- |
  | `lean_env_status` | 探测本机 `elan` / `lean` / `lake`、工作区 Lake/Mathlib 缓存状态与活跃 LSP 进程数 |
  | `lean_check` | 校验 `.lean` 文件或内联代码，返回 1-based 行列号诊断与 `verified` 判定（默认拒绝 `sorry` / `admit`） |
  | `lean_goal` | 查询指定 1-based 行列位置的 Tactic Goal / Term Goal |
  | `lean_hover` | 查询指定位置符号的类型签名、隐式参数或文档 |
  | `lean_lake` | 受控执行白名单 Lake 命令：`build`、`cache_get`、`env_lean`、`print_paths` |
- **防幻觉证明闭环协议**（`lib/prompt.js`）
  - 可开关的 `systemPrompt` 协议，要求模型在看到 `lean_check` 返回 `verified: true` 前不得宣称证明完成。
- **原生界面集成**（`client.js`）
  - **右侧边栏「Lean 4 运行状态」**：实时显示当前任务执行状态、常驻 LSP 进程（模式 / PID / 文档数）、最新校验与 Proof Goal 快照、可筛选的调用时间线与完整诊断展开。
  - **设置页「Lean 4 证明引擎」**：探测本机工具链、配置自定义可执行路径与超时参数（支持热生效）、一键重启 LSP 池及复制快速测试指令。

---

## 安装方式

### 前置条件：安装本机 Lean 4（若尚未安装）

Windows PowerShell：

```powershell
irm https://raw.githubusercontent.com/leanprover/elan/master/elan-init.ps1 | iex
```

macOS / Linux：

```bash
curl https://elan.lean-lang.org/elan-init.sh -sSf | sh
```

安装完成后重启 DeepSeek Harness（或在设置页填入 `lean` / `lake` 绝对路径）。

### 方式一：通过 DSH CLI 或插件管理器安装（推荐）

要求 DSH `^0.4.0-rc.2`（由 `engines.dsh` 声明）。在更低版本上安装会被拒绝，并报 `incompatible-version`。

CLI（`--profile` 必须写在 pnpm 参数之前）：

```bash
dsh plugin --profile web add github:cndoin/dsh-lean4
```

正式发行版及更新记录：[GitHub Releases](https://github.com/cndoin/dsh-lean4/releases/latest) · [CHANGELOG](./CHANGELOG.md)。如需固定安装 v0.3.0，可使用 `dsh plugin --profile web add github:cndoin/dsh-lean4#v0.3.0`。

> **版本兼容**：v0.3.0 起要求 DeepSeek Harness `^0.4.0-rc.2`。仍在使用 DSH 0.3.x 的用户请停留或固定到 v0.2.0；在 DSH 0.4 上 v0.2.0 会因 `incompatible-version` 被拒绝加载。

或在 DeepSeek Harness 桌面端「插件 → 安装」中输入仓库地址：

```text
https://github.com/cndoin/dsh-lean4
```

> **升级提示**：若此前用「方式二」挂载过，请先执行 `npm run uninstall:desktop` 再走本方式。桌面端安装脚本会在 profile 的 `node_modules` 里留下一个名为 `dsh-lean4` 的目录联接（junction）；残留联接会让 pnpm 安装时重命名失败并报 `EPERM`。

### 方式二：克隆源码挂载到本地 DSH Desktop Profile

```bash
git clone https://github.com/cndoin/dsh-lean4.git
cd dsh-lean4
npm run install:desktop
```

如需卸载（恢复 `desktop` profile 配置与目录联接）：

```bash
npm run uninstall:desktop
```

安装或卸载后，**重启 DeepSeek Harness 桌面端**即可生效。

---

## 快速验证

1. 打开 DeepSeek Harness 桌面端右上角**右侧边栏**，在引导页点击 **「Lean 4 运行状态」**；
2. 在对话中发送下面这段测试指令：

```text
请先调用 lean_env_status 检测本机 Lean 4 环境，再用 lean_check 验证以下代码（必须实际调用工具并如实汇报）：

theorem add_zero_demo (n : Nat) : n + 0 = n := by
  simp
```

右侧边栏会实时同步本次工具调用记录、耗时、常驻 LSP 进程（PID）与 `verified` 状态。

> **执行主机说明**：Lean 工具只在本机运行（依赖本机 `elan` / `lean` / `lake`）。当会话选择远程执行主机（execution host）时，DeepSeek Harness 会在调用前以 `HOST_UNSUPPORTED` 拒绝这些工具；请切回本机主机使用。

---

## 常见问题与排障

- **`lean_env_status` 返回 `lean_not_installed` 或 `ready: false`**：先确认终端中 `lean --version`、`lake --version` 可正常返回。若 elan 默认工具链尚未下载（例如 `stable` 指向新版本）或首次下载很慢，可在插件设置页填写 `leanPath` / `lakePath` 指向本机已安装工具链的 `lean.exe` / `lake.exe`，或执行 `elan toolchain install stable` 后重试。
- **安装或更新插件时报 `EPERM`**：通常是旧的本地目录联接（junction）仍占用 `node_modules/dsh-lean4`。先执行 `npm run uninstall:desktop` 清理旧挂载，再通过 DSH 插件管理器或「插件 → 安装」重新安装；不要手工覆盖 profile 中的 `node_modules`。
- **验证适配**：已在 DeepSeek Harness `0.4.0-rc.2` 与 Lean `4.36.0` 上实测 5 个工具、设置页与右侧栏槽位、Lake 工程 `lake serve` 及插件禁用后的 LSP 进程回收。

---

## 开发与测试

```bash
npm test
```

当前自动化测试共 19 项，覆盖 DSH 0.4 清单与工作目录、取消语义、LSP 池、客户端槽位以及安装脚本。

## 开源协议

[MIT](./LICENSE)

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
