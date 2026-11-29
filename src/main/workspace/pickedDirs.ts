import { resolve, sep } from 'path'

const pickedDirs = new Set<string>()
const exportDirs = new Set<string>()

/** 폴더 선택 대화 상자에서 고른 폴더를 기록 */
export function rememberPickedDir(dir: string): void {
  pickedDirs.add(resolve(dir))
}

/** 폴더 선택 대화 상자에서 고른 폴더인지 */
export function isPickedDir(dir: string): boolean {
  return typeof dir === 'string' && pickedDirs.has(resolve(dir))
}

/** 내보내기용으로 만든 폴더를 기록 */
export function rememberExportDir(dir: string): void {
  exportDirs.add(resolve(dir))
}

/** 내보내기용으로 만든 폴더인지 */
export function isExportDir(dir: string): boolean {
  return typeof dir === 'string' && exportDirs.has(resolve(dir))
}

/** 내보내기용으로 만든 폴더 안의 경로인지 */
export function isInsideExportDir(target: string): boolean {
  if (typeof target !== 'string') return false
  const t = resolve(target)
  for (const d of exportDirs) if (t === d || t.startsWith(d + sep)) return true
  return false
}
