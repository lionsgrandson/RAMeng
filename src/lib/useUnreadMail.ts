import {useEffect,useState} from 'react'
import {integrationsApi} from './api'
import {MAIL_REFRESH_INTERVAL_MS,scheduleMailRefresh} from './mailRefresh'

export function useUnreadMail(userId: string, enabled: boolean) {
  const [unreadStale, setUnreadStale] = useState(false)
  const [unreadCount, setUnreadCount] = useState<number | null>(null)
  useEffect(() => {
    if (!enabled) return
    let active = true
    let busy = false, failures = 0, next = 0, historyId = '', reconnectRequired = false
    setUnreadCount(null); setUnreadStale(false)
    const refresh = async () => {
      if (!active || busy || reconnectRequired || !navigator.onLine || document.hidden || Date.now() < next) return
      busy = true
      try {
        const changes=await integrationsApi.mailChanges(historyId)
        if(!active)return
        if(changes.changed || !historyId){const result=await integrationsApi.unreadMail();if(!active)return;setUnreadCount(result.unreadCount);window.dispatchEvent(new Event('rameng-mail-changed'))}
        historyId=changes.historyId;setUnreadStale(false);failures=0;next=Date.now()+MAIL_REFRESH_INTERVAL_MS
      } catch (error) { if(active){setUnreadStale(true);const diagnostic=(error as {diagnostic?: {category?: string}})?.diagnostic;reconnectRequired=diagnostic?.category==='reconnect_required';failures++;next=Date.now()+MAIL_REFRESH_INTERVAL_MS*2**Math.min(failures-1,3)} }
      finally { busy=false }
    }
    const update = (event: Event) => { setUnreadCount((event as CustomEvent<number>).detail); setUnreadStale(false); next = Date.now() + MAIL_REFRESH_INTERVAL_MS }
    const recover = () => { void refresh() }
    const reconnected = () => { reconnectRequired = false; historyId = ''; next = 0; recover() }
    refresh(); const stopTimer = scheduleMailRefresh(refresh, () => next)
    window.addEventListener('rameng-mail-count', update); window.addEventListener('rameng-google-synced', reconnected)
    window.addEventListener('online', recover); document.addEventListener('visibilitychange', refresh)
    return () => { active = false; stopTimer(); window.removeEventListener('rameng-mail-count', update); window.removeEventListener('rameng-google-synced', reconnected); window.removeEventListener('online', recover); document.removeEventListener('visibilitychange', refresh) }
  }, [userId, enabled])
  return {unreadCount,unreadStale}
}
