// Keep automatic Gmail reads on the same cadence in every email view.
// Explicit refresh buttons and opening a view still load immediately.
export const MAIL_REFRESH_INTERVAL_MS = 2 * 60 * 60 * 1000

// Schedule from the last completed read, including a manual refresh. A fixed
// interval can miss that deadline and accidentally wait another two hours.
export function scheduleMailRefresh(refresh: () => Promise<void>, nextAt: () => number) {
  let active = true
  let timer: number
  const schedule = () => {
    const remaining = nextAt() - Date.now()
    timer = window.setTimeout(async () => {
      try { if (Date.now() >= nextAt()) await refresh() } finally { if (active) schedule() }
    }, remaining > 0 ? remaining : MAIL_REFRESH_INTERVAL_MS)
  }
  schedule()
  return () => { active = false; window.clearTimeout(timer) }
}
