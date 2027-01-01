/**
 * Cancellation helpers shared by the Lean 4 tools.
 *
 * DeepSeek Harness 0.4 hands every tool execution a caller-owned `exec.signal`
 * and expects the tool body to observe or forward it. Throwing the signal's
 * Error reason, or an Error named `AbortError`, lets the Harness classify the
 * call as ABORTED instead of an ordinary tool failure.
 */

/**
 * Build (or reuse) the error that represents a cancelled call.
 * @param {AbortSignal | undefined} signal
 * @returns {Error}
 */
export function abortError(signal) {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  const message = typeof reason === 'string' && reason.trim() ? reason : 'Lean 操作已取消';
  const err = new Error(message);
  err.name = 'AbortError';
  err.code = 'ABORT_ERR';
  return err;
}

/**
 * Throw the cancellation error when the caller already aborted.
 * @param {AbortSignal | undefined} signal
 */
export function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal);
}
