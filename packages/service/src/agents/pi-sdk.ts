import { t } from '@kona/shared/i18n'
import { readFile, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'

// Resolve the SDK belonging to the selected CLI. Never download a runtime or
// import a similarly named package from Kona's working directory.
export async function piSdkEntry(command: string): Promise<string> {
  const executable = await realpath(command)
  let directory = dirname(executable)
  for (let i = 0; i < 6; i++) {
    try {
      const manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'))
      if (manifest.name === '@earendil-works/pi-coding-agent') {
        const version = /^(\d+)\.(\d+)\./.exec(String(manifest.version))
        if (!version || Number(version[1]) < 1 || (Number(version[1]) === 1 && Number(version[2]) < 7)) throw new Error(t('Pi 原生历史需要 Pi 1.7 或更新的 npm 安装版本。'))
        if (typeof manifest.bin?.pi !== 'string' || await realpath(join(directory, manifest.bin.pi)) !== executable) throw new Error(t('所选 Pi 启动程序与 SDK 不匹配。'))
        const exported = manifest.exports?.['.']
        const module = typeof exported === 'string' ? exported : exported?.import
        if (typeof module !== 'string' || !module.startsWith('./')) throw new Error(t('此 Pi 安装未提供可读取的 SDK 导出。'))
        const entry = await realpath(join(directory, module)), local = relative(directory, entry)
        if (local.startsWith('..') || isAbsolute(local)) throw new Error(t('Pi SDK 导出指向安装目录之外。'))
        return entry
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  throw new Error(t('无法定位此 Pi 的官方 SDK。当前支持 npm 安装的 Pi 1.7+，独立二进制或自定义包装脚本暂不支持原生历史读取。'))
}
