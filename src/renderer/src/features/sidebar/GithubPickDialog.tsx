import { useEffect, useState } from 'react'
import {
  CancelButton,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  MainButton
} from '../../components/DialogParts'
import { GithubMark } from '../../components/GithubMark'

interface Repo {
  owner: string
  repo: string
}

const nameOf = (r: Repo): string => `${r.owner}/${r.repo}`

/** 저장소 추가 창: 공개 저장소를 골라 그 안의 md 파일을 모두 가져온다 */
export function GithubPickDialog({
  linked,
  onDone,
  onCancel
}: {
  linked: Repo[]
  onDone: () => void
  onCancel: () => void
}): React.JSX.Element {
  const [repos, setRepos] = useState<Repo[] | null>(null)
  const [chosen, setChosen] = useState<Repo | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')

  useEffect(() => window.api.github.onAddProgress(setProgress), [])

  useEffect(() => {
    void window.api.github.listRepos().then((result) => {
      if (result.ok) setRepos(result.repos)
      else setError(result.error)
    })
  }, [])

  /** 저장소 목록을 다시 받는다. GitHub에서 새로 만든 저장소를 보이게 할 때 쓴다 */
  const refresh = async (): Promise<void> => {
    setRepos(null)
    setError(null)
    const result = await window.api.github.listRepos()
    if (result.ok) setRepos(result.repos)
    else setError(result.error)
  }

  /** 공개 Repository를 새로 만들고 연결한다 */
  const create = async (): Promise<void> => {
    if (!newName.trim() || busy) return
    setBusy(true)
    setError(null)
    const result = await window.api.github.createRepo(newName, newDesc)
    setBusy(false)
    if (result.ok) onDone()
    else setError(result.error)
  }

  const save = async (): Promise<void> => {
    if (!chosen) return
    setBusy(true)
    setError(null)
    setProgress(null)
    const browse = await window.api.github.browse(nameOf(chosen))
    if (!browse.ok) {
      setBusy(false)
      setError(browse.error)
      return
    }
    const added = await window.api.github.addLink({
      owner: browse.owner,
      repo: browse.repo,
      branch: browse.branch,
      dir: '',
      files: browse.files
    })
    if (added.ok) {
      setProgress({ done: 1, total: 1 })
      setTimeout(onDone, 250)
      return
    }
    setBusy(false)
    setProgress(null)
    setError(added.error)
  }

  const percent = progress
    ? progress.total === 0
      ? 100
      : (progress.done / progress.total) * 100
    : busy
      ? 3
      : 0

  return (
    <Dialog width={480} onClose={onCancel}>
      <DialogHeader
        compact
        icon={<GithubMark size={19} />}
        title={creating ? 'Repository 만들기' : 'Repository 추가'}
        after={
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={busy || repos === null}
            aria-label="새로고침"
            title="새로고침"
            className="ml-auto flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-secondary outline-none transition-colors hover:bg-bg-mute hover:text-text disabled:opacity-40"
          >
            <span className="text-[16px] leading-none">↻</span>
          </button>
        }
      />
      <DialogBody compact>
        {creating ? (
          <div className="flex h-[264px] flex-col gap-3 rounded-[10px] bg-bg-mute/60 p-3">
            <label className="flex flex-col gap-1.5 text-[12.5px] text-text-tertiary">
              이름
              <input
                autoFocus
                value={newName}
                disabled={busy}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void create()
                }}
                placeholder="my-notes"
                className="h-8 rounded-lg border border-border bg-bg px-2.5 text-[13px] text-text outline-none focus:border-accent/60"
              />
            </label>
            <label className="flex flex-col gap-1.5 text-[12.5px] text-text-tertiary">
              설명 (선택)
              <input
                value={newDesc}
                disabled={busy}
                onChange={(e) => setNewDesc(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void create()
                }}
                className="h-8 rounded-lg border border-border bg-bg px-2.5 text-[13px] text-text outline-none focus:border-accent/60"
              />
            </label>
            <p className="text-[12px] leading-[1.6] text-text-tertiary">
              공개 Repository로 만들고 바로 연결합니다.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[10px]">
            <div className="h-[264px] overflow-auto bg-bg-mute/60 p-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setCreating(true)
                  setError(null)
                }}
                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] font-medium text-accent outline-none hover:bg-bg-mute"
              >
                <span className="text-[15px] leading-none">+</span>새 Repository
              </button>
              {!repos ? (
                <div className="px-2 py-1.5 text-[12.5px] text-text-tertiary">
                  {error ? '' : '불러오는 중…'}
                </div>
              ) : repos.length === 0 ? (
                <div className="px-2 py-1.5 text-[12.5px] text-text-tertiary">공개 저장소 없음</div>
              ) : (
                repos.map((r) => {
                  const isLinked = linked.some((l) => l.owner === r.owner && l.repo === r.repo)
                  const isChosen = chosen?.owner === r.owner && chosen?.repo === r.repo
                  return (
                    <button
                      key={nameOf(r)}
                      type="button"
                      disabled={isLinked || busy}
                      aria-pressed={isChosen}
                      onClick={() => setChosen(r)}
                      className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-none disabled:opacity-40 ${
                        isChosen
                          ? 'bg-accent-soft font-medium text-accent'
                          : 'text-text hover:bg-bg-mute disabled:hover:bg-transparent'
                      }`}
                    >
                      <span className="truncate">{nameOf(r)}</span>
                      {isLinked && (
                        <span className="ml-auto shrink-0 text-[11.5px] text-text-tertiary">
                          추가됨
                        </span>
                      )}
                    </button>
                  )
                })
              )}
            </div>
          </div>
        )}
        {error && <p className="text-[12.5px] text-danger">{error}</p>}
      </DialogBody>
      <DialogFooter compact>
        {creating ? (
          <>
            <CancelButton onClick={() => setCreating(false)}>목록</CancelButton>
            <MainButton
              readableDisabled
              disabled={busy || !newName.trim()}
              onClick={() => void create()}
            >
              만들기
            </MainButton>
          </>
        ) : (
          <>
            <CancelButton onClick={onCancel} />
            {busy ? (
              <div
                role="progressbar"
                aria-label="Clone"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(percent)}
                className="relative flex h-8 items-center justify-center overflow-hidden rounded-lg bg-accent-soft text-[13px] font-semibold text-accent"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-accent/30 transition-[width] duration-200 ease-out"
                  style={{ width: `${percent}%` }}
                />
                <span className="relative">Clone</span>
              </div>
            ) : (
              <MainButton readableDisabled disabled={!chosen} onClick={() => void save()}>
                Clone
              </MainButton>
            )}
          </>
        )}
      </DialogFooter>
    </Dialog>
  )
}
