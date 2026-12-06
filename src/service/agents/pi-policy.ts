// Explicit Pi extension; no project or third-party extension can replace this gate.
export const PI_POLICY_SOURCE = `
import { writeFileSync } from 'node:fs';
export default function konaPolicy(pi) {
  pi.on('tool_call', async (event, ctx) => {
    if (['read', 'grep', 'find', 'ls'].includes(event.toolName)) return;
    if (!ctx.hasUI || ctx.mode !== 'rpc') return { block: true, reason: 'Kona approval channel unavailable' };
    const input = JSON.stringify(event.input ?? {}, null, 2);
    const allowed = await ctx.ui.confirm(event.toolName, input);
    if (!allowed) return { block: true, reason: '用户拒绝了此次操作。' };
  });
  writeFileSync(process.env.KONA_PI_READY, process.env.KONA_PI_NONCE, { mode: 0o600 });
}
`
