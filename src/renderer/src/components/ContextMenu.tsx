import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface ContextMenuItem {
  label: string
  onClick: () => void
  danger?: boolean
  icon?: React.ReactNode
  sepBefore?: boolean
  shortcut?: string
  submenu?: ContextMenuItem[]
}

interface ContextMenuProps {
  x: number
  y: number
  items: ContextMenuItem[]
  onClose: () => void
}

const EDGE = 8
const PANEL =
  'ctx-menu titlebar-no-drag w-max min-w-52 rounded-xl border border-border bg-bg-elevated p-1.5 shadow-xl'

function MenuRow({
  item,
  onClose,
  onHover,
  open
}: {
  item: ContextMenuItem
  onClose: () => void
  onHover: () => void
  open?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-haspopup={item.submenu ? 'menu' : undefined}
      aria-expanded={item.submenu ? open : undefined}
      onMouseEnter={onHover}
      onClick={() => {
        if (item.submenu) {
          onHover()
          return
        }
        item.onClick()
        onClose()
      }}
      className={`flex h-8 w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 text-left text-[13px] focus:outline-none ${
        item.danger
          ? 'text-danger hover:bg-danger/12'
          : `text-text hover:bg-bg-mute ${open ? 'bg-bg-mute' : ''}`
      }`}
    >
      {item.icon && (
        <span
          className={`flex size-4 shrink-0 items-center justify-center ${
            item.danger ? 'text-danger' : 'text-text-tertiary'
          }`}
        >
          {item.icon}
        </span>
      )}
      {item.label}
      {item.shortcut && (
        <span className="ml-auto pl-6 text-[11px] tabular-nums text-text-tertiary">
          {item.shortcut}
        </span>
      )}
      {item.submenu && (
        <svg
          aria-hidden="true"
          width="12"
          height="12"
          viewBox="0 0 16 16"
          fill="none"
          className="ml-auto shrink-0 pl-0 text-text-tertiary"
        >
          <path
            d="M6 3.5L10.5 8L6 12.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </button>
  )
}

/** 우클릭 메뉴. 바깥을 누르거나 Esc로 닫힌다. 하위 메뉴는 오른쪽에 펼친다 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  const [sub, setSub] = useState<number | null>(null)
  const [flip, setFlip] = useState(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const left = Math.max(EDGE, Math.min(x, window.innerWidth - width - EDGE))
    setPos({ left, top: Math.max(EDGE, Math.min(y, window.innerHeight - height - EDGE)) })
    setFlip(left + width * 2 + EDGE > window.innerWidth)
  }, [x, y, items.length])

  useEffect(() => {
    const handlePointerDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const handleKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleKey)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleKey)
    }
  }, [onClose])

  return createPortal(
    <div
      ref={ref}
      role="menu"
      className={`${PANEL} fixed z-[1100]`}
      style={{ left: pos.left, top: pos.top }}
    >
      {items.map((item, i) => (
        <div key={item.label} className="relative">
          {item.sepBefore && <div className="mx-1 my-1.5 h-px bg-border" />}
          <MenuRow
            item={item}
            onClose={onClose}
            onHover={() => setSub(item.submenu ? i : null)}
            open={sub === i}
          />
          {item.submenu && sub === i && (
            <div
              role="menu"
              className={`${PANEL} absolute -top-1.5 ${flip ? 'right-[calc(100%+11px)]' : 'left-[calc(100%+11px)]'}`}
            >
              {item.submenu.map((child) => (
                <div key={child.label}>
                  {child.sepBefore && <div className="mx-1 my-1.5 h-px bg-border" />}
                  <MenuRow item={child} onClose={onClose} onHover={() => {}} />
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>,
    document.body
  )
}
