'use client'

import { useEffect, useMemo, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import {
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FolderPlus,
  History,
  Link2,
  Lock,
  MapPin,
  Search,
  Shield,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { appFetch, withBasePath } from '@/lib/basePath'
import {
  DEFAULT_PERMS,
  INITIAL_FILES,
  INITIAL_FOLDERS,
  INITIAL_PERMS,
  ME,
  fileIcon,
  latest,
  nowText,
  type DocFile,
  type DocFolder,
  type PermRow,
} from './sharedDocsData'
import { HistoryModal, LocationModal, PermModal, UploadModal, btnGhost, btnPrimary, fieldClass } from './SharedDocsModals'


function subscribeResize(cb: () => void) {
  window.addEventListener('resize', cb)
  return () => window.removeEventListener('resize', cb)
}
function useViewportWidth(): number {
  return useSyncExternalStore(subscribeResize, () => window.innerWidth, () => 1600)
}
const noopSubscribe = () => () => undefined
function useIsClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false)
}

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

/**
 * 공유자료함(시안) — 업무·부서 단위 자료함, 최신본·판 이력, 위치 연결. 지도 영역을 전부 덮는다(#3577).
 * 화면만 있는 시안: 데이터는 sharedDocsData의 가짜 데이터이고 저장하지 않는다.
 */
export function SharedDocsShell({ leftOffsetPx, onTotalWidthChange, onClose }: Props) {
  const viewport = useViewportWidth()
  const isClient = useIsClient()
  const width = Math.max(720, viewport - leftOffsetPx)

  // #3586 지도를 전부 덮는 패널이라 지도 배치(여백)에는 폭을 넘기지 않는다. 화면폭만큼 넘기면 지도 여백이 화면보다 커져 오류가 났다.
  useEffect(() => {
    onTotalWidthChange(0)
  }, [onTotalWidthChange])
  useEffect(() => () => onTotalWidthChange(0), [onTotalWidthChange])

  const [folders, setFolders] = useState<DocFolder[]>(INITIAL_FOLDERS)
  const [files, setFiles] = useState<DocFile[]>(INITIAL_FILES)
  const [perms, setPerms] = useState<Record<string, PermRow[]>>(INITIAL_PERMS)
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(t)
  }, [toast])

  if (!isClient) return null
  return createPortal(
    <div
      className="pointer-events-auto fixed inset-y-0 z-[55] flex min-h-0 flex-col border-r border-border bg-background shadow-lg"
      style={{ left: leftOffsetPx, width }}
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-border px-3 py-2">
        <span className="text-[13px] font-semibold">자료함</span>
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
          화면 시안 · 저장되지 않음
        </span>
        <span className="ml-auto text-[11px] text-muted-foreground">
          {ME.dept} {ME.name}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <DocsBrowser
        folders={folders}
        setFolders={setFolders}
        files={files}
        setFiles={setFiles}
        perms={perms}
        setPerms={setPerms}
        notify={setToast}
      />

      {toast && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded bg-foreground px-3 py-1.5 text-[12px] text-background shadow">
          {toast}
        </div>
      )}
    </div>,
    document.body
  )
}

/* ───────── S1 자료함 메인 ───────── */

type BrowserProps = {
  folders: DocFolder[]
  setFolders: Dispatch<SetStateAction<DocFolder[]>>
  files: DocFile[]
  setFiles: Dispatch<SetStateAction<DocFile[]>>
  perms: Record<string, PermRow[]>
  setPerms: Dispatch<SetStateAction<Record<string, PermRow[]>>>
  notify: (msg: string) => void
}

