import { useState } from 'react'
import {
  BTN_SECONDARY,
  CancelButton,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  MainButton
} from '../../components/DialogParts'
import TrashIcon from '../../icons/ctx-trash.svg?react'

export function UnlinkIcon({ size = 15 }: { size?: number }): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 16.5H7.5a4.5 4.5 0 0 1 0-9H9" />
      <path d="M15 7.5h1.5a4.5 4.5 0 0 1 3.4 7.4" />
      <path d="M8.5 12H12" />
      <path d="M4.5 4.5l15 15" />
    </svg>
  )
}

/** Repository 해제·제거 확인 창. 제거는 저장소 이름을 입력해야 누를 수 있다 */
export function GithubReleaseDialog({
  mode,
  owner,
  repo,
  branch,
  hasWork,
  onConfirm,
  onCancel
}: {
  mode: 'unlink' | 'delete' | 'branch'
  owner: string
  repo: string
  branch?: string
  hasWork: boolean
  onConfirm: (saveLocal: boolean) => Promise<void>
  onCancel: () => void
}): React.JSX.Element {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const full = `${owner}/${repo}`
  const action = mode === 'delete' ? '제거' : mode === 'branch' ? '삭제' : '해제'
  const ready = mode === 'unlink' || typed.trim() === full

  const run = async (saveLocal: boolean): Promise<void> => {
    if (!ready || busy) return
    setBusy(true)
    await onConfirm(saveLocal)
    setBusy(false)
  }

  return (
    <Dialog width={480} onClose={busy ? undefined : onCancel}>
      <DialogHeader
        compact
        danger={mode !== 'unlink'}
        icon={mode === 'unlink' ? <UnlinkIcon size={18} /> : <TrashIcon width={18} height={18} />}
        title={mode === 'branch' ? '브랜치 삭제' : `Repository ${action}`}
        subtitle={mode === 'branch' ? `${full} / ${branch}` : full}
      />
      <DialogBody compact>
        <p className="text-[13px] leading-[1.6] text-text-secondary">
          {mode === 'branch'
            ? `GitHub에서 ${branch} 브랜치를 삭제합니다. 삭제한 브랜치는 되돌릴 수 없습니다.`
            : mode === 'delete'
              ? 'GitHub에서 저장소를 삭제합니다. 삭제한 저장소는 되돌릴 수 없습니다.'
              : '앱과의 연결만 해제합니다. GitHub의 저장소는 그대로 남습니다.'}
          {hasWork && ' 아직 GitHub에 올리지 않은 변경이 있습니다.'}
        </p>
        {mode === 'delete' && (
          <label className="flex flex-col gap-1.5 text-[12.5px] text-text-tertiary">
            확인하려면 {full}을 입력하십시오.
            <input
              autoFocus
              value={typed}
              disabled={busy}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void run(false)
              }}
              className="h-8 rounded-lg border border-border bg-bg px-2.5 text-[13px] text-text outline-none focus:border-danger/60"
            />
          </label>
        )}
      </DialogBody>
      <DialogFooter compact>
        <CancelButton onClick={onCancel} />
        {hasWork && (
          <button
            type="button"
            disabled={!ready || busy}
            onClick={() => void run(true)}
            className={BTN_SECONDARY}
          >
            내 컴퓨터에 저장 후 {action}
          </button>
        )}
        <MainButton
          danger={mode !== 'unlink'}
          disabled={!ready || busy}
          onClick={() => void run(false)}
        >
          {action}
        </MainButton>
      </DialogFooter>
    </Dialog>
  )
}
