# Changelog

## [0.3.0] - 2027-01-01

### Compatibility changes
- Targets DeepSeek Harness `^0.4.0-rc.2` (previously `^0.3.0-rc.1`); both `engines.dsh` and `dsh.compatibility.dshReleases` now declare `0.4.0-rc.2`.
- Lean tools remain local-host only. On a Session that targets a remote DSH execution host, the Host refuses these tools before execution with `HOST_UNSUPPORTED`.

### Fixes and adaptation
- Resolve the workspace through DSH 0.4's `ctx.workingDirectory.ensure(agent, signal)` so `lean_*` tools follow a Session's effective current directory instead of only the original `header.cwd`. A relative `workspace` argument resolves against that directory; legacy context fields remain as fallbacks.
- Forward `exec.signal` into Lean LSP waits, JSON-RPC requests, goal/hover queries and Lake subprocesses. A cancelled tool call now settles as aborted instead of hanging or reporting an ordinary tool failure.
- Own the injected client stylesheet through `ctx.effect`, so DSH 0.4 live plugin replacement and removal clean it up.
- Register host resource teardown through `ctx.effect` so live replacement or disabling the plugin disposes tools, prompt/HTTP registrations and the resident Lean LSP pool; the old `dispose` event listener never fired under Cordis 0.4.
- Report the package version in the Lean LSP `initialize` handshake.
- Make `lean_lake` `print_paths` use bare `lake env`, which prints the Lean environment on Windows too (`lake env printenv` has no Windows executable).

### Testing
- Added tests for the DSH 0.4 manifest declaration, `workingDirectory` precedence, relative workspace resolution, cancellation of LSP waits and Lake commands, and client stylesheet disposal.
- Source change: [v0.2.0...v0.3.0](https://github.com/cndoin/dsh-lean4/compare/v0.2.0...v0.3.0).

### Installation
```bash
dsh plugin --profile web add github:cndoin/dsh-lean4#v0.3.0
```
Use the DSH profile you actually run. v0.3.0 requires DeepSeek Harness `^0.4.0-rc.2`; stay on v0.2.0 while running DSH 0.3.x.

## [0.2.0] - 2026-12-14

### Compatibility changes
- Requires Node.js 22 or newer (previously Node.js 20 or newer).
- Targets DeepSeek Harness `^0.3.0-rc.1`; older DSH 0.2.2 release candidates are no longer declared compatible.

### Fixes
- Fix installation rejection on DSH 0.3.0-rc.1 caused by the outdated `engines.dsh` constraint.
- Handle dangling Windows junctions in both desktop installation and uninstallation, avoiding pnpm EPERM rename failures.
- Correct the order of CLI profile arguments and document cleanup of previous desktop mounts.
- Fix the executable permission of the POSIX Lake test stub.

### Testing and distribution
- CI tests on Node.js 22 and 24 and checks JavaScript syntax.
- GitHub releases include a versioned npm tarball and SHA-256 checksum when built by the release workflow.
- Source change: [v0.1.0...v0.2.0](https://github.com/cndoin/dsh-lean4/compare/v0.1.0...v0.2.0).

### Installation
```bash
dsh plugin --profile web add github:cndoin/dsh-lean4#v0.2.0
```
Use the DSH profile you actually run. If you previously mounted the plugin using `npm run install:desktop`, run `npm run uninstall:desktop` from that checkout before switching to the package-based installation.

## [0.1.0] - 2026-12-03

- Initial Lean 4 integration for DeepSeek Harness, including five agent tools, a persistent LSP pool, settings and a live sidebar monitor.
