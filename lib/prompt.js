export const LEAN_PROTOCOL_SECTION = 'dsh-lean4-protocol';
export const LEAN_PROTOCOL_ORDER = 4200;

export const LEAN_PROTOCOL_PROMPT = `
[Lean 4 Formal Verification Protocol]
When handling Lean 4 proofs, formalization, or theorem checking tasks:
1. Never claim a Lean 4 proof is complete or verified based on intuition alone. Always run \`lean_check\` after writing or editing Lean code until \`verified: true\` (0 errors, and no unrequested \`sorry\` / \`admit\`).
2. Use \`lean_goal\` (1-based line and column) to inspect active tactic/term proof goals and \`lean_hover\` to verify exact types, signatures, and implicit arguments when debugging failures.
3. For Lake / Mathlib projects, check project state with \`lean_env_status\` first; use \`lean_lake\` (e.g. \`cache_get\` or \`build\`) only when dependencies or \`.olean\` artifacts are missing.
4. If \`lean_env_status\` or any Lean tool reports \`lean_not_installed\`, report honestly that Lean 4 (\`elan\`/\`lean\`) is missing on this machine and share the installation instructions instead of guessing proof validity.
`.trim();

/**
 * Register the Lean 4 formal verification prompt section on Cordis `systemPrompt`.
 * @param {any} ctx
 * @param {() => { enabled?: boolean, injectPrompt?: boolean }} getConfig
 */
export function registerLeanPrompt(ctx, getConfig) {
  const sp = ctx?.systemPrompt;
  if (!sp || typeof sp.section !== 'function') return () => {};

  try {
    const disposer = sp.section({
      name: LEAN_PROTOCOL_SECTION,
      order: LEAN_PROTOCOL_ORDER,
      interpolate: false,
      text: () => {
        const cfg = getConfig();
        return cfg.enabled !== false && cfg.injectPrompt !== false ? LEAN_PROTOCOL_PROMPT : '';
      },
    });
    return typeof disposer === 'function' ? disposer : () => {};
  } catch {
    return () => {};
  }
}
