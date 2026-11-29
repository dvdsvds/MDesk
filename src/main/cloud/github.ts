import { app, safeStorage, shell } from 'electron'
import { createHash } from 'crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'fs'
import type { Dirent } from 'fs'
import { dirname, join, relative, sep } from 'path'
import { getRootDir } from '../workspace/paths'

const API = 'https://api.github.com'
const DEVICE_CODE_URL = 'https://github.com/login/device/code'
const TOKEN_URL = 'https://github.com/login/oauth/access_token'
const SCOPE = 'public_repo delete_repo'
const CACHE_DIR = '.ghmd'
const LINKS_FILE = 'links.json'
const MD_RE = /\.(md|markdown)$/i
const NAME_RE = /^[\w.-]+$/

export interface GithubStatus {
  configured: boolean
  connected: boolean
  login: string | null
  avatar: string | null
}

export interface QueuedCommit {
  message: string
  time: string
  changes: { path: string; content: string | null }[]
}

export interface GithubLink {
  id: string
  owner: string
  repo: string
  branch: string
  dir: string
  files: Record<string, string>
  local?: Record<string, string>
  queue?: QueuedCommit[]
}

export interface GithubLinkView {
  id: string
  owner: string
  repo: string
  branch: string
  dir: string
  files: {
    path: string
    localPath: string
    changed: boolean
    added: boolean
    deleted: boolean
  }[]
  dirs: string[]
  queued: { message: string; time: string }[]
}

export interface DeviceCode {
  userCode: string
  verificationUri: string
}

export type GithubResult<T> =
  | ({ ok: true } & T)
  | { ok: false; error: string; notConnected?: boolean; removed?: boolean; gone?: boolean }

interface StoredLogin {
  token: string
  login: string | null
}

let cachedLogin: StoredLogin | null | undefined
let pendingPoll: { cancelled: boolean } | null = null

const clientId = (): string => import.meta.env.MAIN_VITE_GH_OAUTH_CLIENT_ID ?? ''

function loginFile(): string {
  return join(app.getPath('userData'), 'cloud', 'github.bin')
}

async function readLogin(): Promise<StoredLogin | null> {
  if (cachedLogin !== undefined) return cachedLogin
  try {
    const file = loginFile()
    if (!existsSync(file) || !(await safeStorage.isAsyncEncryptionAvailable())) return null
    const { result } = await safeStorage.decryptStringAsync(readFileSync(file))
    const parsed = JSON.parse(result) as StoredLogin
    cachedLogin = typeof parsed.token === 'string' ? parsed : null
  } catch {
    cachedLogin = null
  }
  return cachedLogin
}

async function writeLogin(login: StoredLogin): Promise<void> {
  mkdirSync(dirname(loginFile()), { recursive: true })
  writeFileSync(loginFile(), await safeStorage.encryptStringAsync(JSON.stringify(login)))
  cachedLogin = login
}

class GithubError extends Error {
  constructor(
    message: string,
    readonly notConnected = false,
    readonly status = 0
  ) {
    super(message)
  }
}

function failure(e: unknown): { ok: false; error: string; notConnected?: boolean } {
  if (e instanceof GithubError) return { ok: false, error: e.message, notConnected: e.notConnected }
  return { ok: false, error: 'GitHub에 연결하지 못했습니다. 인터넷 연결을 확인하십시오.' }
}

/** 로그인 토큰을 붙여 GitHub API를 호출한다 */
async function gh<T>(path: string, init: RequestInit = {}): Promise<T> {
  return (await ghResponse(path, init)).json() as Promise<T>
}

/** 로그인 토큰을 붙여 GitHub API 응답 받기 */
async function ghResponse(path: string, init: RequestInit = {}): Promise<Response> {
  const login = await readLogin()
  if (!login) throw new GithubError('GitHub에 연결되어 있지 않습니다.', true)
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${login.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers
    }
  })
  if (res.status === 401) {
    clearLogin()
    throw new GithubError('GitHub 로그인이 만료되었습니다. 다시 로그인이 필요합니다.', true)
  }
  if (res.status === 404) throw new GithubError('저장소나 경로를 찾지 못했습니다.', false, 404)
  if (res.status === 403) throw new GithubError('이 저장소에 접근할 권한이 없습니다.', false, 403)
  if (res.status === 409)
    throw new GithubError('저장소가 비어 있거나 브랜치가 바뀌었습니다.', false, 409)
  if (!res.ok)
    throw new GithubError(`GitHub 요청이 실패했습니다. (${res.status})`, false, res.status)
  return res
}

function clearLogin(): void {
  cachedLogin = null
  avatarCache = undefined
  rmSync(loginFile(), { force: true })
}

let avatarCache: string | null | undefined

/** 프로필 사진을 받아 data URL로 돌려준다. 한 번 받은 것은 다시 쓴다 */
async function loadAvatar(): Promise<string | null> {
  if (avatarCache !== undefined) return avatarCache
  try {
    const user = await gh<{ avatar_url?: string }>('/user')
    if (!user.avatar_url) return (avatarCache = null)
    const url = new URL(user.avatar_url)
    url.searchParams.set('s', '64')
    const res = await fetch(url)
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !type.startsWith('image/')) return (avatarCache = null)
    const data = Buffer.from(await res.arrayBuffer()).toString('base64')
    avatarCache = `data:${type};base64,${data}`
  } catch {
    return null
  }
  return avatarCache
}

export async function githubStatus(): Promise<GithubStatus> {
  const login = await readLogin()
  return {
    configured: clientId() !== '',
    connected: !!login,
    login: login?.login ?? null,
    avatar: login ? await loadAvatar() : null
  }
}

