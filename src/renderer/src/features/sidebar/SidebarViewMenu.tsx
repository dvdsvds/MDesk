import type { SidebarView } from '@renderer/stores/settingsStore'
import { GithubMark } from '../../components/GithubMark'
import { Dropdown } from '../../components/Dropdown'

export function ComputerIcon(): React.JSX.Element {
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
      strokeLinejoin="round"
    >
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  )
}

export function DriveIcon(): React.JSX.Element {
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
      strokeLinejoin="round"
    >
      <path d="M8.5 3h7l6 10.5-3.5 6.5h-12L2.5 13.5z" />
      <path d="M8.5 3l9.5 17M15.5 3L6 20M2.5 13.5h19" />
    </svg>
  )
}

const VIEWS: { view: SidebarView; label: string; icon: React.ReactNode }[] = [
  { view: 'local', label: '내 컴퓨터', icon: <ComputerIcon /> },
  { view: 'drive', label: 'Google Drive', icon: <DriveIcon /> },
  { view: 'github', label: 'GitHub', icon: <GithubMark size={14} /> }
]

/** 사이드바 화면을 고르는 드롭다운 */
export function SidebarViewMenu({
  value,
  onChange
}: {
  value: SidebarView
  onChange: (view: SidebarView) => void
}): React.JSX.Element {
  const current = VIEWS.find((v) => v.view === value) ?? VIEWS[0]
  return (
    <Dropdown
      icon={<span className="flex text-accent">{current.icon}</span>}
      label={current.label}
      className="titlebar-no-drag z-[35] ml-auto w-40"
      buttonClassName="text-[12.5px] font-semibold"
      items={VIEWS.map((v) => ({
        key: v.view,
        label: v.label,
        icon: v.icon,
        checked: v.view === value,
        onClick: () => onChange(v.view)
      }))}
    />
  )
}
