import { parseCursorIncremental } from './formats/parsers/cursor.js'
import { parseQoderIncremental } from './formats/parsers/qoder.js'
import { parseTraeIncremental } from './formats/parsers/trae.js'
import { parseGeminiIncremental } from './formats/parsers/gemini.js'
import { parseOpencodeIncremental } from './formats/parsers/opencode.js'
import { parseDevecoIncremental } from './formats/parsers/deveco.js'
import { parseCopilotIncremental } from './formats/parsers/copilot.js'
import { parseOpenclawIncremental } from './formats/parsers/openclaw.js'
import { parseAutoclawIncremental } from './formats/parsers/autoclaw.js'
import { parseHermesIncremental } from './formats/parsers/hermes.js'
import { parseKinetaiosIncremental } from './formats/parsers/kinetaios.js'
import { parsePiDesktopIncremental } from './formats/parsers/pi-desktop.js'
import { parseKimiIncremental } from './formats/parsers/kimi.js'
import { parseRoocodeIncremental } from './formats/parsers/roocode.js'
import { parseDroidIncremental } from './formats/parsers/droid.js'
import { parseKiroIncremental } from './formats/parsers/kiro.js'
import { parseClineIncremental } from './formats/parsers/cline.js'
import { parseAmpIncremental } from './formats/parsers/amp.js'
import { parseQwenIncremental } from './formats/parsers/qwen.js'
import { parseCodebuddyIncremental } from './formats/parsers/codebuddy.js'
import { parseGrokBuildIncremental } from './formats/parsers/grok.js'
import { parseMimoIncremental } from './formats/parsers/mimo.js'
import { parseEveryCodeIncremental } from './formats/parsers/every-code.js'
import { parseOmpIncremental, ompAgentDirCollidesWithPi } from './formats/parsers/omp.js'
import { parseKiloCliIncremental } from './formats/parsers/kilo-cli.js'
import { parseKilocodeIncremental } from './formats/parsers/kilocode.js'
import { parseGooseIncremental } from './formats/parsers/goose.js'
import { parseZedIncremental } from './formats/parsers/zed.js'
import { parseWarpIncremental } from './formats/parsers/warp.js'
import { parseQwenworkIncremental } from './formats/parsers/qwenwork.js'
import { parseCommandCodeIncremental } from './formats/parsers/command-code.js'
import { parseMiniMaxCodeIncremental } from './formats/parsers/minimax-code.js'
import { parseWpsComateIncremental } from './formats/parsers/wps-comate.js'
import { parseTeleagentIncremental } from './formats/parsers/teleagent.js'
import { parseCodeartsAgentIncremental } from './formats/parsers/codearts-agent.js'
import { readTraeAccount, hasTraeGlobalStorage } from './formats/parsers/trae-account.js'
import { fetchTraeUsage } from './formats/parsers/trae-usage.js'
import type { QueueBucket } from './formats/types.js'
export interface AdapterResult { buckets: QueueBucket[]; eventsParsed?: number; filesProcessed?: number; skipped?: boolean; error?: string }
export type UsageAdapter = (since: string, dataDir: string) => Promise<{ result: AdapterResult }>
export const usageAdapters: Record<string, UsageAdapter> = {
  'cursor': (since, dataDir) => parseCursorIncremental({}, since),
  'qoder': (since, dataDir) => parseQoderIncremental({}, since),
  'gemini': (since, dataDir) => parseGeminiIncremental({}, since),
  'opencode': (since, dataDir) => parseOpencodeIncremental({}, since),
  'deveco': (since, dataDir) => parseDevecoIncremental({}, since),
  'copilot': (since, dataDir) => parseCopilotIncremental({}, since),
  'openclaw': (since, dataDir) => parseOpenclawIncremental({}, since),
  'autoclaw': (since, dataDir) => parseAutoclawIncremental({}, since),
  'hermes': (since, dataDir) => parseHermesIncremental({}, since),
  'kinetaios': (since, dataDir) => parseKinetaiosIncremental({}, since),
  'pi-desktop': (since, dataDir) => parsePiDesktopIncremental({}, since),
  'kimi': (since, dataDir) => parseKimiIncremental({}, since),
  'roocode': (since, dataDir) => parseRoocodeIncremental({}, since),
  'droid': (since, dataDir) => parseDroidIncremental({}, since),
  'kiro': (since, dataDir) => parseKiroIncremental({}, since),
  'cline': (since, dataDir) => parseClineIncremental({}, since),
  'amp': (since, dataDir) => parseAmpIncremental({}, since),
  'qwen': (since, dataDir) => parseQwenIncremental({}, since),
  'codebuddy': (since, dataDir) => parseCodebuddyIncremental({}, since),
  'grok': (since, dataDir) => parseGrokBuildIncremental({}, since),
  'mimo': (since, dataDir) => parseMimoIncremental({}, since),
  'every-code': (since, dataDir) => parseEveryCodeIncremental({}, since),
  'omp': async (since, dataDir) => ompAgentDirCollidesWithPi() ? { result: { buckets: [], filesProcessed: 0, skipped: true } } : parseOmpIncremental({}, since),
  'kilo-cli': (since, dataDir) => parseKiloCliIncremental({}, since),
  'kilocode': (since, dataDir) => parseKilocodeIncremental({}, since),
  'goose': (since, dataDir) => parseGooseIncremental({}, since),
  'zed': (since, dataDir) => parseZedIncremental({}, since),
  'warp': (since, dataDir) => parseWarpIncremental({}, since),
  'qwenwork': (since, dataDir) => parseQwenworkIncremental({}, since),
  'command-code': (since, dataDir) => parseCommandCodeIncremental({}, since),
  'minimax-code': (since, dataDir) => parseMiniMaxCodeIncremental({}, since),
  'wps-comate': (since, dataDir) => parseWpsComateIncremental({}, since),
  'teleagent': (since, dataDir) => parseTeleagentIncremental({}, since),
  'codearts-agent': (since, dataDir) => parseCodeartsAgentIncremental({}, since),
  trae: async (since, dataDir) => {
    const account = hasTraeGlobalStorage() ? await readTraeAccount() : null
    let remote: QueueBucket[] = []
    if (account) {
      remote = await fetchTraeUsage(account, since)
      if ((await readTraeAccount())?.identity !== account.identity) throw new Error('Trae account changed during read')
    }
    const local = await parseTraeIncremental({}, since, { dataDir, skipGlobal: !!account })
    return { result: { ...local.result, buckets: [...local.result.buckets, ...remote] } }
  },
}
