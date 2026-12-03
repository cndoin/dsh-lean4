const MAX_DIAGNOSTICS_PER_RUN = 20;
const MAX_TEXT_PREVIEW_CHARS = 4000;

function firstLine(text) {
  const line = String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find(Boolean);
  return line ? line.slice(0, 180) : '';
}

function truncateText(text, maxChars = MAX_TEXT_PREVIEW_CHARS) {
  const str = String(text || '');
  if (str.length <= maxChars) return str;
  return `${str.slice(0, maxChars)}\n... (truncated ${str.length - maxChars} chars)`;
}

/**
 * In-memory ring-buffered execution tracker for Lean 4 tool runs.
 * Feeds the right-sidebar live monitor without touching disk or slowing down LSP calls.
 */
export class LeanRunTracker {
  /**
   * @param {number} [maxHistory]
   */
  constructor(maxHistory = 40) {
    this.maxHistory = Math.max(5, Math.min(200, Math.round(Number(maxHistory) || 40)));
    this.nextId = 1;
    this.activeRuns = new Map();
    this.history = [];
    this.latestCheck = null;
    this.latestGoal = null;
    this.stats = {
      totalRuns: 0,
      verifiedRuns: 0,
      failedRuns: 0,
    };
  }

  /**
   * Mark a Lean tool invocation as active.
   * @param {{ tool: string, workspace?: string, target?: string }} info
   * @returns {number}
   */
  beginRun({ tool, workspace = '', target = '' }) {
    const id = this.nextId++;
    this.activeRuns.set(id, {
      id,
      tool: String(tool || 'unknown'),
      workspace: String(workspace || ''),
      target: String(target || ''),
      startedAt: Date.now(),
    });
    return id;
  }

  /**
   * Record completion of a Lean tool invocation and update latest snapshots.
   * @param {number} id
   * @param {Record<string, any> | null} [result]
   * @param {unknown} [error]
   */
  finishRun(id, result = null, error = null) {
    const active = this.activeRuns.get(id);
    this.activeRuns.delete(id);

    const finishedAt = Date.now();
    const startedAt = active?.startedAt || finishedAt;
    const durationMs = Math.max(0, finishedAt - startedAt);
    const tool = active?.tool || 'unknown';

    const ok = error ? false : Boolean(result?.ok);
    const status = error ? 'error' : String(result?.status || (ok ? 'ok' : 'failed'));
    const verified = typeof result?.verified === 'boolean' ? result.verified : null;
    const diagnostics = Array.isArray(result?.diagnostics)
      ? result.diagnostics.slice(0, MAX_DIAGNOSTICS_PER_RUN)
      : [];
    const textPreview = error
      ? truncateText(error?.message || String(error))
      : truncateText(result?.text || '');
    const summary = firstLine(textPreview) || `${tool}: ${status}`;

    const entry = {
      id,
      tool,
      workspace: active?.workspace || '',
      target: active?.target || String(result?.filePath || ''),
      status,
      ok,
      verified,
      startedAt,
      finishedAt,
      durationMs,
      errorCount: typeof result?.errorCount === 'number' ? result.errorCount : 0,
      warningCount: typeof result?.warningCount === 'number' ? result.warningCount : 0,
      sorryCount: typeof result?.sorryCount === 'number' ? result.sorryCount : 0,
      diagnostics,
      goalMode: typeof result?.goalMode === 'string' ? result.goalMode : '',
      rendered: typeof result?.rendered === 'string' ? truncateText(result.rendered, 2000) : '',
      summary,
      textPreview,
    };

    this.history.unshift(entry);
    if (this.history.length > this.maxHistory) {
      this.history.length = this.maxHistory;
    }

    this.stats.totalRuns += 1;
    if (tool === 'lean_check') {
      if (verified === true) this.stats.verifiedRuns += 1;
      else this.stats.failedRuns += 1;
      this.latestCheck = entry;
    } else if (tool === 'lean_goal' && ok) {
      this.latestGoal = entry;
    } else if (!ok) {
      this.stats.failedRuns += 1;
    }

    return entry;
  }

  /**
   * Return a JSON-safe snapshot of active runs, history, and latest check/goal summaries.
   */
  getSnapshot() {
    return {
      activeRuns: Array.from(this.activeRuns.values()),
      history: [...this.history],
      latestCheck: this.latestCheck,
      latestGoal: this.latestGoal,
      stats: { ...this.stats },
    };
  }

  /**
   * Clear completed history and reset counters (active runs stay tracked).
   */
  clear() {
    this.history = [];
    this.latestCheck = null;
    this.latestGoal = null;
    this.stats = {
      totalRuns: 0,
      verifiedRuns: 0,
      failedRuns: 0,
    };
  }
}
