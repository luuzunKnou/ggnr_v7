'use client'

/**
 * file_data/{layer}/{key}/[폴더]/ 첨부 — 목록·업로드·삭제·전체/선택 ZIP·미리보기.
 * 공사대장(하천·상수·하수) 등에서 공통 사용.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckSquare,
  Download,
  FileText,
  ImageIcon,
  Loader2,
  Paperclip,
  Plus,
  Square,
  Trash2,
} from 'lucide-react'
import { appFetch } from '@/lib/basePath'
import { streamDownloadFile } from '@/lib/streamFileDownload'
import { cn } from '@/lib/utils'
import {
  downloadServiceFilePreviewItemsZip,
  ServiceFileImagePreview,
  type ServiceFilePreviewItem,
} from './ServiceFileImagePreview'
import {
  isExcelServiceFileName,
  isImageServiceFileName,
  isPdfServiceFileName,
  requestServiceFileDataDelete,
  serviceFileDataDownloadUrl,
  serviceFileDataZipDownloadUrl,
  triggerServiceFileDownload,
  useServiceFileChunkedUpload,
  useServiceFileData,
  withServiceFileThumbQuery,
  type ServiceFileDataSerEng,
} from './useServiceFileData'

/** 루트에 둔 파일 탭명(서버는 subfolder 생략) */
export const SERVICE_FILE_ATTACH_ROOT_FOLDER = '기타'

/**
 * 기본 탭 + 디스크에만 있는 폴더 합치기.
 * preset 순서 유지, API에만 있는 이름은 뒤에 추가.
 */
export function mergeServiceFileAttachFolders(
  preset: string[] | undefined,
  fromApi: string[]
): string[] {
  const root = SERVICE_FILE_ATTACH_ROOT_FOLDER
  if (!preset?.length) {
    return fromApi.length > 0 ? fromApi : [root]
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of preset) {
    const name = String(raw ?? '').trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    out.push(name)
  }
  for (const raw of fromApi) {
    const name = String(raw ?? '').trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    out.push(name)
  }
  return out.length > 0 ? out : [root]
}

type PreviewKind = 'image' | 'pdf' | 'excel' | 'other'

type AttachItem = {
  id: string
  name: string
  folder: string
  previewUrl?: string
  previewKind: PreviewKind
}

function guessPreviewKind(name: string): PreviewKind {
  if (isImageServiceFileName(name)) return 'image'
  if (isPdfServiceFileName(name)) return 'pdf'
  if (isExcelServiceFileName(name)) return 'excel'
  return 'other'
}

function btnSecondary(disabled?: boolean) {
  return cn(
    'inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px]',
    disabled
      ? 'cursor-not-allowed border-border bg-muted/50 text-muted-foreground/50'
      : 'border-border bg-background text-foreground hover:bg-muted/50'
  )
}

function btnPrimary(disabled?: boolean) {
  return cn(
    'inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px] font-medium',
    disabled
      ? 'cursor-not-allowed border-border bg-muted/50 text-muted-foreground/50'
      : 'border-primary bg-primary text-white hover:bg-primary/90'
  )
}

type Props = {
  serEng: ServiceFileDataSerEng
  layerSegment: string
  keyValue: string
  /** ZIP 파일명에 넣는 표시명 */
  zipLabel?: string
  enabled?: boolean
  className?: string
  /** 폴더 합계 건수(배지용) */
  onCountChange?: (count: number) => void
  /** true면 상단 «첨부파일» 제목 줄 생략(관련탭 안) */
  hideTitle?: boolean
  /**
   * 패널이 화면에 보이는지.
   * false→true 전환 시 건수>0인 첫 폴더를 선택(관련탭 «첨부파일» 진입).
   * 항상 보이는 화면은 기본 true.
   */
  active?: boolean
  /**
   * 파일 없어도 항상 보일 폴더 탭(순서 유지).
   * 미지정 시 디스크에 있는 폴더만(기존). 업로드 시 해당 하위 폴더는 서버가 자동 생성.
   */
  presetFolders?: string[]
}