/** 기기 인증을 시작해 코드를 돌려주고, 브라우저에서 인증 페이지를 연다 */
export async function startGithubLogin(): Promise<GithubResult<DeviceCode>> {
  if (!clientId()) return { ok: false, error: 'GitHub에 연결할 수 없습니다.' }
  try {
    const res = await fetch(DEVICE_CODE_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId(), scope: SCOPE })
    })
    const data = (await res.json()) as {
      device_code?: string
      user_code?: string
      verification_uri?: string
      interval?: number
      expires_in?: number
    }
    if (!data.device_code || !data.user_code || !data.verification_uri) {
      return { ok: false, error: 'GitHub 인증을 시작하지 못했습니다.' }
    }
    if (pendingPoll) pendingPoll.cancelled = true
    pendingPoll = { cancelled: false }
    pollState = {
      deviceCode: data.device_code,
      interval: data.interval ?? 5,
      expiresAt: Date.now() + (data.expires_in ?? 900) * 1000,
      poll: pendingPoll
    }
    void shell.openExternal(data.verification_uri)
    return { ok: true, userCode: data.user_code, verificationUri: data.verification_uri }
  } catch (e) {
    return failure(e)
  }
}

let pollState: {
  deviceCode: string
  interval: number
  expiresAt: number
  poll: { cancelled: boolean }
} | null = null

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** 사용자가 브라우저에서 코드를 입력할 때까지 기다렸다가 토큰을 저장한다 */
export async function finishGithubLogin(): Promise<GithubResult<{ login: string | null }>> {
  const state = pollState
  if (!state) return { ok: false, error: 'GitHub 인증이 시작되지 않았습니다.' }
  let interval = state.interval
  try {
    while (Date.now() < state.expiresAt) {
      await wait(interval * 1000)
      if (state.poll.cancelled) return { ok: false, error: 'GitHub 연결을 취소했습니다.' }
      const res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          client_id: clientId(),
          device_code: state.deviceCode,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
        })
      })
      const data = (await res.json()) as {
        access_token?: string
        error?: string
        interval?: number
      }
      if (data.access_token) {
        await writeLogin({ token: data.access_token, login: null })
        const user = await gh<{ login?: string }>('/user')
        await writeLogin({ token: data.access_token, login: user.login ?? null })
        pollState = null
        return { ok: true, login: user.login ?? null }
      }
      if (data.error === 'slow_down') interval = data.interval ?? interval + 5
      else if (data.error === 'access_denied')
        return { ok: false, error: 'GitHub 연결을 거부했습니다.' }
      else if (data.error === 'expired_token') break
      else if (data.error !== 'authorization_pending') {
        return { ok: false, error: 'GitHub 인증에 실패했습니다.' }
      }
    }
    return { ok: false, error: '인증 시간이 만료되었습니다. 다시 로그인이 필요합니다.' }
  } catch (e) {
    return failure(e)
  } finally {
    if (pollState === state) pollState = null
  }
}

export function cancelGithubLogin(): void {
  if (pollState) pollState.poll.cancelled = true
  pollState = null
}

export function disconnectGithub(): void {
  cancelGithubLogin()
  clearLogin()
}

const cacheRoot = (): string => join(getRootDir(), CACHE_DIR)
const linksPath = (): string => join(cacheRoot(), LINKS_FILE)
const linkDirOf = (id: string): string => join(cacheRoot(), id)

function readLinks(): GithubLink[] {
  try {
    return JSON.parse(readFileSync(linksPath(), 'utf-8')) as GithubLink[]
  } catch {
    return []
  }
}

/** 임시 파일에 쓴 뒤 바꿔치기해서, 쓰는 도중 꺼져도 이전 내용이 남게 한다 */
function writeLinks(links: GithubLink[]): void {
  mkdirSync(cacheRoot(), { recursive: true })
  const tmp = `${linksPath()}.tmp`
  writeFileSync(tmp, JSON.stringify(links, null, 2), 'utf-8')
  renameSync(tmp, linksPath())
}

/** 이 기기에서 마지막으로 커밋한 상태. 쌓인 커밋이 없으면 GitHub에서 받은 상태 */
const baseOf = (link: GithubLink): Record<string, string> => link.local ?? link.files

/** git이 계산하는 것과 같은 blob SHA */
function blobSha(content: Buffer): string {
  return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex')
}

