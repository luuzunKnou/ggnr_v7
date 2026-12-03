/**
 * 데이터요청 NDJSON 접수 — 연결을 유지한 채 서버 작업만 취소.
 * (fetch abort 시 클라이언트가 먼저 끊겨 «취소 중» 대기가 불가능)
 */
const registry = new Map<string, AbortController>()
/** register 전에 도착한 cancel — 등록 즉시 abort */
const pendingCancelIds = new Set<string>()

export function registerDataRequestCancel(
  cancelId: string,
  controller: AbortController
): void {
  const id = String(cancelId ?? '').trim()
  if (!id) return
  const prev = registry.get(id)
  if (prev && prev !== controller && !prev.signal.aborted) {
    prev.abort()
  }
  registry.set(id, controller)
  if (pendingCancelIds.has(id)) {
    pendingCancelIds.delete(id)
    if (!controller.signal.aborted) controller.abort()
  }
}

export function cancelDataRequestById(cancelId: string): boolean {
  const id = String(cancelId ?? '').trim()
  if (!id) return false
  const ac = registry.get(id)
  if (!ac) {
    pendingCancelIds.add(id)
    return true
  }
  if (!ac.signal.aborted) ac.abort()
  return true
}

export function unregisterDataRequestCancel(cancelId: string): void {
  const id = String(cancelId ?? '').trim()
  if (!id) return
  registry.delete(id)
  pendingCancelIds.delete(id)
}
