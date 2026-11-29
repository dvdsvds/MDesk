import { useEffect, useRef, type RefObject } from 'react'

/** 문서 안 링크(각주 등)는 미리보기 안에서만 스크롤한다. 기본 이동은 바깥 화면까지 밀어 올린다 */
function scrollToAnchor(container: HTMLElement, rawId: string): void {
  let id = rawId
  try {
    id = decodeURIComponent(rawId)
  } catch {}
  if (!id) return
  const target = container.querySelector(`[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`)
  if (!(target instanceof HTMLElement)) return
  const top =
    container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top
  container.scrollTo({ top: Math.max(0, top - 16), behavior: 'smooth' })
}

export function useClickHandlers(
  containerRef: RefObject<HTMLDivElement | null>,
  onWikilinkClick: ((title: string, heading: string | null) => void) | undefined,
  onToggleTask: ((line: number) => void) | undefined,
  onLinkClick?: (href: string) => void
): void {
  const wikilinkRef = useRef(onWikilinkClick)
  const toggleTaskRef = useRef(onToggleTask)
  const linkRef = useRef(onLinkClick)
  useEffect(() => {
    wikilinkRef.current = onWikilinkClick
    toggleTaskRef.current = onToggleTask
    linkRef.current = onLinkClick
  })

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const handleClick = (e: MouseEvent): void => {
      const t = e.target as HTMLElement | null
      const wiki = t?.closest('[data-wikilink]')
      if (wiki) {
        const title = wiki.getAttribute('data-wikilink') ?? ''
        const heading = wiki.getAttribute('data-heading')
        if (title || heading) wikilinkRef.current?.(title, heading)
        return
      }
      const a = t?.closest('a[href]')
      if (!a) return
      const href = a.getAttribute('href') ?? ''
      if (href.startsWith('#')) {
        e.preventDefault()
        scrollToAnchor(el, href.slice(1))
        return
      }
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return
      e.preventDefault()
      linkRef.current?.(href)
    }
    el.addEventListener('click', handleClick)
    return () => el.removeEventListener('click', handleClick)
  }, [containerRef])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const handleClick = (e: MouseEvent): void => {
      const input = (e.target as HTMLElement | null)?.closest('input.task-list-item-checkbox')
      if (!input || input.closest('.embed-body')) return
      const li = input.closest('li[data-line]')
      const line = li ? Number(li.getAttribute('data-line')) : NaN
      if (Number.isNaN(line)) return
      const top = el.scrollTop
      toggleTaskRef.current?.(line)
      const restore = (): void => {
        if (el.scrollTop !== top) el.scrollTop = top
      }
      requestAnimationFrame(() => {
        restore()
        requestAnimationFrame(restore)
      })
    }
    el.addEventListener('click', handleClick)
    return () => el.removeEventListener('click', handleClick)
  }, [containerRef])
}
