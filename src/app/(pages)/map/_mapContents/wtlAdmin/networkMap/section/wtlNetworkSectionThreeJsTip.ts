import {
  formatDefineFieldDisplayValue,
} from '@/lib/defineLayerCodeDisplay'
import {
  getDefineFieldDisplayLabel,
  getRowValueByField,
  isDefineFieldFlagTrue,
  selectDefineLayerListFields,
} from '@/app/(pages)/map/_mapComponents/standard/defineLayerRowUtils'
import {
  loadWtlDefineDisplayBundle,
  peekWtlDefineDisplayBundle,
} from '../wtlNetworkDefineDisplayCache'

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 관로 깊이 계산에 쓰인 값의 표시 이름. 앞쪽이 우선 적용되는 순서다. */
const DEBUG_USED_LABELS: Array<{ key: string; label: string; valueKey?: string }> = [
  { key: 'depthpoint', label: '심도점' },
  { key: 'hgh_dep', label: '최고깊이', valueKey: 'hgh_dep' },
  { key: 'low_dep', label: '최저깊이', valueKey: 'low_dep' },
  { key: 'beg_dep', label: '시점깊이', valueKey: 'beg_dep' },
  { key: 'end_dep', label: '종점깊이', valueKey: 'end_dep' },
  { key: 'sbk_hsl', label: '시점관저고', valueKey: 'sbk_hsl' },
  { key: 'sbl_hsl', label: '종점관저고', valueKey: 'sbl_hsl' },
  { key: 'std_dep', label: '깊이', valueKey: 'std_dep' },
  { key: 'dep_avg', label: '평균깊이', valueKey: 'dep_avg' },
  { key: 'lay_dep', label: '매설깊이', valueKey: 'lay_dep' },
  { key: 'connectedpipe', label: '맞닿은 관로의 깊이' },
  { key: 'nearbypipe', label: '근처 관로의 깊이' },
  { key: 'conndefault', label: '연결관 기본 깊이' },
  { key: 'std_dip', label: '구경', valueKey: 'std_dip' },
  { key: 'std_vel', label: '세로길이', valueKey: 'std_vel' },
]

function coverUsedFieldSet(props: Record<string, unknown> | null): Set<string> {
  const raw = props ? getRowValueByField(props, 'coverUsedFields') : null
  return new Set(Array.isArray(raw) ? raw.map((v) => String(v).toLowerCase()) : [])
}

/** 디버그용 행 — 깊이 계산에 실제로 쓰인 값을 이름과 함께 나열한다. */
function debugUsedText(props: Record<string, unknown> | null): string {
  const used = coverUsedFieldSet(props)
  const parts: string[] = []
  for (const item of DEBUG_USED_LABELS) {
    if (!used.has(item.key)) continue
    if (!item.valueKey || !props) {
      parts.push(item.label)
      continue
    }
    const raw = getRowValueByField(props, item.valueKey)
    const value = raw == null ? '' : String(raw).trim()
    parts.push(value ? `${item.label} ${value}` : item.label)
  }
  const positive = (key: string): number | null => {
    if (!props) return null
    const raw = getRowValueByField(props, key)
    if (raw == null || String(raw).trim() === '') return null
    const n = Number(raw)
    return Number.isFinite(n) && n > 0 ? n : null
  }
  const defaultDiameter = positive('debugDefaultDiameterM')
  if (defaultDiameter != null) {
    parts.push(`기본 구경 ${Math.round(defaultDiameter * 1000)}mm`)
  }
  const defaultDepth = positive('debugDefaultDepthM')
  if (defaultDepth != null) {
    parts.push(`기본 깊이 ${defaultDepth.toFixed(2)}m`)
  }
  const minBurial = positive('debugMinBurialM')
  if (minBurial != null) {
    parts.push(`최소 매설 깊이 ${minBurial.toFixed(2)}m`)
  }
  const surfaceContact = props
    ? getRowValueByField(props, 'surfaceContact') === true
    : false
  if (surfaceContact) {
    const size = parts.length ? ` (${parts.join(', ')})` : ''
    return `깊이 값이 없어 관 윗면을 지표에 맞춤${size}`
  }
  return parts.length ? parts.join(', ') : '사용된 깊이 값 없음'
}

