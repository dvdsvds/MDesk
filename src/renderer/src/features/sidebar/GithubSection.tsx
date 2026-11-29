import { useCallback, useEffect, useState } from 'react'
import type { GithubCommit, GithubLinkView } from '../../../../preload/index.d'
import { ContextMenu, type ContextMenuItem } from '../../components/ContextMenu'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { FileTypeIcon } from '../../components/FileTypeIcon'
import { Collapse } from '../../components/Collapse'
import { useToastStore } from '../../stores/toastStore'
import { useSettingsStore } from '@renderer/stores/settingsStore'
import { GITHUB_CHANGED, notifyGithubChanged } from '@renderer/utils/cloudEvents'
import TrashIcon from '../../icons/ctx-trash.svg?react'
import NewFileIcon from '../../icons/new-file.svg?react'
import NewFolderIcon from '../../icons/new-folder.svg?react'
import { Dropdown, type DropdownItem } from '../../components/Dropdown'
import { copyMenuItem } from './copyMenu'
import { GithubReleaseDialog, UnlinkIcon } from './GithubReleaseDialog'
import { InlineNameInput } from './InlineInputs'
import RenameIcon from '../../icons/ctx-rename.svg?react'
import { GithubPickDialog } from './GithubPickDialog'

const ROW_BASE =
  'flex h-[30px] w-full items-center gap-1.5 rounded-md pr-2.5 text-left text-[13px] text-text transition-colors hover:bg-bg-mute/60 focus:outline-none'