/** 저장소 경로가 Windows에서도 안전한 조각으로만 이뤄졌는지 */
function isSafeRepoPath(path: string): boolean {
  return path
    .split('/')
    .every((p) => p !== '' && p !== '.' && p !== '..' && !/[\\:*?"<>|\p{Cc}]/u.test(p))
}

function localPathOf(link: GithubLink, path: string): string {
  const base = linkDirOf(link.id)
  const target = join(base, ...path.split('/'))
  if (!isSafeRepoPath(path) || !target.startsWith(base + sep))
    throw new Error('경로가 올바르지 않습니다.')
  return target
}

function isChanged(link: GithubLink, path: string): boolean {
  try {
    return blobSha(readFileSync(localPathOf(link, path))) !== baseOf(link)[path]
  } catch {
    return false
  }
}

/** 연결 폴더 안의 md 파일과 폴더를 저장소 경로로 모은다 */
function scanLocal(link: GithubLink): { files: string[]; dirs: string[] } {
  const files: string[] = []
  const dirs: string[] = []
  const walk = (abs: string, rel: string): void => {
    let entries: Dirent[]
    try {
      entries = readdirSync(abs, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const path = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) {
        dirs.push(path)
        walk(join(abs, e.name), path)
      } else if (e.isFile() && MD_RE.test(e.name)) files.push(path)
    }
  }
  walk(linkDirOf(link.id), '')
  return { files, dirs }
}

/** 올릴 파일: 받은 뒤 고친 파일과 새로 만든 파일 */
function pendingFiles(link: GithubLink): string[] {
  const local = scanLocal(link).files
  const changed = local.filter((p) => !(p in baseOf(link)) || isChanged(link, p))
  return [...changed, ...deletedFiles(link, local)]
}

/** 받은 뒤 이 기기에서 지운 파일 */
function deletedFiles(link: GithubLink, local = scanLocal(link).files): string[] {
  const present = new Set(local)
  return Object.keys(baseOf(link)).filter((p) => !present.has(p))
}

function viewOf(link: GithubLink): GithubLinkView {
  const local = scanLocal(link)
  return {
    id: link.id,
    owner: link.owner,
    repo: link.repo,
    branch: link.branch,
    dir: link.dir,
    files: local.files
      .sort((a, b) => a.localeCompare(b))
      .map((path) => {
        const added = !(path in baseOf(link))
        return {
          path,
          localPath: localPathOf(link, path),
          changed: !added && isChanged(link, path),
          added,
          deleted: false
        }
      })
      .concat(
        deletedFiles(link, local.files).map((path) => ({
          path,
          localPath: localPathOf(link, path),
          changed: false,
          added: false,
          deleted: true
        }))
      ),
    dirs: local.dirs.sort((a, b) => a.localeCompare(b)),
    queued: (link.queue ?? []).map((c) => ({ message: c.message, time: c.time }))
  }
}

/** 로컬 사본 경로에 해당하는 저장소 원본 주소 기준과 저장소 안 경로 */
export function githubRawInfo(localPath: string): { rawBase: string; path: string } | null {
  const parts = relative(cacheRoot(), localPath).split(sep)
  if (parts.length < 2 || parts[0] === '..') return null
  const link = readLinks().find((l) => l.id === parts[0])
  if (!link) return null
  const enc = (s: string): string => s.split('/').map(encodeURIComponent).join('/')
  return {
    rawBase: `https://raw.githubusercontent.com/${enc(link.owner)}/${enc(link.repo)}/${enc(link.branch)}/`,
    path: parts.slice(1).join('/')
  }
}

const proxyCache = new Map<string, string | null>()
const PROXY_HOST_RE = /^https:\/\/[\w.-]+\.githubusercontent\.com\//

/** HTML 속성 값의 엔티티 풀기 */
function decodeAttr(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

/** 외부 이미지 주소를 GitHub 이미지 프록시(camo) 주소로 바꾸기 */
export async function githubImageProxyUrls(
  urls: string[]
): Promise<GithubResult<{ urls: Record<string, string | null> }>> {
  const wanted = [...new Set(urls.filter((u) => /^https?:\/\/[^\s<>]+$/i.test(u)))]
    .filter((u) => !proxyCache.has(u))
    .slice(0, 100)
  try {
    if (wanted.length) {
      const res = await ghResponse('/markdown', {
        method: 'POST',
        body: JSON.stringify({
          text: wanted.map((u) => `![](<${u}>)`).join('\n\n'),
          mode: 'markdown'
        })
      })
      const html = await res.text()
      const srcs = [...html.matchAll(/<img\s[^>]*>/g)].map((m) =>
        decodeAttr(/\ssrc="([^"]*)"/.exec(m[0])?.[1] ?? '')
      )
      wanted.forEach((u, i) => {
        const src = srcs.length === wanted.length ? srcs[i] : ''
        proxyCache.set(u, PROXY_HOST_RE.test(src) ? src : null)
      })
    }
    const out: Record<string, string | null> = {}
    for (const u of urls) out[u] = proxyCache.get(u) ?? null
    return { ok: true, urls: out }
  } catch (e) {
    return failure(e)
  }
}

/** 로컬 폴더가 없어진 연결은 지우고 나머지를 보여 준다 */
export function listGithubLinks(): GithubLinkView[] {
  const links = readLinks()
  const alive = links.filter((l) => existsSync(linkDirOf(l.id)))
  if (alive.length !== links.length) writeLinks(alive)
  return alive.map(viewOf)
}

export interface GithubRepo {
  owner: string
  repo: string
}

/** 로그인한 계정이 볼 수 있는 공개 저장소 목록 (최근 수정순) */
export async function listGithubRepos(): Promise<GithubResult<{ repos: GithubRepo[] }>> {
  try {
    const repos: GithubRepo[] = []
    for (let page = 1; page <= 5; page++) {
      const list = await gh<{ name: string; owner: { login: string }; private: boolean }[]>(
        `/user/repos?visibility=public&sort=updated&per_page=100&page=${page}`
      )
      for (const r of list) if (!r.private) repos.push({ owner: r.owner.login, repo: r.name })
      if (list.length < 100) break
    }
    return { ok: true, repos }
  } catch (e) {
    return failure(e)
  }
}

/** "owner/repo" 또는 GitHub 주소에서 저장소 이름을 꺼낸다 */
function parseRepo(input: string): { owner: string; repo: string } | null {
  const m = /^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(input.trim())
  return m && NAME_RE.test(m[1]) && NAME_RE.test(m[2]) ? { owner: m[1], repo: m[2] } : null
}

/** 공개 저장소의 md 파일 목록을 가져온다 */
export async function browseGithubRepo(
  repoInput: string,
  branchName?: string
): Promise<
  GithubResult<{ owner: string; repo: string; branch: string; dir: string; files: string[] }>
> {
  const parsed = parseRepo(repoInput)
  if (!parsed) return { ok: false, error: '저장소 형식이 올바르지 않습니다. (예: owner/repo)' }
  try {
    const { owner, repo } = parsed
    const info = await gh<{
      private?: boolean
      default_branch?: string
      name?: string
      owner?: { login?: string }
    }>(`/repos/${owner}/${repo}`)
    if (info.private) return { ok: false, error: '공개 저장소만 연결할 수 있습니다.' }
    const branch = branchName ?? info.default_branch ?? 'main'
    const dir = ''
    let entries: { path: string; type: string }[] = []
    try {
      const tree = await gh<{ tree: { path: string; type: string }[] }>(
        `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`
      )
      entries = tree.tree
    } catch (e) {
      if (!(e instanceof GithubError && e.status === 409)) throw e
    }
    const prefix = dir ? `${dir}/` : ''
    const files = entries
      .filter(
        (t) =>
          t.type === 'blob' &&
          t.path.startsWith(prefix) &&
          MD_RE.test(t.path) &&
          isSafeRepoPath(t.path)
      )
      .map((t) => t.path)
      .sort((a, b) => a.localeCompare(b))
    return {
      ok: true,
      owner: info.owner?.login ?? owner,
      repo: info.name ?? repo,
      branch,
      dir,
      files
    }
  } catch (e) {
    return failure(e)
  }
}

const encodePath = (path: string): string => path.split('/').map(encodeURIComponent).join('/')

async function downloadFile(link: GithubLink, path: string): Promise<string> {
  const data = await gh<{ content?: string; sha: string }>(
    `/repos/${link.owner}/${link.repo}/contents/${encodePath(path)}?ref=${encodeURIComponent(link.branch)}`
  )
  const content = Buffer.from(data.content ?? '', 'base64')
  const local = localPathOf(link, path)
  mkdirSync(dirname(local), { recursive: true })
  writeFileSync(local, content)
  return blobSha(content)
}

/** 고른 md 파일을 내려받아 연결에 추가한다. 같은 저장소와 디렉터리면 파일 목록을 바꾼다 */
export async function addGithubLink(
  args: {
    owner: string
    repo: string
    branch: string
    dir: string
    files: string[]
  },
  onProgress: (done: number, total: number) => void = () => {}
): Promise<GithubResult<{ link: GithubLinkView }>> {
  try {
    const { owner, repo, branch, dir } = args
    if (!NAME_RE.test(owner) || !NAME_RE.test(repo))
      return { ok: false, error: '저장소 이름이 올바르지 않습니다.' }
    const prefix = dir ? `${dir}/` : ''
    const wanted = args.files.filter(
      (f) => f.startsWith(prefix) && MD_RE.test(f) && isSafeRepoPath(f)
    )
    const links = readLinks()
    const id = `${owner}~${repo}~${branch}`.replace(/[^\w.~-]/g, '_')
    const existing = links.find((l) => l.id === id)
    const link: GithubLink = existing ?? { id, owner, repo, branch, dir, files: {} }
    link.dir = dir
    for (const path of Object.keys(link.files)) {
      if (wanted.includes(path)) continue
      if (isChanged(link, path)) continue
      rmSync(localPathOf(link, path), { force: true })
      delete link.files[path]
    }
    let done = 0
    onProgress(0, wanted.length)
    for (const path of wanted) {
      if (!(link.files[path] && existsSync(localPathOf(link, path))))
        link.files[path] = await downloadFile(link, path)
      onProgress(++done, wanted.length)
    }
    mkdirSync(linkDirOf(id), { recursive: true })
    writeLinks(existing ? links : [...links, link])
    return { ok: true, link: viewOf(link) }
  } catch (e) {
    return failure(e)
  }
}

export function removeGithubLink(id: string): void {
  const links = readLinks()
  const link = links.find((l) => l.id === id)
  if (!link) return
  rmSync(linkDirOf(link.id), { recursive: true, force: true })
  writeLinks(links.filter((l) => l.id !== id))
}

const INVALID_NAME_RE = /[\\/:*?"<>|]/

/** 아직 GitHub에 올리지 않은 변경이나 쌓인 커밋이 있는지 */
function hasLocalWork(link: GithubLink): boolean {
  return (link.queue ?? []).length > 0 || pendingFiles(link).length > 0
}

/** 내 컴퓨터 작업 공간에 겹치지 않는 폴더 이름을 고른다 */
function uniqueWorkspaceDir(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'GitHub'
  let candidate = join(getRootDir(), clean)
  for (let n = 2; existsSync(candidate); n++) candidate = join(getRootDir(), `${clean} ${n}`)
  return candidate
}

/** 연결한 저장소의 사본을 폴더 구조 그대로 내 컴퓨터 작업 공간에 복사한 뒤 연결을 해제한다 */
export function exportGithubLink(id: string): GithubResult<{ folder: string }> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  const local = scanLocal(link)
  const folder = uniqueWorkspaceDir(
    readLinks().filter((l) => l.owner === link.owner && l.repo === link.repo).length > 1
      ? `${link.repo} ${link.branch.replace(/\//g, '-')}`
      : link.repo
  )
  mkdirSync(folder, { recursive: true })
  for (const dir of local.dirs) mkdirSync(join(folder, ...dir.split('/')), { recursive: true })
  for (const path of local.files) {
    const target = join(folder, ...path.split('/'))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, readFileSync(localPathOf(link, path)))
  }
  removeGithubLink(id)
  return { ok: true, folder }
}

/** 같은 저장소의 브랜치 사본을 모두 해제한다. saveLocal이면 올리지 않은 변경이 있는 사본을 내 컴퓨터에 저장한다 */
function releaseRepo(owner: string, repo: string, saveLocal: boolean): string[] {
  const folders: string[] = []
  for (const l of readLinks().filter((x) => x.owner === owner && x.repo === repo)) {
    if (saveLocal && hasLocalWork(l)) {
      const result = exportGithubLink(l.id)
      if (result.ok) folders.push(result.folder)
    } else removeGithubLink(l.id)
  }
  return folders
}

/** 저장소 연결을 해제한다. GitHub의 저장소는 그대로 둔다 */
export function unlinkGithubRepo(
  id: string,
  saveLocal: boolean
): GithubResult<{ folders: string[] }> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  return { ok: true, folders: releaseRepo(link.owner, link.repo, saveLocal) }
}

