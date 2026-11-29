// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { markdownRenderer } from './renderMarkdown'

/** 렌더링 결과를 DOM으로 읽는다 */
function parse(src: string): DocumentFragment {
  const tpl = document.createElement('template')
  tpl.innerHTML = markdownRenderer.render(src, 'C:\\work\\notes')
  return tpl.content
}

describe('첨부 이미지 경로 바꾸기', () => {
  it('상대 경로를 snote 주소로 바꿈', () => {
    const img = parse('![그림](<img/a b.png>)').querySelector('img')
    expect(img?.getAttribute('src')).toBe('snote://local/C%3A/work/notes/img/a%20b.png')
  })

  it('절대 경로는 그대로 둠', () => {
    expect(parse('![x](/abs/a.png)').querySelector('img')?.getAttribute('src')).toBe('/abs/a.png')
  })

  it.each([
    '![a src=](a.png)" style="position:fixed;inset:0;z-index:2147483647" x="',
    '![a src=]()" style="position:fixed" x="',
    '![x" src="](a.png)" onerror="alert(1)'
  ])('alt와 본문 글자가 img 속성이 되지 않음: %s', (src) => {
    const frag = parse(src)
    expect(frag.querySelectorAll('img').length).toBe(1)
    for (const img of Array.from(frag.querySelectorAll('img'))) {
      const names = img.getAttributeNames().sort()
      expect(names.every((n) => n === 'src' || n === 'alt')).toBe(true)
    }
    expect(frag.querySelector('[style]')).toBeNull()
    expect(frag.querySelector('[onerror]')).toBeNull()
  })
})
