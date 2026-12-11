// Keep only title edits, in this tab, until the server confirms the exact value.
export type TitleEdit = { id: string; base: string; next: string; inFlight?: string; at: number }
const expiry = 2 * 60 * 60 * 1000
const max = 100
const validTitle = (value: unknown): value is string => typeof value === 'string' && value.length <= 2048

export function readTitleEdits(key: string): TitleEdit[] {
  try {
    const data: unknown = JSON.parse(sessionStorage.getItem(key) || '[]')
    if (!Array.isArray(data)) return []
    const now = Date.now()
    return data.filter((e): e is TitleEdit => e && typeof e.id === 'string' && e.id.length < 200 &&
      validTitle(e.base) && validTitle(e.next) && (e.inFlight === undefined || validTitle(e.inFlight)) &&
      Number.isFinite(e.at) && e.at <= now && now - e.at < expiry).slice(-max)
  } catch { return [] }
}

export function storeTitleEdits(key: string, edits: TitleEdit[]) {
  try {
    if (edits.length) sessionStorage.setItem(key, JSON.stringify(edits.slice(-max)))
    else sessionStorage.removeItem(key)
  } catch { /* Saving to the server and the unsaved-changes warning still work. */ }
}

type TaskTitles = readonly { id: string; title: string }[]
export function recordTitleEdits(key: string, before: TaskTitles, after: TaskTitles, committed: TaskTitles, pending: TaskTitles) {
  const prior = new Map(before.map(t => [t.id, t.title]))
  const changed = after.filter(t => prior.has(t.id) && prior.get(t.id) !== t.title && validTitle(t.title))
  if (!changed.length) return
  const saved = new Map(committed.map(t => [t.id, t.title]))
  const active = new Map(pending.map(t => [t.id, t.title]))
  let edits = readTitleEdits(key)
  for (const {id, title} of changed) {
    const base = saved.get(id)
    if (!validTitle(base)) continue
    const inFlight = active.get(id)
    edits = edits.filter(e => e.id !== id)
    if (base !== title || (inFlight !== undefined && inFlight !== title)) {
      edits.push({ id, base, next: title, ...(validTitle(inFlight) && inFlight !== base ? { inFlight } : {}), at: Date.now() })
    }
  }
  storeTitleEdits(key, edits)
}

export function confirmTitleEdits(key: string, committed: TaskTitles) {
  const titles = new Map(committed.map(t => [t.id, t.title]))
  const edits = readTitleEdits(key)
  storeTitleEdits(key, edits.flatMap(edit => {
    const title = titles.get(edit.id)
    if (title === edit.next || title === undefined) return []
    if (title === edit.inFlight) return [{ ...edit, base: title, inFlight: undefined }]
    return [edit]
  }))
}
