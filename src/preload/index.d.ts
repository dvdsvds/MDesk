import { ElectronAPI } from '@electron-toolkit/preload'

export interface TreeNode {
  name: string
  path: string
  type: 'folder' | 'file'
  children?: TreeNode[]
}

interface SaveNoteArgs {
  filePath: string | null
  content: string
}

interface SaveNoteResult {
  filePath: string | null
  renamed: boolean
}

interface Backlink {
  path: string
  count: number
}

export interface ChangelogItem {
  kind: '추가' | '변경' | '수정'
  text: string
}

export interface BacklinkWithContext {
  path: string
  count: number
  contexts: { line: number; text: string }[]
}

interface SearchQuery {
  text: string
  folder: string | null
}

interface SearchResult {
  path: string
  title: string
  snippet: string | null
}

interface BrokenLink {
  fromPath: string
  title: string
  reason: 'missing' | 'outside'
}

interface ExportOptions {
  folderPath: string
  destDir: string
  isRoot: boolean
  representativeName: 'README' | 'index' | 'main' | null
}

interface ExportResult {
  exportedFiles: number
}

interface RecoverableItem {
  tmpPath: string
  targetPath: string
  tmpContent: string
  currentContent: string | null
}

interface HistoryEntry {
  id: number
  size: number
}

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  node: string
  platform: string
  arch: string
}

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'downloading'; version: string; percent: number }
  | { state: 'ready'; version: string }

export interface CloudStatus {
  configured: boolean
  connected: boolean
  email: string | null
}

export interface DriveItem {
  id: string
  name: string
  folder: boolean
}

export type DriveResult<T> =
  ({ ok: true } & T) | { ok: false; error: string; notConnected?: boolean }

export interface DriveUploadEvent {
  path: string
  state: 'uploading' | 'done' | 'conflict' | 'error'
  message?: string
}

export interface GithubStatus {
  configured: boolean
  connected: boolean
  login: string | null
  avatar: string | null
}

export type GithubResult<T> =
  | ({ ok: true } & T)
  | { ok: false; error: string; notConnected?: boolean; removed?: boolean; gone?: boolean }

export interface GithubDeviceCode {
  userCode: string
  verificationUri: string
}

export interface GithubBrowseResult {
  owner: string
  repo: string
  branch: string
  dir: string
  files: string[]
}