/** GitHub에서 저장소를 삭제하고 연결도 해제한다 */
export async function deleteGithubRepo(
  id: string,
  saveLocal: boolean
): Promise<GithubResult<{ folders: string[] }>> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  try {
    await ghResponse(`/repos/${link.owner}/${link.repo}`, { method: 'DELETE' })
  } catch (e) {
    if (e instanceof GithubError && (e.status === 403 || e.status === 404) && !e.notConnected) {
      if (e.status === 404 && (await repoGone(link)))
        return { ok: true, folders: releaseRepo(link.owner, link.repo, saveLocal) }
      return {
        ok: false,
        error: '저장소를 삭제할 권한이 없습니다. GitHub에서 로그아웃한 뒤 다시 로그인하십시오.'
      }
    }
    return failure(e)
  }
  return { ok: true, folders: releaseRepo(link.owner, link.repo, saveLocal) }
}

/** GitHub에서 지금 브랜치를 삭제하고 그 브랜치 사본을 정리한다. 기본 브랜치는 지울 수 없다 */
export async function deleteGithubBranch(
  id: string,
  saveLocal: boolean
): Promise<GithubResult<{ folders: string[] }>> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  const base = `/repos/${link.owner}/${link.repo}`
  try {
    const info = await gh<{ default_branch?: string }>(base)
    if (link.branch === (info.default_branch ?? 'main'))
      return { ok: false, error: '기본 브랜치는 삭제할 수 없습니다.' }
    try {
      await ghResponse(`${base}/git/refs/heads/${encodeURIComponent(link.branch)}`, {
        method: 'DELETE'
      })
    } catch (e) {
      if (!(e instanceof GithubError && (e.status === 404 || e.status === 422))) throw e
    }
  } catch (e) {
    return failure(e)
  }
  const folders: string[] = []
  if (saveLocal && hasLocalWork(link)) {
    const result = exportGithubLink(link.id)
    if (result.ok) folders.push(result.folder)
  } else removeGithubLink(link.id)
  return { ok: true, folders }
}

