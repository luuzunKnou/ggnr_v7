'use client'

import { useEffect } from 'react'

/**
 * 목록·민원 `standard-search-input` 포커스 시 data-search-focus 부여.
 * 전역 outline-ring(회색) 때문에 :focus border만으로는 푸른 외곽선이 안 보이는 경우 대비.
 */
export function StandardSearchFocusBoot() {
  useEffect(() => {
    const onIn = (e: FocusEvent) => {
      const t = e.target
      if (!(t instanceof HTMLElement)) return
      if (t.classList.contains('standard-search-input')) {
        t.setAttribute('data-search-focus', '1')
      }
    }
    const onOut = (e: FocusEvent) => {
      const t = e.target
      if (!(t instanceof HTMLElement)) return
      if (t.classList.contains('standard-search-input')) {
        t.removeAttribute('data-search-focus')
      }
    }
    document.addEventListener('focusin', onIn, true)
    document.addEventListener('focusout', onOut, true)
    return () => {
      document.removeEventListener('focusin', onIn, true)
      document.removeEventListener('focusout', onOut, true)
    }
  }, [])

  return null
}
