'use client'

import { useCallback, useState } from 'react'
import { canAccessPrivateSystem } from '@/lib/accessClient'
import { useMyAccessSnapshot } from '@/hooks/useMyAccessSnapshot'

export type SystemAccessMeta = {
  sys_key: string
  sys_is_private?: boolean | null
}

/**
 * 비공개 시스템 접속권한 확인.
 * 없으면 ResourceAccessDeniedDialog 용 denied 상태를 연다.
 */
export function useSystemAccessGate(systems: SystemAccessMeta[]) {
  const { snapshot, reload } = useMyAccessSnapshot()
  const [deniedOpen, setDeniedOpen] = useState(false)
  const [deniedSysKey, setDeniedSysKey] = useState('')

  const ensureSystemAccess = useCallback(
    async (sysKey: string | null | undefined): Promise<boolean> => {
      const key = String(sysKey ?? '').trim()
      if (!key) return true
      const meta = systems.find((s) => s.sys_key === key)
      if (meta?.sys_is_private !== true) return true

      let snap = snapshot
      if (!canAccessPrivateSystem(snap, key, true)) {
        snap = await reload({ silent: true })
      }
      if (!canAccessPrivateSystem(snap, key, true)) {
        setDeniedSysKey(key)
        setDeniedOpen(true)
        return false
      }
      return true
    },
    [systems, snapshot, reload]
  )

  return {
    ensureSystemAccess,
    deniedOpen,
    setDeniedOpen,
    deniedSysKey,
  }
}