/** 공개 저장소를 새로 만들고 연결한다 */
export async function createGithubRepo(
  name: string,
  description: string
): Promise<GithubResult<{ link: GithubLinkView }>> {
  const repoName = name.trim()
  if (!NAME_RE.test(repoName) || repoName === '.' || repoName === '..')
    return { ok: false, error: '저장소 이름은 영문, 숫자, -, _, . 만 쓸 수 있습니다.' }
  try {
    const made = await gh<{ name: string; owner: { login: string }; default_branch?: string }>(
      '/user/repos',
      {
        method: 'POST',
        body: JSON.stringify({
          name: repoName,
          description: description.trim() || undefined,
          private: false,
          auto_init: false
        })
      }
    )
    return addGithubLink({
      owner: made.owner.login,
      repo: made.name,
      branch: made.default_branch ?? 'main',
      dir: '',
      files: []
    })
  } catch (e) {
    if (e instanceof GithubError && e.status === 422)
      return { ok: false, error: '같은 이름의 저장소가 이미 있습니다.' }
    return failure(e)
  }
}

/** 연결 폴더 안에 새 md 파일이나 폴더를 만든다 */
export function createGithubEntry(
  id: string,
  parent: string,
  name: string,
  kind: 'file' | 'dir'
): GithubResult<{ localPath: string; path: string }> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  const base = name.trim()
  if (!base || base === '.' || base === '..' || INVALID_NAME_RE.test(base))
    return { ok: false, error: '이름이 올바르지 않습니다.' }
  if (parent && !isSafeRepoPath(parent)) return { ok: false, error: '경로가 올바르지 않습니다.' }
  const fileName = kind === 'file' && !MD_RE.test(base) ? `${base}.md` : base
  const path = parent ? `${parent}/${fileName}` : fileName
  const localPath = localPathOf(link, path)
  if (existsSync(localPath)) return { ok: false, error: '같은 이름이 이미 있습니다.' }
  if (kind === 'dir') mkdirSync(localPath, { recursive: true })
  else {
    mkdirSync(dirname(localPath), { recursive: true })
    writeFileSync(localPath, '', 'utf-8')
  }
  return { ok: true, localPath, path }
}

/** 연결 폴더 안의 md 파일을 지운다. 커밋하면 GitHub에서도 지워진다 */
export function deleteGithubFile(id: string, path: string): GithubResult<{ localPath: string }> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  if (!scanLocal(link).files.includes(path)) return { ok: false, error: '파일을 찾지 못했습니다.' }
  const localPath = localPathOf(link, path)
  rmSync(localPath, { force: true })
  return { ok: true, localPath }
}

/** 연결 폴더 안의 폴더를 통째로 지운다. 안의 파일은 커밋하면 GitHub에서도 지워진다 */
export function deleteGithubDir(id: string, dir: string): GithubResult<{ localPaths: string[] }> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  if (!dir || !scanLocal(link).dirs.includes(dir))
    return { ok: false, error: '폴더를 찾지 못했습니다.' }
  const prefix = `${dir}/`
  const localPaths = scanLocal(link)
    .files.filter((p) => p.startsWith(prefix))
    .map((p) => localPathOf(link, p))
  rmSync(localPathOf(link, dir), { recursive: true, force: true })
  return { ok: true, localPaths }
}

