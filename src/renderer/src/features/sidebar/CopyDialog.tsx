import { useEffect, useState } from 'react'
import type { TreeNode } from '../../types/workspace'
import type { CopyTarget, GithubLinkView } from '../../../../preload/index.d'
import {
  CancelButton,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  MainButton
} from '../../components/DialogParts'
import { FileTypeIcon } from '../../components/FileTypeIcon'
import { useCopyStore, type CopyRequest } from '../../stores/copyStore'
import { useToastStore } from '../../stores/toastStore'
import { notifyGithubChanged, notifyGoogleStatusChanged } from '@renderer/utils/cloudEvents'
import CopyIcon from '../../icons/tb-copy.svg?react'

interface Folder {
  key: string
  label: string
  target: CopyTarget
  depth: number
  lazy?: string | null
}

const TITLE: Record<CopyRequest['target'], string> = {
  local: '내 컴퓨터',
  drive: 'Google Drive',
  github: 'GitHub'
}

/** 내 컴퓨터 폴더 목록 */
function localFolders(tree: TreeNode[], rootDir: string): Folder[] {
  const out: Folder[] = [
    { key: rootDir, label: '내 컴퓨터', target: { kind: 'local', dir: rootDir }, depth: 0 }
  ]
  const walk = (nodes: TreeNode[], depth: number): void => {
    for (const n of nodes) {
      if (n.type !== 'folder') continue
      out.push({ key: n.path, label: n.name, target: { kind: 'local', dir: n.path }, depth })
      walk(n.children ?? [], depth + 1)
    }
  }
  walk(tree, 1)
  return out
}

/** 연결한 저장소와 그 안의 폴더 목록 */
function githubFolders(links: GithubLinkView[]): Folder[] {
  const out: Folder[] = []
  for (const link of links) {
    out.push({
      key: link.id,
      label: `${link.owner} / ${link.repo}`,
      target: { kind: 'github', linkId: link.id, dir: '' },
      depth: 0
    })
    const dirs = new Set(link.dirs)
    for (const f of link.files) {
      const parts = f.path.split('/').slice(0, -1)
      parts.forEach((_, i) => dirs.add(parts.slice(0, i + 1).join('/')))
    }
    for (const dir of [...dirs].sort((a, b) => a.localeCompare(b))) {
      out.push({
        key: `${link.id}/${dir}`,
        label: dir.split('/').pop() ?? dir,
        target: { kind: 'github', linkId: link.id, dir },
        depth: dir.split('/').length
      })
    }
  }
  return out
}

/** 접힌 폴더의 하위 폴더를 빼고, 폴더마다 하위 폴더가 있는지 표시한다 */
function visibleFolders(
  folders: Folder[],
  closed: Set<string>
): { folder: Folder; hasChildren: boolean }[] {
  const out: { folder: Folder; hasChildren: boolean }[] = []
  let hideBelow = Infinity
  folders.forEach((folder, i) => {
    if (folder.depth > hideBelow) return
    hideBelow = Infinity
    const hasChildren = (folders[i + 1]?.depth ?? -1) > folder.depth
    out.push({ folder, hasChildren })
    if (hasChildren && !folder.lazy && closed.has(folder.key)) hideBelow = folder.depth
  })
  return out
}

/** 복사 요청이 있을 때 복사 창을 연다 */
export function CopyDialog({
  tree,
  rootDir
}: {
  tree: TreeNode[]
  rootDir: string | null
}): React.JSX.Element | null {
  const request = useCopyStore((s) => s.request)
  if (!request) return null
  return (
    <CopyDialogBody
      key={`${request.target}:${JSON.stringify(request.source)}`}
      request={request}
      tree={tree}
      rootDir={rootDir}
    />
  )
}

