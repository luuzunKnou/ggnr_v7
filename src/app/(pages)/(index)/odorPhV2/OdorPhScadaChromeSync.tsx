'use client'

import { useEffect } from 'react'
import {
  applyOdorScadaPalette,
  clearOdorScadaPaletteAttr,
  readOdorScadaPalette,
} from '@/app/(pages)/(index)/odorPhV2/odorScadaPalette'

const PROJECT_ATTR = 'data-ggnr-project'

type Props = {
  projectName: string
}

/**
 * 프로젝트와 무관하게 하수악취 SCADA 크롬(dark_v2 팔레트 CSS)을 켠다 — odorAdminV2 진입 시 사용.
 * odorScadaPalette.css 는 html[data-ggnr-project='odor_ph'].dark_v2[data-odor-scada-palette] 기준이라,
 * 다른 프로젝트(예: ggnr_sy)에서는 dark_v2 클래스만으로는 헤더·패널 톤이 dark 로 보인다.
 * @returns 정리 함수 — 이전 프로젝트 속성으로 되돌린다.
 */
export function attachOdorScadaChrome(): () => void {
  const root = document.documentElement
  const prevProject = root.getAttribute(PROJECT_ATTR)
  root.setAttribute(PROJECT_ATTR, 'odor_ph')
  const syncPalette = () => {
    if (root.classList.contains('dark_v2')) applyOdorScadaPalette(readOdorScadaPalette())
    else clearOdorScadaPaletteAttr()
  }
  syncPalette()
  const obs = new MutationObserver(syncPalette)
  obs.observe(root, { attributes: true, attributeFilter: ['class'] })
  return () => {
    obs.disconnect()
    /* odor_ph 프로젝트면 OdorPhScadaChromeSync 가 계속 관리 — 속성 유지 */
    if (prevProject === 'odor_ph') return
    if (prevProject == null) root.removeAttribute(PROJECT_ATTR)
    else root.setAttribute(PROJECT_ATTR, prevProject)
    clearOdorScadaPaletteAttr()
  }
}

/**
 * odor_ph 전용 — html에 프로젝트·SCADA 팔레트 속성을 맞춰
 * 좌측 사이드바·우측 맵 컨트롤이 B/C 톤을 쓰게 한다.
 */
export function OdorPhScadaChromeSync({ projectName }: Props) {
  useEffect(() => {
    const root = document.documentElement
    const isOdor = projectName.trim() === 'odor_ph'
    if (isOdor) root.setAttribute(PROJECT_ATTR, 'odor_ph')
    else if (root.getAttribute(PROJECT_ATTR) === 'odor_ph') root.removeAttribute(PROJECT_ATTR)

    const syncPalette = () => {
      if (!isOdor) {
        clearOdorScadaPaletteAttr()
        return
      }
      if (root.classList.contains('dark_v2')) applyOdorScadaPalette(readOdorScadaPalette())
      else clearOdorScadaPaletteAttr()
    }
    syncPalette()

    const obs = new MutationObserver(syncPalette)
    obs.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => {
      obs.disconnect()
      if (isOdor) {
        clearOdorScadaPaletteAttr()
        root.removeAttribute(PROJECT_ATTR)
      }
    }
  }, [projectName])

  return null
}
