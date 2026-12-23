import { join } from 'node:path'

/** SkillBuddy 在平台 Skills 根目录下的私有目录名。 */
export const SKILLBUDDY_DIR_NAME = '.skillbuddy'

/** 停放已禁用链接型 Skill 的子目录名。 */
export const DISABLED_LINKS_DIR_NAME = 'disabled'

/** Resolve the link parking area for one Skills root. */
export function disabledLinksDir(skillsDir: string): string {
  return join(skillsDir, SKILLBUDDY_DIR_NAME, DISABLED_LINKS_DIR_NAME)
}