export interface GithubAddArgs {
  owner: string
  repo: string
  branch: string
  dir: string
  files: string[]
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

export interface GithubCommit {
  sha: string
  message: string
  author: string
  date: string
}

export type CopySource =
  | { kind: 'local'; path: string }
  | { kind: 'drive'; id: string; name: string }
  | { kind: 'github'; linkId: string; path: string }

export type CopyTarget =
  | { kind: 'local'; dir: string }
  | { kind: 'drive'; folderId: string | null }
  | { kind: 'github'; linkId: string; dir: string }

export type CopyResult = { ok: true; name: string } | { ok: false; error: string }

export type CloudConnectResult = { ok: true; email: string | null } | { ok: false; error: string }

export type RemoteImageError =
  'invalid-url' | 'blocked' | 'not-image' | 'too-large' | 'timeout' | 'failed'

export type RemoteImageFetchResult =
  | { ok: true; data: Uint8Array; mime: string; name: string }
  | { ok: false; error: RemoteImageError }

export interface MdeskApi {
  drive: {
    list: (folderId: string | null) => Promise<DriveResult<{ items: DriveItem[] }>>
    folderUrl: () => Promise<DriveResult<{ url: string }>>
    createFolder: (
      parentId: string | null,
      name: string
    ) => Promise<DriveResult<{ item: DriveItem }>>
    createFile: (
      parentId: string | null,
      name: string
    ) => Promise<DriveResult<{ item: DriveItem; path: string }>>
    rename: (id: string, name: string) => Promise<DriveResult<object>>
    renameCopy: (
      localPath: string,
      name: string
    ) => Promise<DriveResult<{ id: string; from: string; to: string }>>
    trash: (id: string) => Promise<DriveResult<object>>
    localPath: (id: string, name: string) => Promise<string>
    download: (id: string, name: string) => Promise<DriveResult<{ path: string }>>
    uploadLocal: (
      sourcePath: string,
      parentId: string | null
    ) => Promise<DriveResult<{ item: DriveItem; moved: { from: string; to: string }[] }>>
    onUpload: (callback: (event: DriveUploadEvent) => void) => () => void
  }
  github: {
    getStatus: () => Promise<GithubStatus>
    startLogin: () => Promise<GithubResult<GithubDeviceCode>>
    finishLogin: () => Promise<GithubResult<{ login: string | null }>>
    cancelLogin: () => Promise<void>
    disconnect: () => Promise<void>
    browse: (repo: string) => Promise<GithubResult<GithubBrowseResult>>
    listBranches: (
      id: string
    ) => Promise<GithubResult<{ branches: string[]; defaultBranch: string }>>
    openBranch: (id: string, branch: string) => Promise<GithubResult<{ link: GithubLinkView }>>
    createBranch: (id: string, name: string) => Promise<GithubResult<{ link: GithubLinkView }>>
    listLinks: () => Promise<GithubLinkView[]>
    listRepos: () => Promise<GithubResult<{ repos: { owner: string; repo: string }[] }>>
    addLink: (args: GithubAddArgs) => Promise<GithubResult<{ link: GithubLinkView }>>
    removeLink: (id: string) => Promise<void>
    onPushProgress: (callback: (p: { done: number; total: number }) => void) => () => void
    onAddProgress: (callback: (p: { done: number; total: number }) => void) => () => void
    commit: (id: string, message: string) => Promise<GithubResult<{ count: number }>>
    exportLink: (id: string) => Promise<GithubResult<{ folder: string }>>
    createRepo: (
      name: string,
      description: string
    ) => Promise<GithubResult<{ link: GithubLinkView }>>
    unlinkRepo: (id: string, saveLocal: boolean) => Promise<GithubResult<{ folders: string[] }>>
    deleteBranch: (id: string, saveLocal: boolean) => Promise<GithubResult<{ folders: string[] }>>
    deleteRepo: (id: string, saveLocal: boolean) => Promise<GithubResult<{ folders: string[] }>>
    countPulls: (id: string) => Promise<GithubResult<{ count: number }>>
    removeQueued: (id: string, time: string) => Promise<GithubResult<object>>
    push: (
      id: string
    ) => Promise<
      GithubResult<{ count: number; branch: string; defaultBranch: string; link: GithubLinkView }>
    >
    renameFile: (
      id: string,
      path: string,
      name: string
    ) => Promise<GithubResult<{ from: string; to: string; path: string }>>
    renameCopy: (
      localPath: string,
      name: string
    ) => Promise<GithubResult<{ from: string; to: string; path: string }>>
    deleteDir: (id: string, dir: string) => Promise<GithubResult<{ localPaths: string[] }>>
    deleteFile: (id: string, path: string) => Promise<GithubResult<{ localPath: string }>>
    listCommits: (id: string) => Promise<GithubResult<{ commits: GithubCommit[] }>>
    createEntry: (
      id: string,
      parent: string,
      name: string,
      kind: 'file' | 'dir'
    ) => Promise<GithubResult<{ localPath: string; path: string }>>
    rawInfo: (localPath: string) => Promise<{ rawBase: string; path: string } | null>
    imageProxyUrls: (
      urls: string[]
    ) => Promise<GithubResult<{ urls: Record<string, string | null> }>>
    onSaved: (callback: () => void) => () => void
  }
  cloud: {
    getStatus: () => Promise<CloudStatus>
    copy: (src: CopySource, dst: CopyTarget) => Promise<CopyResult>
    connectGoogle: (options?: { privateWindow?: boolean }) => Promise<CloudConnectResult>
    disconnectGoogle: () => Promise<void>
  }
  app: {
    getChangelog: () => Promise<ChangelogItem[] | null>
    getInfo: () => Promise<AppInfo>
  }
  update: {
    getStatus: () => Promise<UpdateStatus>
    install: () => Promise<void>
    onStatus: (callback: (status: UpdateStatus) => void) => () => void
  }
  window: {
    minimize: () => Promise<void>
    toggleMaximize: () => Promise<void>
    close: () => Promise<void>
    confirmClose: () => Promise<void>
    onCloseRequested: (callback: () => void) => () => void
    isMaximized: () => Promise<boolean>
    platform: () => Promise<NodeJS.Platform>
    onMaximizedChanged: (callback: (isMaximized: boolean) => void) => () => void
  }
  export: {
    pdf: (payload: {
      title: string
      html: string
      css: string
    }) => Promise<{ ok: boolean; canceled?: boolean; path?: string; error?: string }>
    pdfFile: (payload: {
      html: string
      css: string
      pdfDir: string
      relPath: string
    }) => Promise<{ ok: boolean; error?: string }>
  }
  props: {
    getAll: () => Promise<Record<string, Record<string, string>>>
    set: (filePath: string, props: Record<string, string> | null) => Promise<void>
  }
  remoteImage: {
    fetch: (url: string) => Promise<RemoteImageFetchResult>
  }
  code: {
    readFiles: (
      code: string,
      baseDir: string,
      lagn?: 'js' | 'py'
    ) => Promise<{ files: Record<string, string>; fileErrors: Record<string, string> }>
  }
  workspace: {
    getRootDir: () => Promise<string>
    getTree: () => Promise<TreeNode[]>
    readFile: (filePath: string) => Promise<string>
    readTextFile: (
      filePath: string
    ) => Promise<{ ok: true; content: string } | { ok: false; reason: 'binary' | 'tooLarge' }>
    saveNote: (args: SaveNoteArgs) => Promise<SaveNoteResult>
    createFolder: (dirPath: string, name: string) => Promise<string>
    createNote: (dirPath: string, name: string) => Promise<string>
    renameEntry: (oldPath: string, newName: string) => Promise<string>
    moveEntry: (sourcePath: string, targetDirPath: string) => Promise<string>
    trash: (targetPath: string) => Promise<string>
    restoreTrash: (id: string) => Promise<string>
    emptyTrash: () => Promise<void>
    openTrash: () => Promise<string>
    reveal: (targetPath: string) => Promise<void>
    openInDefaultApp: (targetPath: string) => Promise<string>
    copyPath: (targetPath: string, relative: boolean) => Promise<void>
    findBacklinks: (mdPath: string) => Promise<Backlink[]>
    findBacklinkContexts: (mdPath: string) => Promise<BacklinkWithContext[]>
    saveAttachment: (
      noteDirPath: string,
      kind: 'img' | 'files',
      fileName: string,
      data: ArrayBuffer
    ) => Promise<string>
    search: (query: SearchQuery) => Promise<SearchResult[]>
    pickExportDestination: () => Promise<string | null>
    hasRootMainNote: () => Promise<boolean>
    checkExportLinks: (folderPath: string) => Promise<BrokenLink[]>
    exportFolder: (opts: ExportOptions) => Promise<ExportResult>
    listPdfNotes: (folderPath: string) => Promise<PdfNote[]>
    openPath: (targetPath: string) => Promise<string>
    prepareExport: (
      parentDir: string,
      name: string,
      md: boolean,
      pdf: boolean
    ) => Promise<PrepareResult>
    listRecoverable: () => Promise<RecoverableItem[]>
    applyRecovery: (tmpPath: string, targetPath: string) => Promise<void>
    discardRecovery: (tmpPath: string) => Promise<void>
    listHistory: (filePath: string) => Promise<HistoryEntry[]>
    readHistory: (filePath: string, id: number) => Promise<string>
    getHistoryDir: () => Promise<string>
    pickFolder: (defaultPath?: string) => Promise<string | null>
    setHistoryDir: (
      dir: string | null
    ) => Promise<{ ok: true; path: string } | { ok: false; error: string }>
    onTreeChanged: (callback: (tree: TreeNode[]) => void) => () => void
    onFileChanged: (callback: (filePath: string) => void) => () => void
    onExternalNameSanitized: (callback: (oldPath: string, newPath: string) => void) => () => void
    onFileExternallyRemoved: (callback: (filePath: string) => void) => () => void
  }
}

declare global {
  interface Window {
    electron: ElectronAPI
    api: MdeskApi
  }
}