/** 3D 호버 툴팁에서 제외 — 행정동 코드 계열 */
function isExcludedThreeJsTipField(fieldName: string): boolean {
  return String(fieldName).trim().toLowerCase().includes('hjd_cde')
}

export type ThreeJsTipUserData = {
  tooltipLayer?: string
  tooltipLabel?: string
  tooltipProps?: Record<string, unknown> | null
  tooltipFieldsTable?: string | null
}

/** 호버 툴팁 HTML — 레이어·show_title 라벨·시설목록 상세와 동일 테이블 */
export async function buildThreeJsHoverTipHtml(
  ud: ThreeJsTipUserData
): Promise<string> {
  const layer = String(ud.tooltipLayer ?? '').trim() || '—'
  const fallbackLabel = String(ud.tooltipLabel ?? '').trim() || '—'
  const tableName = String(ud.tooltipFieldsTable ?? '').trim()
  const props =
    ud.tooltipProps && typeof ud.tooltipProps === 'object'
      ? ud.tooltipProps
      : null

  let label = fallbackLabel
  let detailHtml =
    '<div class="mt-2 overflow-hidden rounded border border-border px-2.5 py-2 text-[11px] text-muted-foreground">상세 없음</div>'

  if (tableName && props) {
    let bundle = peekWtlDefineDisplayBundle(tableName, null)
    if (!bundle) {
      bundle = await loadWtlDefineDisplayBundle(tableName, null)
    }

    const titleField = bundle.fields.find((f) =>
      isDefineFieldFlagTrue(f.define_field_show_title)
    )
    if (titleField) {
      const titleKey = String(titleField.define_field_name ?? '').trim()
      if (titleKey && !isExcludedThreeJsTipField(titleKey)) {
        const raw = getRowValueByField(props, titleKey)
        const text = formatDefineFieldDisplayValue(
          raw,
          titleField.define_field_type,
          bundle.codesByField[titleKey.toLowerCase()],
          ''
        ).trim()
        if (text) label = text
      }
    }

    const listFields = selectDefineLayerListFields(bundle.fields).filter(
      (f) => !isDefineFieldFlagTrue(f.define_field_show_title)
    )
    if (listFields.length > 0) {
      const rows: string[] = []
      for (const f of listFields) {
        const key = String(f.define_field_name ?? '').trim()
        if (!key || isExcludedThreeJsTipField(key)) continue
        const kor = getDefineFieldDisplayLabel(key, f.define_field_kor_name)
        const raw = getRowValueByField(props, key)
        const text = formatDefineFieldDisplayValue(
          raw,
          f.define_field_type,
          bundle.codesByField[key.toLowerCase()],
          '—'
        )
        rows.push(
          `<tr>` +
            `<th scope="row" class="standard-detail-attr-label standard-detail-attr-cell-border" title="${escapeHtml(kor)}">${escapeHtml(kor)}</th>` +
            `<td class="standard-detail-attr-value standard-detail-attr-cell-border text-foreground" title="${escapeHtml(text)}">${escapeHtml(text)}</td>` +
            `</tr>`
        )
      }
      if (rows.length) {
        detailHtml =
          `<table class="standard-detail-attr-table mt-2">` +
          `<tbody>${rows.join('')}</tbody></table>`
      }
    }
  }

  if (tableName.toLowerCase() === 'swl_manh_ps') {
    const row = props ?? {}
    const readNumber = (key: string): number | null => {
      const raw = getRowValueByField(row, key)
      if (raw == null || String(raw).trim() === '') return null
      const n = Number(raw)
      return Number.isFinite(n) ? n : null
    }
    const top = readNumber('mos_hsl')
    const bottom = readNumber('lms_hsl')
    const dipRaw = readNumber('man_dip')
    const dip = dipRaw != null && dipRaw !== 0 ? dipRaw : null
    const depth = top != null && bottom != null ? top - bottom : null
    const fmt = (n: number | null) => (n == null ? '—' : `${n.toFixed(2)} m`)
    const extraRow = (name: string, value: string) =>
      `<tr>` +
      `<th scope="row" class="standard-detail-attr-label standard-detail-attr-cell-border" title="${escapeHtml(name)}">${escapeHtml(name)}</th>` +
      `<td class="standard-detail-attr-value standard-detail-attr-cell-border text-foreground" title="${escapeHtml(value)}">${escapeHtml(value)}</td>` +
      `</tr>`
    const extra = [
      extraRow('하수맨홀 고도', fmt(top)),
      extraRow('하수맨홀 저고', fmt(bottom)),
      dip != null
        ? extraRow('하수맨홀구경', `${Math.round(dip > 10 ? dip : dip * 1000)} mm`)
        : '',
      extraRow('깊이', fmt(depth)),
    ].join('')
    if (detailHtml.includes('</tbody></table>')) {
      detailHtml = detailHtml.replace('</tbody></table>', `${extra}</tbody></table>`)
    } else {
      detailHtml =
        `<table class="standard-detail-attr-table mt-2">` +
        `<tbody>${extra}</tbody></table>`
    }
  }

  const pipeTable = tableName.toLowerCase()
  const pipeHeightFields: Array<{ key: string; label: string }> | null =
    pipeTable === 'wtl_pipe_lm' || pipeTable.endsWith('_wtl_pipe_lm')
      ? [
          { key: 'hgh_dep', label: '최고깊이' },
          { key: 'low_dep', label: '최저깊이' },
          { key: 'std_dip', label: '관경' },
        ]
      : pipeTable === 'swl_pipe_lm' || pipeTable.endsWith('_swl_pipe_lm')
        ? [
            { key: 'beg_dep', label: '시점깊이' },
            { key: 'end_dep', label: '종점깊이' },
            { key: 'sbk_hsl', label: '시점관저고' },
            { key: 'sbl_hsl', label: '종점관저고' },
            { key: 'std_dip', label: '구경' },
            { key: 'std_vel', label: '세로길이' },
          ]
        : null

  const showDepthPointApplied =
    pipeTable === 'wtl_pipe_lm' ||
    pipeTable.endsWith('_wtl_pipe_lm') ||
    pipeTable === 'swl_pipe_lm' ||
    pipeTable.endsWith('_swl_pipe_lm') ||
    pipeTable === 'swl_conn_ls' ||
    pipeTable.endsWith('_swl_conn_ls') ||
    pipeTable === 'wtl_sply_ls' ||
    pipeTable.endsWith('_wtl_sply_ls')

  if (pipeHeightFields) {
    const row = props ?? {}
    const heightRow = (name: string, value: string) =>
      `<tr>` +
      `<th scope="row" class="standard-detail-attr-label standard-detail-attr-cell-border" title="${escapeHtml(name)}">${escapeHtml(name)}</th>` +
      `<td class="standard-detail-attr-value standard-detail-attr-cell-border text-foreground" title="${escapeHtml(value)}">${escapeHtml(value)}</td>` +
      `</tr>`
    const extra = pipeHeightFields
      .map(({ key, label }) => {
        const raw = getRowValueByField(row, key)
        const text =
          raw == null || String(raw).trim() === '' ? '—' : String(raw).trim()
        return heightRow(label, text)
      })
      .join('')
    if (detailHtml.includes('</tbody></table>')) {
      detailHtml = detailHtml.replace('</tbody></table>', `${extra}</tbody></table>`)
    } else {
      detailHtml =
        `<table class="standard-detail-attr-table mt-2">` +
        `<tbody>${extra}</tbody></table>`
    }
  }

  if (showDepthPointApplied) {
    const debugLabel = '디버그용'
    const debugText = debugUsedText(props)
    const extra =
      `<tr>` +
      `<th scope="row" class="standard-detail-attr-label standard-detail-attr-cell-border" title="${debugLabel}">${debugLabel}</th>` +
      `<td class="standard-detail-attr-value standard-detail-attr-cell-border text-foreground" title="${escapeHtml(debugText)}">${escapeHtml(debugText)}</td>` +
      `</tr>`
    if (detailHtml.includes('</tbody></table>')) {
      detailHtml = detailHtml.replace('</tbody></table>', `${extra}</tbody></table>`)
    } else {
      detailHtml =
        `<table class="standard-detail-attr-table mt-2">` +
        `<tbody>${extra}</tbody></table>`
    }
  }

  return (
    `<div class="text-[11px] leading-tight text-muted-foreground">${escapeHtml(layer)}</div>` +
    `<div class="mt-0.5 text-[11px] font-medium leading-snug text-primary">${escapeHtml(label)}</div>` +
    detailHtml
  )
}
