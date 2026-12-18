import { t } from '../../shared/i18n'

// Explicit Pi extension; no project or third-party extension can replace this gate.
export function piPolicySource(): string {
  const planReason = JSON.stringify(t('当前处于只读规划模式，不允许修改文件或执行命令。'))
  const denyReason = JSON.stringify(t('用户拒绝了此次操作。'))
  return `
import { writeFileSync } from 'node:fs';
export default function konaPolicy(pi) {
  pi.on('tool_call', async (event, ctx) => {
    if (['read', 'grep', 'find', 'ls'].includes(event.toolName)) return;
    if (process.env.KONA_EXECUTION_MODE === 'plan') {
      return { block: true, reason: ${planReason} };
    }
    if (process.env.KONA_EXECUTION_MODE === 'full-access') return;
    if (!ctx.hasUI || ctx.mode !== 'rpc') return { block: true, reason: 'Kona approval channel unavailable' };
    const input = JSON.stringify(event.input ?? {}, null, 2);
    const allowed = await ctx.ui.confirm(event.toolName, input);
    if (!allowed) return { block: true, reason: ${denyReason} };
  });
  writeFileSync(process.env.KONA_PI_READY, process.env.KONA_PI_NONCE, { mode: 0o600 });
}
`
}

export const PI_POLICY_SOURCE = piPolicySource()