/** 연결 폴더 안 md 파일의 이름을 바꾼다. 커밋하면 GitHub에서도 바뀐다 */
export function renameGithubFile(
  id: string,
  path: string,
  name: string
): GithubResult<{ from: string; to: string; path: string }> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  if (!scanLocal(link).files.includes(path)) return { ok: false, error: '파일을 찾지 못했습니다.' }
  const base = name.trim()
  if (!base || base === '.' || base === '..' || INVALID_NAME_RE.test(base))
    return { ok: false, error: '이름이 올바르지 않습니다.' }
  const fileName = MD_RE.test(base) ? base : `${base}.md`
  const dir = path.split('/').slice(0, -1).join('/')
  const next = dir ? `${dir}/${fileName}` : fileName
  if (next === path)
    return { ok: true, from: localPathOf(link, path), to: localPathOf(link, path), path }
  const to = localPathOf(link, next)
  if (existsSync(to)) return { ok: false, error: '같은 이름이 이미 있습니다.' }
  const from = localPathOf(link, path)
  renameSync(from, to)
  return { ok: true, from, to, path: next }
}

/** 로컬 사본 경로로 GitHub 파일 이름을 바꾼다 */
export function renameGithubCopy(
  localPath: string,
  name: string
): GithubResult<{ from: string; to: string; path: string }> {
  const parts = relative(cacheRoot(), localPath).split(sep)
  if (parts.length < 2 || parts[0] === '..') return { ok: false, error: '파일을 찾지 못했습니다.' }
  return renameGithubFile(parts[0], parts.slice(1).join('/'), name)
}

/** 연결 폴더 안 파일의 내용 */
export function readGithubFile(id: string, path: string): Buffer {
  const link = readLinks().find((l) => l.id === id)
  if (!link || !scanLocal(link).files.includes(path)) throw new Error('파일을 찾지 못했습니다.')
  return readFileSync(localPathOf(link, path))
}

/** 연결 폴더 안에 내용을 담은 md 파일을 만든다. 같은 이름이 있으면 번호를 붙인다 */
export function writeGithubCopy(id: string, dir: string, name: string, content: Buffer): string {
  const link = readLinks().find((l) => l.id === id)
  if (!link) throw new Error('연결한 저장소를 찾지 못했습니다.')
  if (!MD_RE.test(name)) throw new Error('GitHub에는 md 파일만 복사할 수 있습니다.')
  if ((dir && !isSafeRepoPath(dir)) || INVALID_NAME_RE.test(name))
    throw new Error('경로가 올바르지 않습니다.')
  const dot = name.lastIndexOf('.')
  const stem = name.slice(0, dot)
  const ext = name.slice(dot)
  let candidate = name
  for (let n = 2; existsSync(localPathOf(link, dir ? `${dir}/${candidate}` : candidate)); n++)
    candidate = `${stem} ${n}${ext}`
  const target = localPathOf(link, dir ? `${dir}/${candidate}` : candidate)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
  return candidate
}

/** 변경 사항을 이 기기에 커밋으로 쌓는다. GitHub에는 Push할 때 올라간다 */
export function commitGithubLocal(id: string, message: string): GithubResult<{ count: number }> {
  const links = readLinks()
  const link = links.find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  const changed = pendingFiles(link)
  if (changed.length === 0) return { ok: false, error: '수정한 파일이 없습니다.' }
  const removed = new Set(deletedFiles(link))
  const local = { ...baseOf(link) }
  const changes = changed.map((path) => {
    if (removed.has(path)) {
      delete local[path]
      return { path, content: null }
    }
    const content = readFileSync(localPathOf(link, path))
    local[path] = blobSha(content)
    return { path, content: content.toString('base64') }
  })
  link.local = local
  link.queue = [...(link.queue ?? []), { message, time: new Date().toISOString(), changes }]
  writeLinks(links)
  return { ok: true, count: changed.length }
}

/** Push하지 않은 커밋 하나를 취소한다. 파일 내용은 그대로 두고, 그 커밋의 수정은 다시 변경 사항이 된다 */
export function removeQueuedCommit(id: string, time: string): GithubResult<object> {
  const links = readLinks()
  const link = links.find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  const queue = (link.queue ?? []).filter((c) => c.time !== time)
  if (queue.length === (link.queue ?? []).length)
    return { ok: false, error: '커밋을 찾지 못했습니다.' }
  const local = { ...link.files }
  for (const c of queue) {
    for (const ch of c.changes) {
      if (ch.content === null) delete local[ch.path]
      else local[ch.path] = blobSha(Buffer.from(ch.content, 'base64'))
    }
  }
  link.queue = queue
  if (queue.length > 0) link.local = local
  else delete link.local
  writeLinks(links)
  return { ok: true }
}

const pushing = new Set<string>()

/** 쌓인 커밋을 지금 브랜치에 Push한다 */
export async function pushGithubLink(
  id: string,
  onProgress: (done: number, total: number) => void = () => {}
): Promise<
  GithubResult<{ count: number; branch: string; defaultBranch: string; link: GithubLinkView }>
> {
  if (pushing.has(id)) return { ok: false, error: 'Push가 이미 진행 중입니다.' }
  pushing.add(id)
  try {
    return await pushInner(id, onProgress)
  } finally {
    pushing.delete(id)
  }
}

async function pushInner(
  id: string,
  onProgress: (done: number, total: number) => void
): Promise<
  GithubResult<{ count: number; branch: string; defaultBranch: string; link: GithubLinkView }>
