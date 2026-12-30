// 휴대폰·태블릿에서 창이 열릴 때 키패드가 저절로 올라오지 않게 한다. 적을 칸을 직접 눌렀을 때만 올라온다.
// PC 는 전처럼 첫 칸에 커서를 둔다. 글자를 적는 칸에는 autoFocus 대신 autoFocus={autoType} 을 쓸 것
import { desktop } from './util.js'
import { isIOS, isNative } from './platform.js'

export const autoType = Boolean(desktop) || !(isNative || isIOS || (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches))

// <dialog> 열기. 브라우저는 창 안의 첫 칸에 저절로 커서를 두고, 닫을 때는 전에 적던 칸으로 커서를 돌려놓는다. 휴대폰에서는 둘 다 막는다
export function openModal(d) {
  if (!d || d.open) return
  if (!autoType) {
    if (document.activeElement?.matches?.('input, textarea')) document.activeElement.blur()
    const box = d.firstElementChild
    if (box) { box.tabIndex = -1; box.setAttribute('autofocus', '') }
  }
  d.showModal()
}
