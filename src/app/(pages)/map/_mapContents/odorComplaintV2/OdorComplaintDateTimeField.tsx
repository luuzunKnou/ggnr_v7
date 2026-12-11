'use client'

import { OdorDateTimePicker } from '@/app/(pages)/map/_mapContents/odorAdminV2/OdorDatePicker'

export function splitDateTimeLocal(v: string): { date: string; time: string } {
  if (!v) return { date: '', time: '' }
  const [date, time = ''] = v.split('T')
  return { date: date ?? '', time: time.slice(0, 5) }
}

export function joinDateTimeLocal(date: string, time: string): string {
  if (!date) return ''
  return `${date}T${time || '00:00'}`
}

export function formatDateTimeLocalLabel(v: string): string {
  const { date, time } = splitDateTimeLocal(v)
  if (!date) return '날짜·시간 선택'
  return time ? `${date} ${time}` : date
}

/**
 * 민원 접수일시·조치 일시·경보 확인 일시 — odorAdminV2 공용 달력(OdorDateTimePicker).
 * 네이티브 date/time 팝업은 OS 기본 회색이라 dark_v2와 안 맞아 교체.
 * 값 형식('YYYY-MM-DDTHH:mm')·props 는 기존과 같다.
 */
export function OdorComplaintDateTimeField({
  value,
  onChange,
  title,
}: {
  value: string
  onChange: (value: string) => void
  title?: string
}) {
  return (
    <div className="relative min-w-0 flex-1">
      <OdorDateTimePicker
        value={value}
        onChange={onChange}
        title={title ?? '날짜·시간'}
        variant="field"
      />
    </div>
  )
}