function DocsBrowser({ folders, setFolders, files, setFiles, perms, setPerms, notify }: BrowserProps) {
  const [folderId, setFolderId] = useState('w1a')
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['w', 'w1', 'd', 's']))
  const [query, setQuery] = useState('')
  const [showOld, setShowOld] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>('f1')
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [modal, setModal] = useState<
    | { kind: 'upload'; target?: DocFile }
    | { kind: 'history'; file: DocFile }
    | { kind: 'location'; file: DocFile }
    | { kind: 'perm'; folder: DocFolder }
    | null
  >(null)

  const folder = folders.find((f) => f.id === folderId) ?? folders[0]
  const isTrash = folder.kind === 'trash'
  const isShared = folder.kind === 'shared' || folders.find((f) => f.id === folder.parentId)?.kind === 'shared'

  const childrenOf = (id: string | null) => folders.filter((f) => f.parentId === id)
  const pathOf = (id: string): DocFolder[] => {
    const out: DocFolder[] = []
    let cur = folders.find((f) => f.id === id)
    while (cur) {
      out.unshift(cur)
      cur = cur.parentId ? folders.find((f) => f.id === cur!.parentId) : undefined
    }
    return out
  }
  /** 업무 자료함(권한·담당 단위) = 경로에서 owner가 있는 첫 폴더 */
  const workRoot = pathOf(folder.id).find((f) => f.owner) ?? null
  const countIn = (id: string): number =>
    files.filter((f) => f.folderId === id && !f.deleted).length + childrenOf(id).reduce((n, c) => n + countIn(c.id), 0)

  const q = query.trim().toLowerCase()
  const list = useMemo(() => {
    if (isTrash) return files.filter((f) => f.deleted)
    if (q) {
      return files.filter(
        (f) =>
          !f.deleted &&
          (f.name.toLowerCase().includes(q) ||
            f.versions.some((v) => v.memo.toLowerCase().includes(q)) ||
            (f.location?.label.toLowerCase().includes(q) ?? false) ||
            (f.approvalNo?.toLowerCase().includes(q) ?? false))
      )
    }
    return files.filter((f) => f.folderId === folderId && !f.deleted)
  }, [files, folderId, q, isTrash])
  const subFolders = q || isTrash ? [] : childrenOf(folderId)

  const selected = files.find((f) => f.id === selectedId) ?? null

  const toggleExpand = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const openFolder = (id: string) => {
    setFolderId(id)
    setQuery('')
    setChecked(new Set())
    setSelectedId(null)
    setExpanded((s) => new Set([...s, ...pathOf(id).map((p) => p.id)]))
  }

  const addFolder = () => {
    const name = window.prompt('새 폴더 이름')?.trim()
    if (!name) return
    const id = `nf${Date.now()}`
    setFolders((fs) => [...fs, { id, parentId: folderId, name, kind: folder.kind }])
    setExpanded((s) => new Set([...s, folderId]))
    notify(`"${name}" 폴더를 만들었습니다`)
  }

  const moveToTrash = (ids: string[]) => {
    const today = nowText().slice(0, 10)
    setFiles((fs) => fs.map((f) => (ids.includes(f.id) ? { ...f, deleted: today } : f)))
    setChecked(new Set())
    if (selectedId && ids.includes(selectedId)) setSelectedId(null)
    notify(`${ids.length}건을 휴지통으로 옮겼습니다 (30일 뒤 지워짐)`)
  }

  const restore = (id: string) => {
    setFiles((fs) => fs.map((f) => (f.id === id ? { ...f, deleted: undefined } : f)))
    notify('되살렸습니다')
  }

  const download = (f: DocFile, no?: number) =>
    notify(`시안이라 내려받지 않습니다 · ${f.name} v${no ?? latest(f).no}`)

  // #3590 한글·엑셀로 바로 열기: 열기 표를 받아 ggnr-open:// 로 PC 도우미를 부르고, 도우미가 받아 가지 않으면 설치 안내를 띄운다
  const [installOpen, setInstallOpen] = useState(false)
  const [watched, setWatched] = useState<string[]>([])

  const openInApp = async (f: DocFile) => {
    const app = appLabel(f.name) ?? '프로그램'
    try {
      const res = await appFetch('/api/shared-docs/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: f.id, name: f.name, baseNo: latest(f).no }),
      })
      const j = (await res.json()) as { token?: string; launchUrl?: string; error?: string }
      if (!res.ok || !j.token || !j.launchUrl) throw new Error(j.error ?? '열기 표를 만들지 못했습니다')
      window.location.href = j.launchUrl
      notify(`${app}에서 여는 중입니다…`)
      for (let i = 0; i < 8; i++) {
        await new Promise((r) => setTimeout(r, 1000))
        const s = await appFetch(`/api/shared-docs/open?t=${encodeURIComponent(j.token)}`)
        const sj = (await s.json()) as { helperSeen?: boolean }
        if (sj.helperSeen) {
          setFiles((fs) => fs.map((x) => (x.id === f.id ? { ...x, editingBy: ME.name } : x)))
          setWatched((w) => (w.includes(f.id) ? w : [...w, f.id]))
          notify(`${app}에서 열었습니다. 저장하면 새 판으로 올라갑니다`)
          return
        }
      }
      setInstallOpen(true)
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e))
    }
  }

  useEffect(() => {
    if (!watched.length) return
    const tick = async () => {
      try {
        const res = await appFetch(`/api/shared-docs/open?ids=${watched.join(',')}`)
        if (!res.ok) return
        const j = (await res.json()) as { versions?: Record<string, { no: number; date: string; size: string }[]> }
        const got = j.versions ?? {}
        setFiles((fs) =>
          fs.map((f) => {
            const add = (got[f.id] ?? []).filter((v) => v.no > latest(f).no)
            if (!add.length) return f
            return {
              ...f,
              versions: [
                ...f.versions,
                ...add.map((v) => ({ no: v.no, date: v.date, by: ME.name, memo: `${appLabel(f.name) ?? ''}에서 저장`, size: v.size })),
              ],
            }
          })
        )
      } catch {
        /* 다음 차례에 다시 본다 */
      }
    }
    const h = setInterval(tick, 3000)
    return () => clearInterval(h)
  }, [watched, setFiles])

  return (
    <div className="flex min-h-0 flex-1">
      {/* 왼쪽: 자료함 나무 */}
      <div className="flex w-[250px] shrink-0 flex-col border-r border-border">
        <div className="p-2">
          <div className="relative">
            <Search className="absolute left-2 top-1.5 h-3.5 w-3.5 text-muted-foreground" />
            <input
              className={cn(fieldClass, 'pl-7')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="파일·바뀐 내용·시설번호 검색"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-1 pb-2 text-[12px]">
          {childrenOf(null).map((root) => (
            <TreeNode
              key={root.id}
              node={root}
              depth={0}
              childrenOf={childrenOf}
              expanded={expanded}
              toggle={toggleExpand}
              activeId={q ? '' : folderId}
              onOpen={openFolder}
              countOf={(id) => (id === 't' ? files.filter((f) => f.deleted).length : countIn(id))}
            />
          ))}
        </div>
      </div>

      {/* 가운데: 파일 목록 */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="shrink-0 border-b border-border px-3 py-2">
          <div className="mb-1.5 text-[11px] text-muted-foreground">
            {q ? (
              <>
                전체에서 &quot;{query}&quot; 검색 · {list.length}건
              </>
            ) : (
              pathOf(folderId).map((p, i, arr) => (
                <span key={p.id}>
                  <button type="button" className="hover:text-foreground hover:underline" onClick={() => openFolder(p.id)}>
                    {p.name}
                  </button>
                  {i < arr.length - 1 && ' › '}
                </span>
              ))
            )}
          </div>
          {!isTrash && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                className={btnPrimary}
                disabled={!!q || isShared || folder.parentId === null}
                onClick={() => setModal({ kind: 'upload' })}
              >
                <Upload className="h-3.5 w-3.5" /> 올리기
              </button>
              <button type="button" className={btnGhost} disabled={!!q || isShared} onClick={addFolder}>
                <FolderPlus className="h-3.5 w-3.5" /> 새 폴더
              </button>
              <button
                type="button"
                className={btnGhost}
                disabled={!workRoot}
                onClick={() => workRoot && setModal({ kind: 'perm', folder: workRoot })}
                title={workRoot ? `${workRoot.name} 권한` : '업무 자료함을 고르면 권한을 정할 수 있습니다'}
              >
                <Shield className="h-3.5 w-3.5" /> 권한
              </button>
              <label className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
                <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} />
                지난 판도 보기
              </label>
            </div>
          )}
          {isShared && (
            <div className="mt-1.5 text-[11px] text-muted-foreground">다른 부서가 공유한 자료입니다. 보기만 할 수 있습니다.</div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead className="sticky top-0 bg-muted/60 text-[11px] text-muted-foreground">
              <tr className="text-left">
                <th className="w-8 px-2 py-1.5" />
                <th className="py-1.5 font-medium">이름</th>
                <th className="w-12 py-1.5 font-medium">판</th>
                <th className="w-20 py-1.5 font-medium">수정자</th>
                <th className="w-32 py-1.5 font-medium">{isTrash ? '지운 날' : '수정일'}</th>
                <th className="w-28 py-1.5 font-medium">위치</th>
              </tr>
            </thead>
            <tbody>
              {subFolders.map((sf) => (
                <tr
                  key={sf.id}
                  className="cursor-pointer border-b border-border/60 hover:bg-muted/40"
                  onDoubleClick={() => openFolder(sf.id)}
                  onClick={() => openFolder(sf.id)}
                >
                  <td className="px-2 py-1.5" />
                  <td className="py-1.5">📁 {sf.name}</td>
                  <td />
                  <td className="py-1.5 text-muted-foreground">{sf.owner ?? ''}</td>
                  <td className="py-1.5 text-muted-foreground">{countIn(sf.id)}건</td>
                  <td />
                </tr>
              ))}
              {list.map((f) => {
                const last = latest(f)
                const rows = showOld && !isTrash ? [...f.versions].reverse() : [last]
                return rows.map((ver, i) => (
                  <tr
                    key={`${f.id}-${ver.no}`}
                    className={cn(
                      'cursor-pointer border-b border-border/60 hover:bg-muted/40',
                      selectedId === f.id && i === 0 && 'bg-primary/5',
                      i > 0 && 'text-muted-foreground'
                    )}
                    onClick={() => setSelectedId(f.id)}
                  >
                    <td className="px-2 py-1.5">
                      {i === 0 && (
                        <input
                          type="checkbox"
                          checked={checked.has(f.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            setChecked((s) => {
                              const n = new Set(s)
                              if (e.target.checked) n.add(f.id)
                              else n.delete(f.id)
                              return n
                            })
                          }
                        />
                      )}
                    </td>
                    <td className="py-1.5">
                      {i === 0 ? (
                        <span className="inline-flex items-center gap-1">
                          {f.approvalNo ? <Link2 className="h-3.5 w-3.5 text-primary" /> : <span>{fileIcon(f.name, !!f.photoCount)}</span>}
                          <span className={cn(f.approvalNo && 'text-primary')}>
                            {f.approvalNo ? `결재문서 ${f.approvalNo} · ${f.name}` : f.name}
                          </span>
                          {f.photoCount ? <span className="text-muted-foreground">({f.photoCount}장)</span> : null}
                          {f.editingBy && (
                            <span
                              className="ml-1 inline-flex items-center gap-0.5 rounded bg-amber-100 px-1 text-[10px] text-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
                              title="내려받아 고치는 중입니다. 잠그지는 않습니다."
                            >
                              <Lock className="h-2.5 w-2.5" /> {f.editingBy} 수정 중
                            </span>
                          )}
                          {q && (
                            <span className="ml-1 text-[10px] text-muted-foreground">
                              · {pathOf(f.folderId).map((p) => p.name).slice(1).join(' › ')}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="pl-5">└ {ver.memo}</span>
                      )}
                    </td>
                    <td className="py-1.5">
                      {f.approvalNo ? '-' : `v${ver.no}`}
                      {i === 0 && !f.approvalNo && f.versions.length > 1 && !isTrash && (
                        <span className="ml-0.5 text-[10px] text-primary">●</span>
                      )}
                    </td>
                    <td className="py-1.5">{ver.by}</td>
                    <td className="py-1.5">{isTrash ? f.deleted : ver.date}</td>
                    <td className="py-1.5">
                      {i === 0 && f.location && (
                        <span className="inline-flex items-center gap-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                          <MapPin className="h-3 w-3" /> {f.location.count}건
                        </span>
                      )}
                      {isTrash && i === 0 && (
                        <button
                          type="button"
                          className="inline-flex items-center gap-0.5 text-[11px] text-primary hover:underline"
                          onClick={(e) => {
                            e.stopPropagation()
                            restore(f.id)
                          }}
                        >
                          <Undo2 className="h-3 w-3" /> 되살리기
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              })}
              {subFolders.length === 0 && list.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    {q ? '찾은 자료가 없습니다' : '자료가 없습니다. [올리기]로 파일을 넣으세요.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {!isTrash && (
          <div className="flex shrink-0 items-center gap-1.5 border-t border-border px-3 py-1.5 text-[11px]">
            <span className="text-muted-foreground">선택 {checked.size}건</span>
            <button
              type="button"
              className={btnGhost}
              disabled={checked.size === 0}
              onClick={() => notify(`시안이라 내려받지 않습니다 · ${checked.size}건`)}
            >
              <Download className="h-3.5 w-3.5" /> 내려받기
            </button>
            <button
              type="button"
              className={btnGhost}
              disabled={checked.size === 0 || isShared}
              onClick={() => moveToTrash(Array.from(checked))}
            >
              <Trash2 className="h-3.5 w-3.5" /> 삭제
            </button>
            <span className="ml-auto text-muted-foreground">목록은 최신본만 보입니다. ● 표시는 지난 판이 있는 파일입니다.</span>
          </div>
        )}
      </div>

      {/* 오른쪽: 파일 정보 */}
      <div className="flex w-[270px] shrink-0 flex-col border-l border-border">
        {selected ? (
          <FileDetail
            file={selected}
            readOnly={isShared || !!selected.deleted}
            folderPath={pathOf(selected.folderId).map((p) => p.name).slice(1).join(' › ')}
            onDownload={() => download(selected)}
            onNewVersion={() => setModal({ kind: 'upload', target: selected })}
            onHistory={() => setModal({ kind: 'history', file: selected })}
            onLocation={() => setModal({ kind: 'location', file: selected })}
            onShowMap={() => notify(`시안: 지도에서 ${selected.location?.label ?? ''} 위치로 이동합니다`)}
            onDelete={() => moveToTrash([selected.id])}
            openLabel={appLabel(selected.name)}
            onOpenApp={() => openInApp(selected)}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center p-4 text-center text-[12px] text-muted-foreground">
            파일을 누르면 판·위치·결재 정보가 여기에 나옵니다
          </div>
        )}
      </div>

      {modal?.kind === 'upload' && (
        <UploadModal
          folder={modal.target ? folders.find((f) => f.id === modal.target!.folderId) ?? folder : folder}
          folderFiles={files.filter((f) => f.folderId === (modal.target?.folderId ?? folderId) && !f.deleted)}
          presetTarget={modal.target}
          onClose={() => setModal(null)}
          onSubmit={({ items, memo, location }) => {
            const when = nowText()
            const targetFolder = modal.target?.folderId ?? folderId
            setFiles((fs) => {
              let next = [...fs]
              for (const it of items) {
                if (it.asVersionOf) {
                  next = next.map((f) =>
                    f.id === it.asVersionOf
                      ? {
                          ...f,
                          editingBy: undefined,
                          versions: [
                            ...f.versions,
                            { no: latest(f).no + 1, date: when, by: ME.name, memo: memo || '수정', size: it.size },
                          ],
                        }
                      : f
                  )
                } else {
                  next.push({
                    id: `nf${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
                    folderId: targetFolder,
                    name: it.name,
                    versions: [{ no: 1, date: when, by: ME.name, memo: memo || '최초', size: it.size }],
                    location: location ? { label: location, count: 1 } : undefined,
                  })
                }
              }
              return next
            })
            const vCount = items.filter((i) => i.asVersionOf).length
            notify(`올렸습니다 · 새 파일 ${items.length - vCount}건, 새 판 ${vCount}건`)
            setModal(null)
          }}
        />
      )}
      {modal?.kind === 'history' && (
        <HistoryModal
          file={files.find((f) => f.id === modal.file.id) ?? modal.file}
          onClose={() => setModal(null)}
          onRestore={(no) => {
            const f = files.find((x) => x.id === modal.file.id)!
            if (no < 0) {
              download(f, -no)
              return
            }
            const src = f.versions.find((x) => x.no === no)!
            setFiles((fs) =>
              fs.map((x) =>
                x.id === f.id
                  ? {
                      ...x,
                      versions: [
                        ...x.versions,
                        { no: latest(x).no + 1, date: nowText(), by: ME.name, memo: `v${no}으로 되돌림`, size: src.size },
                      ],
                    }
                  : x
              )
            )
            notify(`v${no}을 복사해 v${latest(f).no + 1}로 올렸습니다`)
          }}
        />
      )}
      {modal?.kind === 'location' && (
        <LocationModal
          file={modal.file}
          onClose={() => setModal(null)}
          onSubmit={(label, count) => {
            setFiles((fs) => fs.map((f) => (f.id === modal.file.id ? { ...f, location: { label, count } } : f)))
            notify(`위치를 연결했습니다 · ${label}`)
            setModal(null)
          }}
        />
      )}
      {installOpen && <InstallHelperModal onClose={() => setInstallOpen(false)} />}
      {modal?.kind === 'perm' && (
        <PermModal
          folder={modal.folder}
          rows={perms[modal.folder.id] ?? DEFAULT_PERMS}
          onClose={() => setModal(null)}
          onSubmit={(rows) => {
            setPerms((p) => ({ ...p, [modal.folder.id]: rows }))
            notify('권한을 저장했습니다 (시안)')
            setModal(null)
          }}
        />
      )}
    </div>
  )
}

function TreeNode({
  node,
  depth,
  childrenOf,
  expanded,
  toggle,
  activeId,
  onOpen,
  countOf,
}: {
  node: DocFolder
  depth: number
  childrenOf: (id: string | null) => DocFolder[]
  expanded: Set<string>
  toggle: (id: string) => void
  activeId: string
  onOpen: (id: string) => void
  countOf: (id: string) => number
}) {
  const kids = childrenOf(node.id)
  const open = expanded.has(node.id)
  const isRoot = depth === 0
  return (
    <div>
      <div
        className={cn(
          'flex cursor-pointer items-center gap-1 rounded py-1 pr-1.5 hover:bg-muted/60',
          activeId === node.id && 'bg-primary/10 font-semibold text-primary',
          isRoot && 'mt-1 text-[11px] font-semibold text-muted-foreground'
        )}
        style={{ paddingLeft: 4 + depth * 14 }}
        onClick={() => {
          if (isRoot && node.kind !== 'trash') toggle(node.id)
          else onOpen(node.id)
        }}
      >
        {kids.length > 0 ? (
          <span
            onClick={(e) => {
              e.stopPropagation()
              toggle(node.id)
            }}
            className="text-muted-foreground"
          >
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </span>
        ) : (
          <span className="w-3.5" />
        )}
        <span className="truncate">
          {node.kind === 'trash' ? '🗑 ' : !isRoot ? '📁 ' : ''}
          {node.name}
        </span>
        {!isRoot || node.kind === 'trash' ? (
          <span className="ml-auto text-[10px] font-normal text-muted-foreground">{countOf(node.id)}</span>
        ) : null}
      </div>
      {open &&
        kids.map((k) => (
          <TreeNode
            key={k.id}
            node={k}
            depth={depth + 1}
            childrenOf={childrenOf}
            expanded={expanded}
            toggle={toggle}
            activeId={activeId}
            onOpen={onOpen}
            countOf={countOf}
          />
        ))}
    </div>
  )
}

function FileDetail({
  file,
  readOnly,
  folderPath,
  onDownload,
  onNewVersion,
  onHistory,
  onLocation,
  onShowMap,
  onDelete,
  openLabel,
  onOpenApp,
}: {
  file: DocFile
  readOnly: boolean
  folderPath: string
  onDownload: () => void
  onNewVersion: () => void
  onHistory: () => void
  onLocation: () => void
  onShowMap: () => void
  onDelete: () => void
  openLabel: string | null
  onOpenApp: () => void
}) {
  const last = latest(file)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-3 text-[12px]">
      <div className="mb-1 break-all text-[13px] font-semibold">
        {file.approvalNo ? '🔗 ' : `${fileIcon(file.name, !!file.photoCount)} `}
        {file.name}
      </div>
      <div className="mb-3 text-[11px] text-muted-foreground">{folderPath}</div>

      {file.approvalNo ? (
        <Section title="결재문서 연결">
          <div className="text-primary">{file.approvalNo}</div>
          <div className="text-[11px] text-muted-foreground">
            결재가 끝난 문서는 파일을 다시 올리지 않고 온나라 문서번호만 연결합니다.
          </div>
        </Section>
      ) : (
        <Section title={`판 v${last.no}${file.versions.length > 1 ? ' (최신)' : ''}`}>
          <div>
            {last.date} · {last.by}
          </div>
          <div className="mt-0.5 rounded bg-muted/50 px-2 py-1">&quot;{last.memo}&quot;</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            크기 {last.size}
            {file.versions.length > 1 && ` · 지난 판 ${file.versions.length - 1}개 보관`}
          </div>
          {file.editingBy && (
            <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
              <Lock className="mr-0.5 inline h-3 w-3" />
              {file.editingBy}님이 내려받아 고치는 중입니다
            </div>
          )}
        </Section>
      )}

      <Section title="위치">
        {file.location ? (
          <button type="button" className="inline-flex items-center gap-1 text-emerald-700 hover:underline dark:text-emerald-400" onClick={onShowMap}>
            <MapPin className="h-3.5 w-3.5" /> {file.location.label}
          </button>
        ) : (
          <span className="text-muted-foreground">연결 안 됨</span>
        )}
      </Section>

      {file.deleted && (
        <Section title="휴지통">
          <span className="text-muted-foreground">{file.deleted}에 지움 · 30일 뒤 완전히 지워집니다</span>
        </Section>
      )}

      <div className="mt-auto flex flex-col gap-1.5 pt-3">
        {openLabel && !readOnly && !file.approvalNo && (
          <button type="button" className={btnPrimary} onClick={onOpenApp}>
            <ExternalLink className="h-3.5 w-3.5" /> {openLabel}로 열기
          </button>
        )}
        {!file.approvalNo && (
          <button type="button" className={btnGhost} onClick={onDownload}>
            <Download className="h-3.5 w-3.5" /> 내려받기 (v{last.no})
          </button>
        )}
        {!file.approvalNo && !readOnly && (
          <button type="button" className={btnPrimary} onClick={onNewVersion}>
            <Upload className="h-3.5 w-3.5" /> 새 판 올리기
          </button>
        )}
        {!file.approvalNo && (
          <button type="button" className={btnGhost} onClick={onHistory}>
            <History className="h-3.5 w-3.5" /> 판 이력 (v1~v{last.no})
          </button>
        )}
        {!readOnly && (
          <button type="button" className={btnGhost} onClick={onLocation}>
            <MapPin className="h-3.5 w-3.5" /> 위치 연결
          </button>
        )}
        {!readOnly && (
          <button type="button" className={cn(btnGhost, 'text-destructive')} onClick={onDelete}>
            <Trash2 className="h-3.5 w-3.5" /> 휴지통으로
          </button>
        )}
      </div>
    </div>
  )
}

/** #3590 한글·엑셀 열기 도우미 설치 안내 (처음 한 번) */
function appLabel(name: string): string | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'hwp' || ext === 'hwpx') return '한글'
  if (ext === 'xlsx' || ext === 'xls') return '엑셀'
  return null
}

function InstallHelperModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30" onClick={onClose}>
      <div
        className="w-[440px] rounded-md border border-border bg-background p-4 text-[12px] shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2 text-[14px] font-semibold">열기 도우미를 설치하세요</div>
        <p className="mb-3 text-muted-foreground">
          한글·엑셀에서 바로 열고, 저장하면 새 판으로 올리려면 이 PC에 열기 도우미가 있어야 합니다. 처음 한 번만 설치합니다.
        </p>
        <ol className="mb-4 list-decimal space-y-1 pl-5">
          <li>아래 [설치 파일 받기]를 누릅니다.</li>
          <li>받은 ggnr-open-setup.cmd를 실행합니다. 관리자 권한은 필요 없습니다.</li>
          <li>이 화면으로 돌아와 다시 [열기]를 누릅니다. 브라우저가 프로그램을 열지 물으면 [열기]를 누릅니다.</li>
        </ol>
        <div className="flex justify-end gap-1.5">
          <button type="button" className={btnGhost} onClick={onClose}>
            닫기
          </button>
          <a className={btnPrimary} href={withBasePath('/api/shared-docs/helper/install')} download>
            <Download className="h-3.5 w-3.5" /> 설치 파일 받기
          </a>
        </div>
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <div className="mb-1 text-[11px] font-semibold text-muted-foreground">{title}</div>
      {children}
    </div>
  )
}