> {
  const links = readLinks()
  const link = links.find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  const queue = link.queue ?? []
  if (queue.length === 0) return { ok: false, error: 'Push할 변경 사항이 없습니다.' }
  const base = `/repos/${link.owner}/${link.repo}`
  const branch = link.branch
  try {
    const info = await gh<{ default_branch?: string }>(base)
    const defaultBranch = info.default_branch ?? 'main'
    let headSha: string | null = null
    try {
      const ref = await gh<{ object: { sha: string } }>(
        `${base}/git/ref/heads/${encodeURIComponent(branch)}`
      )
      headSha = ref.object.sha
    } catch (e) {
      if (e instanceof GithubError && e.status === 404)
        return { ok: false, error: `원격 저장소에서 ${branch} 브랜치를 찾을 수 없습니다.` }
      if (!(e instanceof GithubError && e.status === 409)) throw e
    }

    const finalSha = baseOf(link)

    if (headSha === null) {
      const [first, ...rest] = queue
      const firstFile = first.changes.find((c) => c.content !== null)
      if (!firstFile) return { ok: false, error: 'Push할 변경 사항이 없습니다.' }
      const remaining = first.changes.filter((c) => c !== firstFile)
      const pending = remaining.length ? [{ ...first, changes: remaining }, ...rest] : rest
      const total = pending.length + 1
      onProgress(0, total)
      await gh(`${base}/contents/${encodePath(firstFile.path)}`, {
        method: 'PUT',
        body: JSON.stringify({ message: first.message, content: firstFile.content })
      })
      onProgress(1, total)
      const ref = await gh<{ object: { sha: string } }>(
        `${base}/git/ref/heads/${encodeURIComponent(branch)}`
      )
      if (pending.length > 0) {
        const next = await replay(base, ref.object.sha, pending, (done) =>
          onProgress(done + 1, total)
        )
        await moveRef(base, branch, next)
      }
      onProgress(total, total)
    } else {
      const touched = [...new Set(queue.flatMap((c) => c.changes.map((ch) => ch.path)))]
      const head = await gh<{ tree: { sha: string } }>(`${base}/git/commits/${headSha}`)
      const remote = await gh<{ tree: { path: string; sha: string; type: string }[] }>(
        `${base}/git/trees/${head.tree.sha}?recursive=1`
      )
      const remoteSha = new Map(
        remote.tree.filter((t) => t.type === 'blob').map((t) => [t.path, t.sha])
      )
      const alreadyThere = touched.every((p) => remoteSha.get(p) === finalSha[p])
      const conflicts = touched.filter(
        (p) => remoteSha.get(p) !== link.files[p] && remoteSha.get(p) !== finalSha[p]
      )
      if (!alreadyThere && conflicts.length > 0) {
        return {
          ok: false,
          error: `원격 저장소에서 먼저 변경된 파일이 있습니다. 변경 사항을 확인해 주세요: ${conflicts.join(', ')}`
        }
      }
      if (!alreadyThere) {
        const pending = queue.filter((c) =>
          c.changes.some((ch) => remoteSha.get(ch.path) !== finalSha[ch.path])
        )
        const total = pending.length + 1
        onProgress(0, total)
        const next = await replay(base, headSha, pending, (done) => onProgress(done, total))
        await moveRef(base, branch, next)
        onProgress(total, total)
      }
    }

    link.files = { ...finalSha }
    delete link.local
    link.queue = []
    writeLinks(links)
    return { ok: true, count: queue.length, branch, defaultBranch, link: viewOf(link) }
  } catch (e) {
    return failure(e)
  }
}

/** 쌓인 커밋을 차례로 GitHub 커밋으로 만든다 */
async function replay(
  base: string,
  parent: string,
  queue: QueuedCommit[],
  onStep: (done: number) => void = () => {}
): Promise<string> {
  let done = 0
  let head = parent
  for (const c of queue) {
    const commit = await gh<{ tree: { sha: string } }>(`${base}/git/commits/${head}`)
    const tree = await gh<{ sha: string }>(`${base}/git/trees`, {
      method: 'POST',
      body: JSON.stringify({
        base_tree: commit.tree.sha,
        tree: c.changes.map((ch) =>
          ch.content === null
            ? { path: ch.path, mode: '100644', type: 'blob', sha: null }
            : {
                path: ch.path,
                mode: '100644',
                type: 'blob',
                content: Buffer.from(ch.content, 'base64').toString('utf-8')
              }
        )
      })
    })
    const made = await gh<{ sha: string }>(`${base}/git/commits`, {
      method: 'POST',
      body: JSON.stringify({ message: c.message, tree: tree.sha, parents: [head] })
    })
    head = made.sha
    onStep(++done)
  }
  return head
}

