# Changelog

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
