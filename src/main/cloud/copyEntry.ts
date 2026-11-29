import { existsSync, readFileSync, statSync, writeFileSync } from 'fs'
import { basename, extname, join } from 'path'
import { assertInsideRoot } from '../workspace/paths'
import { sanitizeFileName } from '../workspace/fileOps'
import { createDriveFileFrom, readDriveBytes } from './drive'
import { readGithubFile, writeGithubCopy } from './github'

export type CopySource =
  | { kind: 'local'; path: string }
  | { kind: 'drive'; id: string; name: string }
  | { kind: 'github'; linkId: string; path: string }

export type CopyTarget =
  | { kind: 'local'; dir: string }
  | { kind: 'drive'; folderId: string | null }
  | { kind: 'github'; linkId: string; dir: string }

export type CopyResult = { ok: true; name: string } | { ok: false; error: string }

const MAX_BYTES = 50 * 1024 * 1024

/** 복사할 파일의 이름과 내용을 읽는다 */
async function readSource(src: CopySource): Promise<{ name: string; content: Buffer }> {
  if (src.kind === 'local') {
    const path = assertInsideRoot(src.path)
    if (!statSync(path).isFile()) throw new Error('파일만 복사할 수 있습니다.')
    return { name: basename(path), content: readFileSync(path) }
  }
  if (src.kind === 'drive') return { name: src.name, content: await readDriveBytes(src.id) }
  return {
    name: src.path.split('/').pop() ?? src.path,
    content: readGithubFile(src.linkId, src.path)
  }
}

/** 작업 공간 폴더에 겹치지 않는 이름으로 저장한다 */
function writeLocal(dir: string, name: string, content: Buffer): string {
  const folder = assertInsideRoot(dir)
  if (!statSync(folder).isDirectory()) throw new Error('폴더를 찾지 못했습니다.')
  const clean = sanitizeFileName(name)
  const ext = extname(clean)
  const stem = ext ? clean.slice(0, -ext.length) : clean
  let candidate = clean
  for (let n = 2; existsSync(join(folder, candidate)); n++) candidate = `${stem} ${n}${ext}`
  writeFileSync(assertInsideRoot(join(folder, candidate)), content)
  return candidate
}

/** 파일을 내 컴퓨터, Google Drive, GitHub 사이에서 복사한다. 원래 파일은 그대로 둔다 */
export async function copyEntry(src: CopySource, dst: CopyTarget): Promise<CopyResult> {
  try {
    const { name, content } = await readSource(src)
    if (content.length > MAX_BYTES)
      return { ok: false, error: '50MB가 넘는 파일은 복사할 수 없습니다.' }
    if (dst.kind === 'local') return { ok: true, name: writeLocal(dst.dir, name, content) }
    if (dst.kind === 'drive')
      return { ok: true, name: await createDriveFileFrom(dst.folderId, name, content) }
    return { ok: true, name: writeGithubCopy(dst.linkId, dst.dir, name, content) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : '복사하지 못했습니다.' }
  }
}