export function ServiceFileFolderAttachPanel({
  serEng,
  layerSegment,
  keyValue,
  zipLabel,
  enabled = true,
  className,
  onCountChange,
  hideTitle = false,
  active = true,
  presetFolders,
}: Props) {
  const fileKey = String(keyValue ?? '').trim()
  const ready = enabled && Boolean(fileKey)
  const attachInputRef = useRef<HTMLInputElement>(null)
  const selectAnchor = useRef<number | null>(null)
  /** 이번 노출(active)에서 첫 비어 있지 않은 폴더 선택 완료 */
  const pickedNonEmptyOnShowRef = useRef(false)
  const downloadAbortRef = useRef<AbortController | null>(null)

  const isDownloadAbortError = (e: unknown) =>
    (e instanceof DOMException && e.name === 'AbortError') ||
    (e instanceof Error && e.name === 'AbortError')

  const cancelDownload = useCallback(() => {
    downloadAbortRef.current?.abort()
  }, [])

  const [folderTab, setFolderTab] = useState(SERVICE_FILE_ATTACH_ROOT_FOLDER)
  const [folders, setFolders] = useState<string[]>([])
  /** 폴더 탭 배지 — 탭 전환 전에 미리 조회 */
  const [countsByFolder, setCountsByFolder] = useState<Record<string, number>>({})
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [foldersNonce, setFoldersNonce] = useState(0)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [downloadBusy, setDownloadBusy] = useState(false)
  const [preview, setPreview] = useState<{ items: ServiceFilePreviewItem[]; index: number } | null>(
    null
  )

  const { upload: uploadChunked } = useServiceFileChunkedUpload()
  const { files: folderFiles, loading: filesLoading } = useServiceFileData({
    serEng,
    enabled: ready && Boolean(folderTab),
    layerSegment,
    keyValue: fileKey || null,
    subfolder: folderTab,
    refreshNonce,
    includeMeta: false,
  })

  const items = useMemo<AttachItem[]>(() => {
    return folderFiles.map((f) => {
      const kind = guessPreviewKind(f.name)
      const url = serviceFileDataDownloadUrl(serEng, layerSegment, fileKey, f.name, {
        subfolder: folderTab,
      })
      return {
        id: `${folderTab}:${f.name}`,
        name: f.name,
        folder: folderTab,
        previewKind: kind,
        previewUrl: kind === 'other' ? undefined : url,
      }
    })
  }, [fileKey, folderFiles, folderTab, layerSegment, serEng])

  const folderTabs = useMemo(
    () => mergeServiceFileAttachFolders(presetFolders, folders),
    [folders, presetFolders]
  )

  useEffect(() => {
    setSelectMode(false)
    setSelectedIds([])
    selectAnchor.current = null
    setPreview(null)
    pickedNonEmptyOnShowRef.current = false
  }, [fileKey])

  /** 폴더 목록·폴더별·합계 — summary API 1회 (folders=1 + N회 files 대체) */
  useEffect(() => {
    if (!ready || !fileKey) {
      setFolders([])
      setCountsByFolder({})
      onCountChange?.(0)
      return
    }
    let cancelled = false
    const qs = new URLSearchParams({
      serEng,
      layer: layerSegment,
      key: fileKey,
      summary: '1',
    })
    void appFetch(`/api/service-files?${qs.toString()}`, { credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) {
          return {
            folders: [] as string[],
            countsByFolder: {} as Record<string, number>,
            total: 0,
          }
        }
        return r.json() as Promise<{
          folders?: string[]
          countsByFolder?: Record<string, number>
          total?: number
        }>
      })
      .then((data) => {
        if (cancelled) return
        const apiFolders = Array.isArray(data.folders) ? data.folders : []
        const merged = mergeServiceFileAttachFolders(presetFolders, apiFolders)
        const nextCounts: Record<string, number> = {}
        for (const folder of merged) {
          nextCounts[folder] = 0
        }
        if (data.countsByFolder && typeof data.countsByFolder === 'object') {
          for (const [folder, count] of Object.entries(data.countsByFolder)) {
            nextCounts[folder] = Number(count) || 0
          }
        }
        setFolders(apiFolders)
        setFolderTab((prev) => {
          if (merged.includes(prev)) return prev
          return merged[0] ?? SERVICE_FILE_ATTACH_ROOT_FOLDER
        })
        setCountsByFolder(nextCounts)
        onCountChange?.(Number(data.total) || 0)
      })
      .catch(() => {
        if (cancelled) return
        setFolders([])
        setCountsByFolder({})
        onCountChange?.(0)
      })
    return () => {
      cancelled = true
    }
  }, [
    fileKey,
    foldersNonce,
    layerSegment,
    onCountChange,
    presetFolders,
    ready,
    refreshNonce,
    serEng,
  ])

  /** 첨부 탭(또는 패널) 표시 시 — 파일이 있는 첫 폴더로 이동(화면 폴더 탭 순서) */
  useEffect(() => {
    if (!active) {
      pickedNonEmptyOnShowRef.current = false
      return
    }
    if (pickedNonEmptyOnShowRef.current) return
    const countsReady = folderTabs.every((folder) =>
      Object.prototype.hasOwnProperty.call(countsByFolder, folder)
    )
    if (!countsReady) return
    const firstWithFiles = folderTabs.find((folder) => (countsByFolder[folder] ?? 0) > 0)
    setFolderTab(firstWithFiles ?? folderTabs[0] ?? SERVICE_FILE_ATTACH_ROOT_FOLDER)
    setSelectMode(false)
    setSelectedIds([])
    selectAnchor.current = null
    pickedNonEmptyOnShowRef.current = true
  }, [active, countsByFolder, folderTabs])
  const bumpLists = useCallback(() => {
    setRefreshNonce((n) => n + 1)
    setFoldersNonce((n) => n + 1)
  }, [])

  const handleUpload = async (fileList: FileList | null) => {
    if (!fileList?.length) return
    if (!fileKey) {
      window.alert('저장한 뒤 첨부파일을 등록할 수 있습니다.')
      if (attachInputRef.current) attachInputRef.current.value = ''
      return
    }
    const folder = folderTab || SERVICE_FILE_ATTACH_ROOT_FOLDER
    for (const file of Array.from(fileList)) {
      const result = await uploadChunked({
        file,
        serEng,
        layerSegment,
        keyValue: fileKey,
        subfolder: folder,
      })
      if (result?.error) {
        window.alert(result.error)
        break
      }
    }
    if (attachInputRef.current) attachInputRef.current.value = ''
    bumpLists()
  }

  const handleDelete = async (item: AttachItem) => {
    if (!window.confirm(`«${item.name}»을(를) 삭제할까요?`)) return
    if (!fileKey) return
    const result = await requestServiceFileDataDelete({
      serEng,
      layerSegment,
      keyValue: fileKey,
      fileName: item.name,
      subfolder: item.folder,
    })
    if (!result.ok) {
      window.alert(result.error)
      return
    }
    setSelectedIds((prev) => prev.filter((id) => id !== item.id))
    bumpLists()
  }

  const downloadOne = (item: AttachItem) => {
    if (!fileKey) return
    const url = serviceFileDataDownloadUrl(serEng, layerSegment, fileKey, item.name, {
      subfolder: item.folder,
    })
    triggerServiceFileDownload(url, item.name)
  }

  const handleDownloadAll = async () => {
    if (!fileKey || downloadBusy) return
    if (items.length === 0 && folders.length === 0) {
      window.alert('다운로드할 첨부파일이 없습니다.')
      return
    }
    const label = zipLabel?.trim() || '첨부'
    const url = serviceFileDataZipDownloadUrl(serEng, layerSegment, fileKey, {
      layerDisplayName: label,
    })
    downloadAbortRef.current?.abort()
    const ac = new AbortController()
    downloadAbortRef.current = ac
    setDownloadBusy(true)
    try {
      await streamDownloadFile(url, `${label} 첨부파일.zip`, undefined, ac.signal)
    } catch (e: unknown) {
      if (!isDownloadAbortError(e)) {
        window.alert(e instanceof Error ? e.message : '다운로드할 첨부파일이 없습니다.')
      }
    } finally {
      if (downloadAbortRef.current === ac) downloadAbortRef.current = null
      setDownloadBusy(false)
    }
  }

  const handleDownloadSelected = async () => {
    if (downloadBusy) return
    const picked = items.filter((item) => selectedIds.includes(item.id))
    if (picked.length === 0) {
      window.alert('선택한 파일이 없습니다.')
      return
    }
    const label = zipLabel?.trim() || '첨부'
    downloadAbortRef.current?.abort()
    const ac = new AbortController()
    downloadAbortRef.current = ac
    setDownloadBusy(true)
    try {
      await downloadServiceFilePreviewItemsZip(
        picked.map((item) => ({
          url:
            item.previewUrl ??
            serviceFileDataDownloadUrl(serEng, layerSegment, fileKey, item.name, {
              subfolder: item.folder,
            }),
          fileName: item.name,
        })),
        `${label}_선택첨부.zip`,
        ac.signal
      )
      setSelectMode(false)
      setSelectedIds([])
      selectAnchor.current = null
    } catch (e: unknown) {
      if (!isDownloadAbortError(e)) {
        window.alert(e instanceof Error ? e.message : '선택 다운로드에 실패했습니다.')
      }
    } finally {
      if (downloadAbortRef.current === ac) downloadAbortRef.current = null
      setDownloadBusy(false)
    }
  }

  useEffect(() => {
    if (!downloadBusy) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      cancelDownload()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [cancelDownload, downloadBusy])

  useEffect(() => {
    return () => {
      downloadAbortRef.current?.abort()
    }
  }, [])

  const toggleSelect = (item: AttachItem, index: number, shiftKey: boolean) => {
    const anchor = selectAnchor.current
    if (shiftKey && anchor != null) {
      const [from, to] = anchor < index ? [anchor, index] : [index, anchor]
      const range = items.slice(from, to + 1).map((row) => row.id)
      setSelectedIds((prev) => [...new Set([...prev, ...range])])
      return
    }
    setSelectedIds((prev) =>
      prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
    )
    selectAnchor.current = index
  }

  const openPreview = (item: AttachItem) => {
    const previewItems: ServiceFilePreviewItem[] = items
      .filter(
        (row) =>
          row.previewUrl &&
          (row.previewKind === 'image' || row.previewKind === 'pdf' || row.previewKind === 'excel')
      )
      .map((row) => ({
        url: row.previewUrl!,
        fileName: row.name,
        kind:
          row.previewKind === 'pdf'
            ? ('pdf' as const)
            : row.previewKind === 'excel'
              ? ('excel' as const)
              : ('image' as const),
      }))
    const idx = previewItems.findIndex((row) => row.fileName === item.name)
    if (idx < 0) {
      if (item.previewUrl) downloadOne(item)
      else window.alert('미리볼 수 있는 첨부파일이 없습니다.')
      return
    }
    setPreview({ items: previewItems, index: idx })
  }

  const allSelected =
    items.length > 0 && items.every((item) => selectedIds.includes(item.id))

  if (!ready) {
    return (
      <div
        className={cn(
          'flex min-h-[8rem] flex-1 items-center justify-center rounded border border-dashed border-border bg-muted/50 px-2 text-center text-[11px] text-muted-foreground',
          className
        )}
      >
        저장한 뒤 폴더별 첨부파일을 등록할 수 있습니다.
      </div>
    )
  }

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-1.5', className)}>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1">
        {!hideTitle ? (
          <div className="flex items-center gap-1 text-[11px] font-semibold text-foreground">
            <Paperclip className="h-3.5 w-3.5" aria-hidden />
            첨부파일
          </div>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap items-center justify-end gap-1">
          {selectMode ? (
            <button
              type="button"
              className={btnSecondary()}
              onClick={() => {
                const ids = items.map((item) => item.id)
                setSelectedIds(allSelected ? [] : ids)
              }}
            >
              {allSelected ? (
                <CheckSquare className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <Square className="h-3.5 w-3.5" aria-hidden />
              )}
              전체 선택
            </button>
          ) : null}
          <button
            type="button"
            className={cn(
              'inline-flex h-7 items-center gap-1 rounded border px-2 text-[11px]',
              selectMode
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-foreground hover:bg-muted/50'
            )}
            onClick={() => {
              setSelectMode((on) => {
                if (on) {
                  setSelectedIds([])
                  selectAnchor.current = null
                }
                return !on
              })
            }}
          >
            <CheckSquare className="h-3.5 w-3.5" aria-hidden />
            {selectMode ? '선택 취소' : '선택'}
          </button>
          <button
            type="button"
            className={btnSecondary(
              downloadBusy || (selectMode && selectedIds.length === 0)
            )}
            disabled={downloadBusy || (selectMode && selectedIds.length === 0)}
            title={
              downloadBusy
                ? '다운로드 중…'
                : selectMode
                  ? '선택한 파일 ZIP 다운로드'
                  : '폴더 포함 첨부파일 전체 ZIP 다운로드'
            }
            onClick={() => {
              if (selectMode) void handleDownloadSelected()
              else void handleDownloadAll()
            }}
          >
            {downloadBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Download className="h-3.5 w-3.5" aria-hidden />
            )}
            {downloadBusy
              ? '다운로드 중…'
              : selectMode
                ? `선택 다운로드 (${selectedIds.length})`
                : '전체'}
          </button>
          <button
            type="button"
            className={btnPrimary(downloadBusy)}
            disabled={downloadBusy}
            title="첨부 업로드"
            onClick={() => attachInputRef.current?.click()}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            첨부
          </button>
          <input
            ref={attachInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => void handleUpload(e.target.files)}
          />
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap gap-0.5 rounded border border-border bg-muted/50 p-0.5">
        {folderTabs.map((folder) => {
          const folderCount =
            folderTab === folder ? items.length : (countsByFolder[folder] ?? 0)
          return (
            <button
              key={folder}
              type="button"
              className={cn(
                'min-w-0 flex-1 rounded px-1 py-1 text-[10px] font-medium transition-colors',
                folderTab === folder
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              onClick={() => {
                setFolderTab(folder)
                setSelectMode(false)
                setSelectedIds([])
                selectAnchor.current = null
              }}
            >
              {folder}
              {` (${folderCount})`}
            </button>
          )
        })}
      </div>

      <div className="relative min-h-0 flex-1 overflow-y-auto">
        {filesLoading ? (
          <p className="py-6 text-center text-[11px] text-muted-foreground">첨부 목록 불러오는 중…</p>
        ) : items.length === 0 ? (
          <p className="py-6 text-center text-[11px] text-muted-foreground">
            등록된 {folderTab} 첨부파일이 없습니다.
          </p>
        ) : (
          <div className="grid grid-cols-4 gap-2 p-0.5">
            {items.map((item, index) => (
              <AttachThumb
                key={item.id}
                item={item}
                selectMode={selectMode}
                selected={selectedIds.includes(item.id)}
                onOpen={(shiftKey) => {
                  if (selectMode) toggleSelect(item, index, shiftKey)
                  else openPreview(item)
                }}
                onDownload={() => downloadOne(item)}
                onDelete={() => void handleDelete(item)}
              />
            ))}
          </div>
        )}
        {downloadBusy ? (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-background/70 px-3"
            aria-busy
            aria-live="polite"
          >
            <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden />
            <p className="text-[11px] font-medium text-foreground">첨부파일 다운로드 중…</p>
            <p className="text-[10px] text-muted-foreground">Esc로 취소할 수 있습니다</p>
            <button
              type="button"
              className="mt-1 inline-flex h-8 items-center rounded border border-border bg-background px-3 text-[11px] font-medium text-foreground hover:bg-muted/60"
              onClick={cancelDownload}
            >
              다운로드 취소
            </button>
          </div>
        ) : null}
      </div>

      {preview ? (
        <ServiceFileImagePreview
          items={preview.items}
          initialIndex={preview.index}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  )
}

function AttachThumb({
  item,
  selectMode,
  selected,
  onOpen,
  onDownload,
  onDelete,
}: {
  item: AttachItem
  selectMode: boolean
  selected: boolean
  onOpen: (shiftKey: boolean) => void
  onDownload: () => void
  onDelete: () => void
}) {
  const [thumbFailed, setThumbFailed] = useState(false)
  const isImage = item.previewKind === 'image'
  const isPdf = item.previewKind === 'pdf'
  const thumbSrc =
    isImage && item.previewUrl && !thumbFailed
      ? withServiceFileThumbQuery(item.previewUrl, 160)
      : null

  return (
    <div
      className={cn(
        'group relative min-w-0',
        selected && 'rounded bg-muted ring-2 ring-primary'
      )}
    >
      <button
        type="button"
        onClick={(e) => onOpen(e.shiftKey)}
        className={cn('block w-full', selectMode ? 'cursor-pointer' : 'cursor-zoom-in')}
        title={selectMode ? '선택' : `${item.name} 미리보기`}
      >
        <div className="relative flex aspect-square w-full flex-col items-center justify-center overflow-hidden rounded border border-border bg-muted/50">
          {thumbSrc ? (
            // eslint-disable-next-line @next/next/no-img-element -- 인증 쿠키 썸네일
            <img
              src={thumbSrc}
              alt=""
              decoding="async"
              className="h-full w-full object-cover"
              onError={() => setThumbFailed(true)}
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
              {isImage ? (
                <ImageIcon className="h-5 w-5" aria-hidden />
              ) : (
                <FileText className="h-5 w-5" aria-hidden />
              )}
              <span className="text-[10px] font-semibold">
                {isImage
                  ? '이미지'
                  : isPdf
                    ? 'PDF'
                    : item.previewKind === 'excel'
                      ? '엑셀'
                      : '파일'}
              </span>
            </div>
          )}
          {selectMode ? (
            <span className="absolute left-1 top-1 text-foreground">
              {selected ? (
                <CheckSquare className="h-4 w-4 rounded bg-background" aria-hidden />
              ) : (
                <Square className="h-4 w-4 rounded bg-background" aria-hidden />
              )}
            </span>
          ) : null}
        </div>
        <p className="mt-1 truncate text-[10px] text-muted-foreground" title={item.name}>
          {item.name}
        </p>
      </button>
      {!selectMode ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-end gap-1 p-1 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            className="pointer-events-auto inline-flex h-6 w-6 items-center justify-center rounded bg-background/95 text-foreground shadow ring-1 ring-border hover:text-primary"
            title="다운로드"
            onClick={onDownload}
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
          </button>
          <button
            type="button"
            className="pointer-events-auto inline-flex h-6 w-6 items-center justify-center rounded bg-background/95 text-destructive shadow ring-1 ring-border hover:bg-destructive/10"
            title="삭제"
            onClick={onDelete}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  )
}