function Chevron({ open }: { open: boolean }): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      className={`shrink-0 text-text-tertiary transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
    >
      <path
        d="M6 3.5L10.5 8L6 12.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function PlusIcon(): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function RepoIcon(): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className="shrink-0 text-text-secondary"
    >
      <path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z" />
      <path d="M8 20V8h12" />
    </svg>
  )
}

function BranchIcon(): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      className="shrink-0 text-text-secondary"
    >
      <circle cx="6" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="7" r="2" />
      <path d="M6 7v10M18 9c0 5-12 3-12 8" />
    </svg>
  )
}

type LinkFile = GithubLinkView['files'][number]

const MIN_PANEL = 200
const MIN_TREE = 260

interface DirNode {
  name: string
  path: string
  dirs: DirNode[]
  files: LinkFile[]
}

/** 저장소 안 경로로 폴더 트리를 만든다. md 파일이 없는 폴더가 하나씩 이어지면 a/b처럼 한 줄로 합친다 */
function buildTree(files: LinkFile[], dirs: string[] = [], keep = ''): DirNode {
  const root: DirNode = { name: '', path: '', dirs: [], files: [] }
  const dirOf = (parts: string[]): DirNode => {
    let node = root
    for (const part of parts) {
      const path = node.path ? `${node.path}/${part}` : part
      let next = node.dirs.find((d) => d.name === part)
      if (!next) {
        next = { name: part, path, dirs: [], files: [] }
        node.dirs.push(next)
      }
      node = next
    }
    return node
  }
  for (const dir of dirs) dirOf(dir.split('/'))
  for (const file of files) dirOf(file.path.split('/').slice(0, -1)).files.push(file)
  const sort = (n: DirNode): void => {
    n.dirs.sort((a, b) => a.name.localeCompare(b.name))
    n.files.sort((a, b) => a.path.localeCompare(b.path))
    n.dirs.forEach(sort)
  }
  const compact = (n: DirNode): void => {
    n.dirs = n.dirs.map((d) => {
      let dir = d
      while (
        dir.path !== keep &&
        dir.files.length === 0 &&
        dir.dirs.length === 1 &&
        dir.dirs[0].files.length === 0
      ) {
        const child = dir.dirs[0]
        dir = { ...child, name: `${dir.name}/${child.name}` }
      }
      compact(dir)
      return dir
    })
  }
  sort(root)
  compact(root)
  return root
}

/** 커밋 시각을 오늘, 어제, 날짜로 표시 */
function commitDay(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const start = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((start(new Date()) - start(d)) / 86400000)
  if (diff === 0) return '오늘'
  if (diff === 1) return '어제'
  return `${d.getMonth() + 1}월 ${d.getDate()}일`
}

interface Props {
  onOpenFile: (filePath: string) => void
  onEntryDeleted: (path: string) => void
  onEntryRenamed: (oldPath: string, newPath: string) => void
  onBeforeSwitch: () => Promise<void>
  activeFilePath: string | null
  dirtyFilePaths: string[]
}

/** 사이드바 GitHub 화면: 저장소, 브랜치, 파일, 변경 사항, 커밋 기록 */
export function GithubSection({
  onOpenFile,
  onEntryDeleted,
  onEntryRenamed,
  onBeforeSwitch,
  activeFilePath,
  dirtyFilePaths
}: Props): React.JSX.Element {
  const pushToast = useToastStore((s) => s.push)
  const selectedId = useSettingsStore((s) => s.githubLinkId)
  const setSelectedId = useSettingsStore((s) => s.setGithubLinkId)
  const [connected, setConnected] = useState<boolean | null>(null)
  const [account, setAccount] = useState<string | null>(null)
  const [avatar, setAvatar] = useState<string | null>(null)
  const [links, setLinks] = useState<GithubLinkView[]>([])
  const [userCode, setUserCode] = useState<string | null>(null)
  const [openDirs, setOpenDirs] = useState<Set<string>>(new Set())
  const [picking, setPicking] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null)
  const [creating, setCreating] = useState<{ dir: string; kind: 'file' | 'dir' } | null>(null)
  const [newName, setNewName] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [commits, setCommits] = useState<GithubCommit[] | null>(null)
  const [commitsError, setCommitsError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<LinkFile | null>(null)
  const [deletingDir, setDeletingDir] = useState<DirNode | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [branches, setBranches] = useState<string[]>([])
  const [branchBusy, setBranchBusy] = useState(false)
  const [newBranch, setNewBranch] = useState<string | null>(null)
  const [defaultBranch, setDefaultBranch] = useState<string | null>(null)
  const [pushing, setPushing] = useState(false)
  const [pushProgress, setPushProgress] = useState<{ done: number; total: number } | null>(null)

  useEffect(() => window.api.github.onPushProgress(setPushProgress), [])
  const [prCount, setPrCount] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [gone, setGone] = useState(false)
  const [releasing, setReleasing] = useState<'unlink' | 'delete' | 'branch' | null>(null)
  const panelHeight = useSettingsStore((s) => s.githubPanelHeight)
  const setPanelHeight = useSettingsStore((s) => s.setGithubPanelHeight)

  /** 변경 사항 영역의 위쪽 경계를 끌어 높이를 바꾼다 */
  const startResize = (e: React.PointerEvent<HTMLDivElement>): void => {
    e.preventDefault()
    const panel = e.currentTarget.parentElement
    const column = panel?.parentElement
    if (!panel || !column) return
    const startY = e.clientY
    const startH = panel.getBoundingClientRect().height
    const max = Math.max(MIN_PANEL, column.getBoundingClientRect().height - MIN_TREE)
    const onMove = (ev: PointerEvent): void => {
      setPanelHeight(Math.round(Math.min(max, Math.max(MIN_PANEL, startH - (ev.clientY - startY)))))
    }
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.style.cursor = ''
    }
    document.body.style.cursor = 'row-resize'
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const link = links.find((l) => l.id === selectedId) ?? links[0] ?? null
  const linkId = link?.id ?? null

  const reload = useCallback(async (): Promise<void> => {
    const [status, list] = await Promise.all([
      window.api.github.getStatus(),
      window.api.github.listLinks()
    ])
    setConnected(status.connected)
    setAccount(status.login)
    setAvatar(status.avatar)
    setLinks(list)
  }, [])

  const loadCommits = useCallback(async (id: string): Promise<void> => {
    const result = await window.api.github.listCommits(id)
    setCommits(result.ok ? result.commits : [])
    setCommitsError(result.ok ? null : result.error)
  }, [])

  useEffect(() => {
    let alive = true
    const run = (): void => {
      void Promise.all([window.api.github.getStatus(), window.api.github.listLinks()]).then(
        ([status, list]) => {
          if (!alive) return
          setConnected(status.connected)
          setAccount(status.login)
          setAvatar(status.avatar)
          setLinks(list)
        }
      )
    }
    run()
    window.addEventListener(GITHUB_CHANGED, run)
    const off = window.api.github.onSaved(run)
    return () => {
      alive = false
      window.removeEventListener(GITHUB_CHANGED, run)
      off()
    }
  }, [])

  useEffect(() => {
    if (!linkId || !connected) return
    let alive = true
    void window.api.github.countPulls(linkId).then((result) => {
      if (alive) setPrCount(result.ok ? result.count : 0)
    })
    void window.api.github.listBranches(linkId).then((result) => {
      if (!alive) return
      setBranches(result.ok ? result.branches : [])
      setDefaultBranch(result.ok ? result.defaultBranch : null)
    })
    void window.api.github.listCommits(linkId).then((result) => {
      if (!alive) return
      setGone(!result.ok && result.gone === true)
      if (!result.ok && result.removed) {
        pushToast({ kind: 'info', message: result.error })
        setSelectedId(null)
        setCommits(null)
        setCommitsError(null)
        notifyGithubChanged()
        return
      }
      setCommits(result.ok ? result.commits : [])
      setCommitsError(result.ok ? null : result.error)
    })
    return () => {
      alive = false
    }
  }, [linkId, connected, refreshKey, pushToast, setSelectedId])

  const login = async (): Promise<void> => {
    const started = await window.api.github.startLogin()
    if (!started.ok) {
      pushToast({ kind: 'info', message: started.error })
      return
    }
    setUserCode(started.userCode)
    const result = await window.api.github.finishLogin()
    setUserCode(null)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    notifyGithubChanged()
  }

  const cancelLogin = (): void => {
    void window.api.github.cancelLogin()
    setUserCode(null)
  }

  /** 저장소 연결을 브랜치 사본까지 모두 지운다 */
  /** 같은 저장소의 브랜치 사본 중 올리지 않은 변경이나 쌓인 커밋이 있는지 */
  const hasWork = (target: GithubLinkView): boolean =>
    links
      .filter((l) => l.owner === target.owner && l.repo === target.repo)
      .some((l) => l.queued.length > 0 || l.files.some((f) => f.changed || f.added || f.deleted))

  /** Repository 해제(연결만 끊기) 또는 제거(GitHub에서 삭제) */
  const release = async (
    mode: 'unlink' | 'delete' | 'branch',
    saveLocal: boolean
  ): Promise<void> => {
    if (!link) return
    if (mode === 'branch') {
      await onBeforeSwitch()
      const result = await window.api.github.deleteBranch(link.id, saveLocal)
      if (!result.ok) {
        pushToast({ kind: 'info', message: result.error })
        return
      }
      setReleasing(null)
      const target = defaultBranch ?? 'main'
      const other = links.find(
        (l) => l.owner === link.owner && l.repo === link.repo && l.branch === target
      )
      if (other) setSelectedId(other.id)
      else {
        const browse = await window.api.github.browse(`${link.owner}/${link.repo}`)
        if (browse.ok) {
          const added = await window.api.github.addLink({
            owner: browse.owner,
            repo: browse.repo,
            branch: browse.branch,
            dir: '',
            files: browse.files
          })
          if (added.ok) setSelectedId(added.link.id)
        }
      }
      const saved = result.folders.map((f) => f.split(/[\\/]/).pop()).join(', ')
      pushToast({
        kind: 'info',
        message: saved
          ? `내 컴퓨터의 ${saved} 폴더에 저장했습니다.`
          : `${link.branch} 브랜치를 삭제했습니다.`
      })
      await reload()
      return
    }
    const result =
      mode === 'delete'
        ? await window.api.github.deleteRepo(link.id, saveLocal)
        : await window.api.github.unlinkRepo(link.id, saveLocal)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    setReleasing(null)
    setGone(false)
    setSelectedId(null)
    const saved = result.folders.map((f) => f.split(/[\\/]/).pop()).join(', ')
    pushToast({
      kind: 'info',
      message: saved
        ? `내 컴퓨터의 ${saved} 폴더에 저장했습니다.`
        : mode === 'delete'
          ? `${link.repo}을 제거했습니다.`
          : `${link.repo}을 해제했습니다.`
    })
    await reload()
  }

  const refresh = async (): Promise<void> => {
    setRefreshKey((k) => k + 1)
    await reload()
  }

  /** 브랜치를 바꾼다. 처음 여는 브랜치는 파일을 받아 온다 */
  const switchBranch = async (branch: string, create = false): Promise<void> => {
    if (!link || branchBusy) return
    if (!create && branch === link.branch) return
    const openPath = link.files.find((f) => f.localPath === activeFilePath)?.path ?? null
    await onBeforeSwitch()
    setBranchBusy(true)
    const result = create
      ? await window.api.github.createBranch(link.id, branch)
      : await window.api.github.openBranch(link.id, branch)
    setBranchBusy(false)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    setSelectedId(result.link.id)
    await reload()
    const reopen = openPath ? result.link.files.find((f) => f.path === openPath) : null
    if (reopen) onOpenFile(reopen.localPath)
  }

  const startCreate = (dir: string, kind: 'file' | 'dir'): void => {
    setNewName('')
    if (link && dir) {
      setOpenDirs((prev) => {
        const next = new Set(prev)
        const parts = dir.split('/')
        parts.forEach((_, i) => next.add(`${link.id}/${parts.slice(0, i + 1).join('/')}`))
        return next
      })
    }
    setCreating({ dir, kind })
  }

  const create = async (): Promise<void> => {
    const target = creating
    const name = newName.trim()
    setCreating(null)
    if (!target || !name || !link) return
    const result = await window.api.github.createEntry(link.id, target.dir, name, target.kind)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    await reload()
    if (target.kind === 'file') onOpenFile(result.localPath)
    else setOpenDirs((prev) => new Set(prev).add(`${link.id}/${result.path}`))
  }

  const pending = link ? link.files.filter((f) => f.changed || f.added || f.deleted) : []

  const confirmDelete = async (): Promise<void> => {
    const target = deleting
    setDeleting(null)
    if (!target || !link) return
    const result = await window.api.github.deleteFile(link.id, target.path)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    onEntryDeleted(result.localPath)
    await reload()
  }

  const confirmDeleteDir = async (): Promise<void> => {
    const target = deletingDir
    setDeletingDir(null)
    if (!target || !link) return
    const result = await window.api.github.deleteDir(link.id, target.path)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    for (const p of result.localPaths) onEntryDeleted(p)
    await reload()
  }

  const commit = async (): Promise<void> => {
    if (!link || busy) return
    const text = message.trim()
    if (pending.length === 0) {
      pushToast({ kind: 'info', message: '수정한 파일이 없습니다.' })
      return
    }
    if (!text) {
      pushToast({ kind: 'info', message: '커밋 메시지를 입력하십시오.' })
      return
    }
    if (link.files.some((f) => dirtyFilePaths.includes(f.localPath))) {
      pushToast({ kind: 'info', message: '저장하지 않은 파일이 있어 커밋할 수 없습니다.' })
      return
    }
    setBusy(true)
    const result = await window.api.github.commit(link.id, text)
    setBusy(false)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    setMessage('')
    pushToast({ kind: 'info', message: '커밋했습니다. Push하면 GitHub에 올라갑니다.' })
    await reload()
  }

  const pushPercent = pushProgress ? (pushProgress.done / Math.max(1, pushProgress.total)) * 100 : 4

  /** Push하지 않은 커밋을 취소한다. 그 커밋의 수정은 다시 변경 사항으로 돌아온다 */
  const removeQueued = async (time: string): Promise<void> => {
    if (!link) return
    const result = await window.api.github.removeQueued(link.id, time)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    await reload()
  }

  /** 쌓인 커밋을 지금 브랜치에 Push한다 */
  const push = async (): Promise<void> => {
    if (!link || pushing) return
    setPushing(true)
    setPushProgress(null)
    const result = await window.api.github.push(link.id)
    setPushing(false)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    setDefaultBranch(result.defaultBranch)
    setSelectedId(result.link.id)
    pushToast({ kind: 'info', message: `${result.branch} 브랜치에 Push했습니다.` })
    await reload()
    await loadCommits(result.link.id)
    const pulls = await window.api.github.countPulls(result.link.id)
    setPrCount(pulls.ok ? pulls.count : 0)
  }

  const openPullRequest = (): void => {
    if (!link || !defaultBranch) return
    const enc = (b: string): string => b.split('/').map(encodeURIComponent).join('/')
    window.open(
      `https://github.com/${link.owner}/${link.repo}/compare/${enc(defaultBranch)}...${enc(link.branch)}?expand=1`,
      '_blank'
    )
  }

  const createItems = (dir: string): ContextMenuItem[] => [
    {
      label: '새 파일',
      icon: <NewFileIcon width={15} height={15} />,
      onClick: () => startCreate(dir, 'file')
    },
    {
      label: '새 폴더',
      icon: <NewFolderIcon width={15} height={15} />,
      onClick: () => startCreate(dir, 'dir')
    }
  ]

  const repoItems = (): DropdownItem[] => [
    ...links
      .filter((l, i) => links.findIndex((x) => x.owner === l.owner && x.repo === l.repo) === i)
      .map((l) => ({
        key: `${l.owner}/${l.repo}`,
        label: `${l.owner} / ${l.repo}`,
        checked: l.owner === link?.owner && l.repo === link?.repo,
        onClick: () => {
          if (l.owner !== link?.owner || l.repo !== link?.repo) setSelectedId(l.id)
        }
      })),
    {
      key: 'add',
      label: 'Repository',
      icon: <PlusIcon />,
      sepBefore: links.length > 0,
      onClick: () => setPicking(true)
    },
    ...(link
      ? [
          {
            key: 'unlink',
            label: 'Repository 해제',
            icon: <UnlinkIcon />,
            sepBefore: true,
            onClick: () => setReleasing('unlink')
          },
          {
            key: 'delete',
            label: 'Repository 제거',
            icon: <TrashIcon width={15} height={15} />,
            danger: true,
            onClick: () => setReleasing('delete')
          }
        ]
      : [])
  ]

  /** 폴더를 펼치면 md 파일이 나올 때까지 그 아래 폴더도 함께 펼친다 */
  const toggleDir = (dir: DirNode): void => {
    if (!link) return
    const key = `${link.id}/${dir.path}`
    setOpenDirs((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
        return next
      }
      const openDown = (node: DirNode): void => {
        next.add(`${link.id}/${node.path}`)
        if (node.files.length === 0) node.dirs.forEach(openDown)
      }
      openDown(dir)
      return next
    })
  }

  const commitRename = async (file: LinkFile, value: string): Promise<void> => {
    setRenaming(null)
    if (!link || !value.trim()) return
    const result = await window.api.github.renameFile(link.id, file.path, value)
    if (!result.ok) {
      pushToast({ kind: 'info', message: result.error })
      return
    }
    if (result.from !== result.to) onEntryRenamed(result.from, result.to)
    await reload()
  }

  const fileItems = (file: LinkFile): ContextMenuItem[] =>
    link
      ? [
          {
            label: '이름 변경',
            icon: <RenameIcon width={16} height={16} />,
            onClick: () => setRenaming(file.path)
          },
          copyMenuItem(
            { kind: 'github', linkId: link.id, path: file.path },
            file.path.split('/').pop() ?? file.path
          )
        ]
      : []

  const renderFile = (file: LinkFile, depth: number): React.JSX.Element => {
    const name =
      file.path
        .split('/')
        .pop()
        ?.replace(/\.(md|markdown)$/i, '') ?? file.path
    const active = activeFilePath === file.localPath
    if (renaming === file.path) {
      return (
        <div
          key={file.path}
          className="flex h-[30px] w-full items-center gap-1.5 pr-2"
          style={{ paddingLeft: 6 + depth * 16 }}
        >
          <span className="w-3.5 shrink-0" />
          <FileTypeIcon name={file.path} kind="file" />
          <InlineNameInput
            initialValue={name}
            onCommit={(v) => void commitRename(file, v)}
            onCancel={() => setRenaming(null)}
            paddingLeft={0}
            inline
          />
        </div>
      )
    }
    return (
      <div key={file.path} className="group/file relative">
        <button
          type="button"
          onClick={() => onOpenFile(file.localPath)}
          aria-current={active ? 'true' : undefined}
          onContextMenu={(e) => {
            e.preventDefault()
            setMenu({ x: e.clientX, y: e.clientY, items: fileItems(file) })
          }}
          className={`${ROW_BASE} !pr-[52px] ${active ? '!bg-bg-mute font-medium' : ''}`}
          style={{ paddingLeft: 6 + depth * 16 }}
          title={file.path}
        >
          <span className="w-3.5 shrink-0" />
          <FileTypeIcon name={file.path} kind="file" />
          <span className="truncate">{name}</span>
          {file.added ? (
            <span className="ml-auto shrink-0 text-[11px] font-normal text-[var(--t-green,#3fb950)]">
              New
            </span>
          ) : file.changed ? (
            <span className="ml-auto shrink-0 text-[11px] font-normal text-[var(--t-yellow,#d29922)]">
              Modified
            </span>
          ) : null}
        </button>
        <button
          type="button"
          aria-label={`${name} 메뉴`}
          title="메뉴"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setMenu({ x: r.left, y: r.bottom + 4, items: fileItems(file) })
          }}
          className="absolute right-[26px] top-1/2 flex h-[22px] w-[22px] -translate-y-1/2 items-center justify-center rounded-[5px] text-text-tertiary outline-none hover:bg-bg-mute hover:text-text"
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="3.5" cy="8" r="1.3" />
            <circle cx="8" cy="8" r="1.3" />
            <circle cx="12.5" cy="8" r="1.3" />
          </svg>
        </button>
        <button
          type="button"
          aria-label={`${name} 삭제`}
          title="삭제"
          onClick={() => setDeleting(file)}
          className="absolute right-1 top-1/2 flex h-[22px] w-[22px] -translate-y-1/2 items-center justify-center rounded-[5px] text-text-tertiary outline-none hover:bg-bg-mute hover:text-[var(--t-red,#f85149)]"
        >
          <TrashIcon width={14} height={14} />
        </button>
      </div>
    )
  }

  const renderCreate = (dir: string, depth: number): React.ReactNode => {
    if (!creating || creating.dir !== dir) return null
    return (
      <form
        className="py-1 pr-1"
        style={{ paddingLeft: 6 + depth * 16 }}
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <input
          autoFocus
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setCreating(null)
          }}
          onBlur={() => void create()}
          placeholder={creating.kind === 'file' ? '파일 이름' : '폴더 이름'}
          className="h-7 w-full rounded-md border border-accent/60 bg-bg px-2 text-[12.5px] text-text outline-none"
        />
      </form>
    )
  }

  const dirItems = (dir: DirNode): ContextMenuItem[] => [
    ...createItems(dir.path),
    {
      label: '삭제',
      icon: <TrashIcon width={15} height={15} />,
      danger: true,
      sepBefore: true,
      onClick: () => setDeletingDir(dir)
    }
  ]

  const renderDir = (node: DirNode, depth: number): React.ReactNode => (
    <>
      {renderCreate(node.path, depth)}
      {node.dirs.map((dir) => {
        const key = `${link?.id}/${dir.path}`
        const isOpen = openDirs.has(key)
        return (
          <div key={key}>
            <div className="relative">
              <button
                type="button"
                onClick={() => toggleDir(dir)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  setMenu({ x: e.clientX, y: e.clientY, items: dirItems(dir) })
                }}
                className={`${ROW_BASE} !pr-8`}
                style={{ paddingLeft: 6 + depth * 16 }}
              >
                <Chevron open={isOpen} />
                <FileTypeIcon name={dir.name} kind="folder" open={isOpen} />
                <span className="truncate">{dir.name}</span>
              </button>
              <button
                type="button"
                aria-label={`${dir.name} 메뉴`}
                title="메뉴"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect()
                  setMenu({ x: r.left, y: r.bottom + 4, items: dirItems(dir) })
                }}
                className="absolute right-1 top-1/2 flex h-[22px] w-[22px] -translate-y-1/2 items-center justify-center rounded-[5px] text-text-tertiary outline-none hover:bg-bg-mute hover:text-text"
              >
                <svg
                  aria-hidden="true"
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                >
                  <circle cx="3.5" cy="8" r="1.3" />
                  <circle cx="8" cy="8" r="1.3" />
                  <circle cx="12.5" cy="8" r="1.3" />
                </svg>
              </button>
            </div>
            <Collapse open={isOpen}>{renderDir(dir, depth + 1)}</Collapse>
          </div>
        )
      })}
      {node.files.map((file) => renderFile(file, depth))}
    </>
  )

  if (userCode) {
    return (
      <div className="flex min-h-0 flex-1 flex-col px-4 py-2 text-[12.5px] text-text-tertiary">
        브라우저에 열린 GitHub 페이지에 아래 코드를 입력하십시오.
        <div className="mt-2.5 flex items-center gap-1.5">
          <span className="flex h-8 flex-1 select-all items-center justify-center rounded-lg bg-bg-mute font-mono text-[14px] font-semibold tracking-[0.12em] text-text">
            {userCode}
          </span>
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(userCode)}
            className="h-8 rounded-lg bg-bg-mute px-2.5 text-[12.5px] text-text-secondary outline-none hover:text-text"
          >
            복사
          </button>
        </div>
        <button
          type="button"
          onClick={cancelLogin}
          className="mt-1.5 flex h-8 w-full items-center justify-center rounded-lg text-[12.5px] text-text-secondary outline-none hover:bg-bg-mute hover:text-text"
        >
          취소
        </button>
      </div>
    )
  }

  if (connected === null) return <div className="min-h-0 flex-1" />

  if (!connected) {
    return (
      <div className="flex min-h-0 flex-1 flex-col px-4 py-2 text-[12.5px] text-text-tertiary">
        GitHub 연결을 위해 로그인이 필요합니다.
        <button
          type="button"
          onClick={() => void login()}
          className="mt-2.5 flex h-8 w-full items-center justify-center rounded-lg bg-accent-soft text-[13px] font-medium text-accent outline-none hover:brightness-110"
        >
          로그인
        </button>
      </div>
    )
  }

  const tree = link
    ? buildTree(
        link.files.filter((f) => !f.deleted),
        link.dirs,
        creating?.dir ?? ''
      )
    : null

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-1.5 px-2.5 pb-2">
        {account && (
          <a
            href={`https://github.com/${account}`}
            target="_blank"
            rel="noreferrer"
            title="GitHub 프로필 열기"
            className="flex h-7 items-center gap-2 rounded-md px-1.5 text-[12px] text-text-secondary outline-none transition-colors hover:bg-bg-mute/60 hover:text-text"
          >
            {avatar ? (
              <img src={avatar} alt="" className="h-[18px] w-[18px] shrink-0 rounded-full" />
            ) : (
              <span className="h-[18px] w-[18px] shrink-0 rounded-full bg-bg-mute" />
            )}
            <span className="truncate">{account}</span>
          </a>
        )}
        <div className="relative z-30 flex gap-1.5">
          <Dropdown
            icon={<RepoIcon />}
            label={link ? `${link.owner} / ${link.repo}` : 'Repository'}
            items={repoItems()}
            className="min-w-0 flex-1"
          />
          {link && (
            <button
              type="button"
              aria-label={
                prCount > 0 ? `열린 Pull Request ${prCount}개 보기` : 'GitHub에서 저장소 열기'
              }
              title={prCount > 0 ? '열린 Pull Request 보기' : 'GitHub에서 저장소 열기'}
              onClick={() =>
                window.open(
                  `https://github.com/${link.owner}/${link.repo}${prCount > 0 ? '/pulls' : ''}`,
                  '_blank'
                )
              }
              className={`box-border flex h-8 min-w-8 shrink-0 items-center justify-center rounded-lg border px-1.5 outline-none transition-colors ${
                prCount > 0
                  ? 'border-accent bg-accent text-[12.5px] font-semibold text-white hover:brightness-110'
                  : 'border-border bg-bg text-text-secondary hover:border-border-strong hover:text-text'
              }`}
            >
              {prCount > 0 ? (
                prCount > 99 ? (
                  '99+'
                ) : (
                  prCount
                )
              ) : (
                <svg
                  aria-hidden="true"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M7 17L17 7M8 7h9v9" />
                </svg>
              )}
            </button>
          )}
        </div>
        {link && (
          <Dropdown
            icon={<BranchIcon />}
            label={branchBusy ? '불러오는 중…' : link.branch}
            className="z-20"
            items={[
              ...(branches.length ? branches : [link.branch]).map((b) => ({
                key: b,
                label: b,
                checked: b === link.branch,
                onClick: () => void switchBranch(b)
              })),
              {
                key: 'new-branch',
                label: 'Branch',
                icon: <PlusIcon />,
                sepBefore: true,
                onClick: () => setNewBranch('')
              },
              ...(defaultBranch && link.branch !== defaultBranch
                ? [
                    {
                      key: 'delete-branch',
                      label: '브랜치 삭제',
                      icon: <TrashIcon width={15} height={15} />,
                      danger: true,
                      onClick: () => setReleasing('branch')
                    }
                  ]
                : [])
            ]}
          />
        )}
        {link && newBranch !== null && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const name = newBranch.trim()
              setNewBranch(null)
              if (name) void switchBranch(name, true)
            }}
          >
            <input
              autoFocus
              value={newBranch}
              onChange={(e) => setNewBranch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setNewBranch(null)
              }}
              onBlur={() => setNewBranch(null)}
              placeholder="새 브랜치 이름"
              aria-label="새 브랜치 이름"
              className="box-border h-8 w-full rounded-lg border border-accent/60 bg-bg px-2.5 text-[13px] text-text outline-none"
            />
          </form>
        )}
      </div>

      {link && tree && (
        <>
          <div className="flex min-h-0 flex-1 flex-col border-t border-border">
            {gone && (
              <div className="mx-2.5 mt-2 flex flex-col gap-2 rounded-lg border border-danger/40 bg-danger/10 p-2.5 text-[12.5px] text-text">
                GitHub에서 저장소를 찾지 못했습니다. 올리지 않은 변경이 있습니다.
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => void release('unlink', true)}
                    className="h-7 flex-1 rounded-md bg-accent-soft text-[12px] font-semibold text-accent outline-none hover:brightness-110"
                  >
                    내 컴퓨터에 저장
                  </button>
                  <button
                    type="button"
                    onClick={() => setReleasing('unlink')}
                    className="h-7 flex-1 rounded-md bg-bg-mute text-[12px] text-text-secondary outline-none hover:text-text"
                  >
                    해제
                  </button>
                </div>
              </div>
            )}
            <div className="flex h-9 shrink-0 items-center justify-between pl-3 pr-2">
              <span className="truncate text-[11px] font-medium tracking-wide text-text-tertiary">
                {link.repo}
              </span>
              <span className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => void refresh()}
                  aria-label="새로고침"
                  title="새로고침"
                  className="flex h-[22px] w-[22px] items-center justify-center rounded-[5px] text-text-tertiary outline-none hover:bg-bg-mute hover:text-text"
                >
                  <span className="text-[14px] leading-none">↻</span>
                </button>
                <button
                  type="button"
                  aria-label="파일 메뉴"
                  title="메뉴"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    setMenu({ x: r.left, y: r.bottom + 4, items: createItems('') })
                  }}
                  className="mr-1 flex h-[22px] w-[22px] items-center justify-center rounded-[5px] text-text-tertiary outline-none hover:bg-bg-mute hover:text-text"
                >
                  <svg
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="currentColor"
                  >
                    <circle cx="3.5" cy="8" r="1.3" />
                    <circle cx="8" cy="8" r="1.3" />
                    <circle cx="12.5" cy="8" r="1.3" />
                  </svg>
                </button>
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-2 pb-2">
              {renderDir(tree, 0)}
              {link.files.length === 0 && link.dirs.length === 0 && !creating && (
                <div className="px-2 py-1 text-[12.5px] text-text-tertiary">파일이 없습니다</div>
              )}
            </div>
          </div>

          <div
            className="relative flex shrink-0 flex-col border-t border-border"
            style={{ height: panelHeight }}
          >
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="변경 사항 크기 조절"
              onPointerDown={startResize}
              className="absolute inset-x-0 -top-[3px] z-10 h-[6px] cursor-row-resize"
            />
            <div className="flex shrink-0 flex-col gap-2 px-3 pb-3 pt-2.5">
              <span className="text-[11px] font-medium tracking-wide text-text-tertiary">
                변경 사항
              </span>
              {pending.length > 0 ? (
                <div className="flex max-h-[120px] flex-col gap-0.5 overflow-auto text-[12.5px]">
                  {pending.map((f) => (
                    <button
                      key={f.path}
                      type="button"
                      disabled={f.deleted}
                      onClick={() => onOpenFile(f.localPath)}
                      title={f.path}
                      className="flex h-6 items-center gap-2 rounded px-0.5 text-left outline-none hover:bg-bg-mute/60"
                    >
                      <span
                        className={`w-3.5 shrink-0 text-[11px] font-bold ${
                          f.deleted
                            ? 'text-[var(--t-red,#f85149)]'
                            : f.added
                              ? 'text-[var(--t-green,#3fb950)]'
                              : 'text-[var(--t-yellow,#d29922)]'
                        }`}
                      >
                        {f.deleted ? 'D' : f.added ? 'A' : 'M'}
                      </span>
                      <span
                        className={`truncate ${f.deleted ? 'text-text-tertiary line-through' : 'text-text'}`}
                      >
                        {f.path}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-[12.5px] text-text-secondary">변경 사항이 없습니다</span>
              )}
              <textarea
                aria-label="Commit message"
                value={message}
                disabled={busy}
                rows={3}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.ctrlKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void commit()
                  }
                }}
                placeholder="Commit message"
                title="Ctrl+Enter로 커밋"
                className="thin-scroll resize-none rounded-md border border-border bg-bg px-2.5 py-1.5 text-[12.5px] leading-[18px] text-text outline-none focus:border-accent/60"
              />
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void commit()}
                  className="h-[30px] flex-1 rounded-md bg-accent-soft text-[12.5px] font-semibold text-accent outline-none hover:brightness-110 disabled:opacity-50"
                >
                  Commit
                </button>
                {pushing ? (
                  <div
                    role="progressbar"
                    aria-label="Pushing.."
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(pushPercent)}
                    className="relative flex h-[30px] flex-1 items-center justify-center overflow-hidden rounded-md bg-accent-soft text-[12.5px] font-semibold text-accent"
                  >
                    <div
                      className="absolute inset-y-0 left-0 bg-accent/30 transition-[width] duration-200 ease-out"
                      style={{ width: `${pushPercent}%` }}
                    />
                    <span className="relative">Pushing..</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={link.queued.length === 0}
                    onClick={() => void push()}
                    className="flex h-[30px] flex-1 items-center justify-center gap-1.5 rounded-md border border-border text-[12.5px] text-text-secondary outline-none hover:border-border-strong hover:text-text disabled:opacity-50"
                  >
                    Push
                  </button>
                )}
              </div>
              {defaultBranch && link.branch !== defaultBranch && (
                <button
                  type="button"
                  onClick={openPullRequest}
                  className="h-[30px] rounded-md border border-border text-[12.5px] text-text-secondary outline-none hover:border-border-strong hover:text-text"
                >
                  Pull Request
                </button>
              )}
            </div>

            <div className="flex min-h-0 flex-1 flex-col border-t border-border px-3 pb-2 pt-2.5">
              <span className="mb-1 text-[11px] font-medium tracking-wide text-text-tertiary">
                Commits
              </span>
              <div className="min-h-0 overflow-auto">
                {commitsError ? (
                  <span className="text-[12.5px] text-text-tertiary">{commitsError}</span>
                ) : commits === null ? null : commits.length === 0 && link.queued.length === 0 ? (
                  <span className="text-[12.5px] text-text-tertiary">커밋이 없습니다</span>
                ) : (
                  [...link.queued].reverse().map((q) => (
                    <div
                      key={q.time}
                      title={q.message}
                      className="flex items-start gap-2.5 rounded-md px-1 py-1.5"
                    >
                      <span className="mt-[5px] box-border h-2 w-2 shrink-0 rounded-full border-2 border-[var(--t-red,#f85149)]" />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-[12.5px] text-text">
                          {q.message.split(/\r?\n/)[0]}
                        </span>
                        <span className="truncate text-[11px] text-[var(--t-yellow,#d29922)]">
                          Not pushed
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={pushing}
                        onClick={() => void removeQueued(q.time)}
                        aria-label="커밋 취소"
                        title="커밋 취소"
                        className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[5px] text-text-tertiary outline-none hover:bg-bg-mute hover:text-[var(--t-red,#f85149)] disabled:opacity-40"
                      >
                        <TrashIcon width={14} height={14} />
                      </button>
                    </div>
                  ))
                )}
                {commits &&
                  commits.length > 0 &&
                  !commitsError &&
                  commits.map((c) => (
                    <a
                      key={c.sha}
                      href={`https://github.com/${link.owner}/${link.repo}/commit/${c.sha}`}
                      target="_blank"
                      rel="noreferrer"
                      title={c.message}
                      className="flex gap-2.5 rounded-md px-1 py-1.5 outline-none hover:bg-bg-mute/60"
                    >
                      <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full bg-text-tertiary" />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate text-[12.5px] text-text">{c.message}</span>
                        <span className="truncate text-[11px] text-text-tertiary">
                          {c.author} {commitDay(c.date)}
                        </span>
                      </span>
                    </a>
                  ))}
              </div>
            </div>
          </div>
        </>
      )}

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />
      )}
      {releasing && link && (
        <GithubReleaseDialog
          mode={releasing}
          owner={link.owner}
          repo={link.repo}
          branch={link.branch}
          hasWork={
            releasing === 'branch'
              ? link.queued.length > 0 || link.files.some((f) => f.changed || f.added || f.deleted)
              : hasWork(link)
          }
          onConfirm={(saveLocal) => release(releasing, saveLocal)}
          onCancel={() => setReleasing(null)}
        />
      )}
      {deletingDir && (
        <ConfirmDialog
          title="삭제하시겠습니까?"
          subject={{ name: deletingDir.name, kind: 'folder' }}
          message="폴더 안의 파일도 함께 삭제됩니다. 커밋하면 GitHub에서도 삭제됩니다."
          confirmLabel="삭제"
          danger
          onConfirm={() => void confirmDeleteDir()}
          onCancel={() => setDeletingDir(null)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="삭제하시겠습니까?"
          subject={{ name: deleting.path.split('/').pop() ?? deleting.path, kind: 'file' }}
          message={
            deleting.added
              ? '아직 GitHub에 올리지 않은 파일입니다. 삭제한 뒤에는 되돌릴 수 없습니다.'
              : '커밋하면 GitHub에서도 삭제됩니다.'
          }
          confirmLabel="삭제"
          danger
          onConfirm={() => void confirmDelete()}
          onCancel={() => setDeleting(null)}
        />
      )}
      {picking && (
        <GithubPickDialog
          linked={links}
          onCancel={() => setPicking(false)}
          onDone={() => {
            setPicking(false)
            void reload()
          }}
        />
      )}
    </div>
  )
}