/** 파일을 복사할 폴더를 고르는 창 */
function CopyDialogBody({
  request,
  tree,
  rootDir
}: {
  request: CopyRequest
  tree: TreeNode[]
  rootDir: string | null
}): React.JSX.Element {
  const close = useCopyStore((s) => s.close)
  const pushToast = useToastStore((s) => s.push)
  const [folders, setFolders] = useState<Folder[] | null>(null)
  const [driveOpen, setDriveOpen] = useState<Set<string>>(new Set())
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [chosen, setChosen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const kind = request.target

  useEffect(() => {
    let alive = true
    const done = (list: Folder[]): void => {
      if (!alive) return
      setFolders(list)
      setChosen(list[0]?.key ?? null)
    }
    if (kind === 'local') {
      done(rootDir ? localFolders(tree, rootDir) : [])
    } else if (kind === 'github') {
      void window.api.github.listLinks().then((links) => done(githubFolders(links)))
    } else {
      void window.api.drive.list(null).then((result) => {
        if (!alive) return
        if (!result.ok) {
          setError(result.error)
          setFolders([])
          return
        }
        done([
          {
            key: 'drive-root',
            label: 'Google Drive',
            target: { kind: 'drive', folderId: null },
            depth: 0
          },
          ...result.items
            .filter((it) => it.folder)
            .map((it) => ({
              key: it.id,
              label: it.name,
              target: { kind: 'drive' as const, folderId: it.id },
              depth: 1,
              lazy: it.id
            }))
        ])
      })
    }
    return () => {
      alive = false
    }
  }, [kind, tree, rootDir])

  /** Drive 폴더를 펼치면 그 아래 폴더를 받아 목록에 끼워 넣는다 */
  const toggleDrive = async (folder: Folder): Promise<void> => {
    if (!folder.lazy || !folders) return
    if (driveOpen.has(folder.key)) {
      const next = new Set(driveOpen)
      next.delete(folder.key)
      setDriveOpen(next)
      const idx = folders.indexOf(folder)
      let end = idx + 1
      while (end < folders.length && folders[end].depth > folder.depth) end++
      setFolders([...folders.slice(0, idx + 1), ...folders.slice(end)])
      return
    }
    const result = await window.api.drive.list(folder.lazy)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setDriveOpen(new Set(driveOpen).add(folder.key))
    const children: Folder[] = result.items
      .filter((it) => it.folder)
      .map((it) => ({
        key: it.id,
        label: it.name,
        target: { kind: 'drive', folderId: it.id },
        depth: folder.depth + 1,
        lazy: it.id
      }))
    setFolders((prev) => {
      if (!prev) return prev
      const idx = prev.findIndex((f) => f.key === folder.key)
      return [...prev.slice(0, idx + 1), ...children, ...prev.slice(idx + 1)]
    })
  }

  const target = folders?.find((f) => f.key === chosen)?.target ?? null

  const copy = async (): Promise<void> => {
    if (!target || busy) return
    setBusy(true)
    setError(null)
    const result = await window.api.cloud.copy(request.source, target)
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    if (target.kind === 'drive') notifyGoogleStatusChanged()
    if (target.kind === 'github') notifyGithubChanged()
    pushToast({ kind: 'info', message: `${result.name}(으)로 복사했습니다.` })
    close()
  }

  return (
    <Dialog width={480} onClose={close}>
      <DialogHeader
        compact
        icon={<CopyIcon width={18} height={18} />}
        title={`${TITLE[request.target]}에 복사`}
        subtitle={request.name}
      />
      <DialogBody compact>
        <div className="max-h-[264px] min-h-[120px] overflow-auto rounded-[10px] bg-bg-mute/60 p-1.5">
          {!folders ? (
            <div className="px-2 py-1.5 text-[12.5px] text-text-tertiary">불러오는 중…</div>
          ) : folders.length === 0 ? (
            <div className="px-2 py-1.5 text-[12.5px] text-text-tertiary">
              {kind === 'github' ? '연결한 저장소가 없습니다' : '복사할 위치가 없습니다'}
            </div>
          ) : (
            visibleFolders(folders, closed).map(({ folder: f }) => {
              const isChosen = f.key === chosen
              const isOpen = f.lazy ? driveOpen.has(f.key) : !closed.has(f.key)
              return (
                <div
                  key={f.key}
                  className={`flex h-8 w-full items-center gap-1.5 rounded-md pr-2 text-[13px] ${
                    isChosen
                      ? 'bg-accent-soft font-medium text-accent'
                      : 'text-text hover:bg-bg-mute'
                  }`}
                  style={{ paddingLeft: 6 + f.depth * 16 }}
                >
                  {
                    <button
                      type="button"
                      aria-label={isOpen ? '접기' : '펼치기'}
                      onClick={() => {
                        if (f.lazy) void toggleDrive(f)
                        else
                          setClosed((prev) => {
                            const next = new Set(prev)
                            if (next.has(f.key)) next.delete(f.key)
                            else next.add(f.key)
                            return next
                          })
                      }}
                      className="flex h-5 w-4 shrink-0 items-center justify-center text-text-tertiary outline-none"
                    >
                      <svg
                        aria-hidden="true"
                        width="12"
                        height="12"
                        viewBox="0 0 16 16"
                        fill="none"
                        className={`transition-transform ${isOpen ? 'rotate-90' : ''}`}
                      >
                        <path
                          d="M6 3.5L10.5 8L6 12.5"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  }
                  <button
                    type="button"
                    aria-pressed={isChosen}
                    disabled={busy}
                    onClick={() => setChosen(f.key)}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left outline-none"
                  >
                    <FileTypeIcon name={f.label} kind="folder" />
                    <span className="truncate">{f.label}</span>
                  </button>
                </div>
              )
            })
          )}
        </div>
        {error && <p className="text-[12.5px] text-danger">{error}</p>}
      </DialogBody>
      <DialogFooter compact>
        <CancelButton onClick={close} />
        <MainButton readableDisabled disabled={busy || !target} onClick={() => void copy()}>
          {busy ? '복사하는 중…' : '복사'}
        </MainButton>
      </DialogFooter>
    </Dialog>
  )
}
