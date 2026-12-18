import claude from '@lobehub/icons-static-svg/icons/claude-color.svg?url'
import openai from '@lobehub/icons-static-svg/icons/openai.svg?url'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg?url'
import pi from '@lobehub/icons-static-svg/icons/pi.svg?url'
import antigravity from '@lobehub/icons-static-svg/icons/antigravity-color.svg?url'
import workbuddy from '@lobehub/icons-static-svg/icons/workbuddy-color.svg?url'
import zai from '@lobehub/icons-static-svg/icons/zai.svg?url'
import doubao from '@lobehub/icons-static-svg/icons/doubao-color.svg?url'
import cursor from '@lobehub/icons-static-svg/icons/cursor.svg?url'
import opencode from '@lobehub/icons-static-svg/icons/opencode.svg?url'
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg?url'
import kimi from '@lobehub/icons-static-svg/icons/kimi.svg?url'
import qwen from '@lobehub/icons-static-svg/icons/qwen-color.svg?url'
import codebuddy from '@lobehub/icons-static-svg/icons/codebuddy-color.svg?url'
import trae from '@lobehub/icons-static-svg/icons/trae-color.svg?url'
import qoder from '@lobehub/icons-static-svg/icons/qoder-color.svg?url'
import kiro from '@lobehub/icons-static-svg/icons/kiro-color.svg?url'
import githubcopilot from '@lobehub/icons-static-svg/icons/githubcopilot.svg?url'
import goose from '@lobehub/icons-static-svg/icons/goose.svg?url'
import cline from '@lobehub/icons-static-svg/icons/cline.svg?url'

export interface BrandAsset {
  src: string
  monochrome?: boolean
}

export const BRAND_ASSETS = {
  claude: { src: claude },
  codex: { src: openai, monochrome: true },
  deepseek: { src: deepseek },
  pi: { src: pi, monochrome: true },
  antigravity: { src: antigravity },
  workbuddy: { src: workbuddy },
  zcode: { src: zai, monochrome: true },
  doubao: { src: doubao },
  cursor: { src: cursor, monochrome: true },
  opencode: { src: opencode, monochrome: true },
  gemini: { src: gemini },
  kimi: { src: kimi, monochrome: true },
  qwen: { src: qwen },
  codebuddy: { src: codebuddy },
  trae: { src: trae },
  qoder: { src: qoder },
  kiro: { src: kiro },
  copilot: { src: githubcopilot, monochrome: true },
  goose: { src: goose, monochrome: true },
  cline: { src: cline, monochrome: true },
} as const satisfies Record<string, BrandAsset>

export type BrandKey = keyof typeof BRAND_ASSETS