/** 브랜치를 새 커밋으로 옮긴다. 그사이 브랜치가 바뀌었으면 덮어쓰지 않는다 */
async function moveRef(base: string, branch: string, sha: string): Promise<void> {
  try {
    await gh(`${base}/git/refs/heads/${encodeURIComponent(branch)}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha })
    })
  } catch (e) {
    if (e instanceof GithubError && e.status === 422)
      throw new GithubError('Push하는 동안 원격 브랜치가 변경되었습니다. 다시 시도해 주세요.')
    throw e
  }
}

export interface GithubCommit {
  sha: string
  message: string
  author: string
  date: string
}

/** 연결한 저장소 브랜치의 최근 커밋 목록 */
export async function listGithubCommits(
  id: string
): Promise<GithubResult<{ commits: GithubCommit[] }>> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  try {
    const list = await gh<
      {
        sha: string
        commit: { message: string; author?: { name?: string; date?: string } }
        author?: { login?: string } | null
      }[]
    >(
      `/repos/${link.owner}/${link.repo}/commits?sha=${encodeURIComponent(link.branch)}&per_page=30`
    )
    return {
      ok: true,
      commits: list.map((c) => ({
        sha: c.sha,
        message: c.commit.message.split(/\r?\n/)[0],
        author: c.author?.login ?? c.commit.author?.name ?? '',
        date: c.commit.author?.date ?? ''
      }))
    }
  } catch (e) {
    if (e instanceof GithubError && e.status === 409) return { ok: true, commits: [] }
    if (e instanceof GithubError && e.status === 404 && (await repoGone(link))) {
      if (hasLocalWork(link))
        return { ok: false, error: 'GitHub에서 저장소를 찾지 못했습니다.', gone: true }
      removeGithubLink(link.id)
      return {
        ok: false,
        error: `${link.repo}을 찾지 못했습니다.`,
        removed: true
      }
    }
    return failure(e)
  }
}

/** 저장소가 삭제되었거나 이름이 바뀌어 찾을 수 없는지 */
async function repoGone(link: GithubLink): Promise<boolean> {
  try {
    await gh(`/repos/${link.owner}/${link.repo}`)
    return false
  } catch (e) {
    return e instanceof GithubError && e.status === 404
  }
}

const BRANCH_RE = /^(?!\/|.*\/\/|.*\.\.|.*\/$|.*\.lock$)[\w./-]+$/

/** 연결한 저장소의 브랜치 이름 목록 */
export async function listGithubBranches(
  id: string
): Promise<GithubResult<{ branches: string[]; defaultBranch: string }>> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  try {
    const branches: string[] = []
    for (let page = 1; page <= 5; page++) {
      const list = await gh<{ name: string }[]>(
        `/repos/${link.owner}/${link.repo}/branches?per_page=100&page=${page}`
      )
      branches.push(...list.map((b) => b.name))
      if (list.length < 100) break
    }
    if (!branches.includes(link.branch)) branches.unshift(link.branch)
    const info = await gh<{ default_branch?: string }>(`/repos/${link.owner}/${link.repo}`)
    return { ok: true, branches, defaultBranch: info.default_branch ?? link.branch }
  } catch (e) {
    if (e instanceof GithubError && e.status === 409)
      return { ok: true, branches: [link.branch], defaultBranch: link.branch }
    return failure(e)
  }
}

/** 같은 저장소의 다른 브랜치를 연다. 처음 여는 브랜치는 md 파일을 받아 따로 연결한다 */
export async function openGithubBranch(
  id: string,
  branch: string,
  onProgress?: (done: number, total: number) => void
): Promise<GithubResult<{ link: GithubLinkView }>> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  if (!BRANCH_RE.test(branch)) return { ok: false, error: '브랜치 이름이 올바르지 않습니다.' }
  const existing = readLinks().find(
    (l) => l.owner === link.owner && l.repo === link.repo && l.branch === branch
  )
  if (existing && existsSync(linkDirOf(existing.id))) return { ok: true, link: viewOf(existing) }
  const browse = await browseGithubRepo(`${link.owner}/${link.repo}`, branch)
  if (!browse.ok) return browse
  return addGithubLink(
    { owner: link.owner, repo: link.repo, branch, dir: '', files: browse.files },
    onProgress
  )
}

/** 지금 브랜치의 최신 커밋에서 새 브랜치를 만들고 연다 */
export async function createGithubBranch(
  id: string,
  name: string,
  onProgress?: (done: number, total: number) => void
): Promise<GithubResult<{ link: GithubLinkView }>> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  const branch = name.trim()
  if (!BRANCH_RE.test(branch)) return { ok: false, error: '브랜치 이름이 올바르지 않습니다.' }
  try {
    const base = `/repos/${link.owner}/${link.repo}`
    let sha: string
    try {
      const ref = await gh<{ object: { sha: string } }>(
        `${base}/git/ref/heads/${encodeURIComponent(link.branch)}`
      )
      sha = ref.object.sha
    } catch (e) {
      if (e instanceof GithubError && e.status === 409)
        return { ok: false, error: '첫 커밋을 올린 뒤에 브랜치를 만들 수 있습니다.' }
      throw e
    }
    await ghResponse(`${base}/git/refs`, {
      method: 'POST',
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha })
    }).catch((e: unknown) => {
      if (e instanceof GithubError && e.status === 422)
        throw new GithubError('같은 이름의 브랜치가 이미 있습니다.')
      throw e
    })
  } catch (e) {
    return failure(e)
  }
  return openGithubBranch(id, branch, onProgress)
}

/** 저장소의 열린 Pull Request 개수 */
export async function countGithubPulls(id: string): Promise<GithubResult<{ count: number }>> {
  const link = readLinks().find((l) => l.id === id)
  if (!link) return { ok: false, error: '연결한 저장소를 찾지 못했습니다.' }
  try {
    const list = await gh<unknown[]>(
      `/repos/${link.owner}/${link.repo}/pulls?state=open&per_page=100`
    )
    return { ok: true, count: list.length }
  } catch (e) {
    return failure(e)
  }
}

let emitSaved: () => void = () => {}

export function setGithubSavedListener(listener: () => void): void {
  emitSaved = listener
}

/** 저장한 파일이 GitHub 사본이면 사이드바에 변경 표시를 새로 고치라고 알린다 */
export function onGithubNoteSaved(filePath: string): void {
  const parts = relative(getRootDir(), filePath).split(sep)
  if (parts.length >= 3 && parts[0] === CACHE_DIR) emitSaved()
}
