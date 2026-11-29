import { useEffect, useRef, useState } from 'react'

export interface DropdownItem {
  key: string
  label: string
  icon?: React.ReactNode
  checked?: boolean
  danger?: boolean
  sepBefore?: boolean
  onClick: () => void
}

function Check(): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      className="shrink-0 text-accent"
    >
      <path d="M5 12l5 5 9-10" />
    </svg>
  )
}

/** 버튼과 같은 너비로 펼쳐지는 드롭다운 */
export function Dropdown({
  icon,
  label,
  items,
  className,
  buttonClassName
}: {
  icon?: React.ReactNode
  label: React.ReactNode
  items: DropdownItem[]
  className?: string
  buttonClassName?: string
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={rootRef} className={`relative ${className ?? ''}`}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`box-border flex h-8 w-full items-center gap-2 rounded-lg border bg-bg px-2.5 text-left text-[13px] text-text outline-none transition-colors ${
          open ? 'border-accent/60' : 'border-border hover:border-border-strong'
        } ${buttonClassName ?? ''}`}
      >
        {icon && <span className="flex shrink-0">{icon}</span>}
        <span className="flex-1 truncate">{label}</span>
        <svg
          aria-hidden="true"
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          className={`shrink-0 text-text-tertiary transition-transform ${open ? 'rotate-180' : ''}`}
        >
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute inset-x-0 top-full z-40 mt-1 box-border flex max-h-[320px] flex-col gap-0.5 overflow-auto rounded-lg border border-border bg-bg-elevated p-1 text-[12.5px] shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
        >
          {items.map((item) => (
            <div key={item.key} className="contents">
              {item.sepBefore && <div className="my-0.5 h-px shrink-0 bg-border" />}
              <button
                type="button"
                role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
                aria-checked={item.checked}
                onClick={() => {
                  setOpen(false)
                  item.onClick()
                }}
                className={`flex h-[30px] shrink-0 items-center gap-2 rounded-md px-2 text-left outline-none transition-colors ${
                  item.checked
                    ? 'bg-accent/15 text-text'
                    : item.danger
                      ? 'text-[var(--t-red,#f85149)] hover:bg-bg-mute'
                      : 'text-text-secondary hover:bg-bg-mute hover:text-text'
                }`}
              >
                {item.icon && <span className="flex shrink-0">{item.icon}</span>}
                <span className="flex-1 truncate">{item.label}</span>
                {item.checked && <Check />}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
