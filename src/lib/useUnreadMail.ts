import {useEffect,useState} from 'react'
import {integrationsApi} from './api'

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
        historyId=changes.historyId;setUnreadStale(false);failures=0;next=Date.now()+60000
      } catch (error) { if(active){setUnreadStale(true);const diagnostic=(error as {diagnostic?: {category?: string}})?.diagnostic;reconnectRequired=diagnostic?.category==='reconnect_required';failures++;next=Date.now()+Math.min(900000,60000*2**Math.min(failures,4))} }
      finally { busy=false }
    }
    const update = (event: Event) => { setUnreadCount((event as CustomEvent<number>).detail); setUnreadStale(false) }
    const recover = () => { next = 0; refresh() }
    const reconnected = () => { reconnectRequired = false; historyId = ''; recover() }
    refresh(); const timer = window.setInterval(refresh, 60000)
    window.addEventListener('rameng-mail-count', update); window.addEventListener('rameng-google-synced', reconnected)
    window.addEventListener('online', recover); document.addEventListener('visibilitychange', refresh)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('rameng-mail-count', update); window.removeEventListener('rameng-google-synced', recover); window.removeEventListener('online', recover); document.removeEventListener('visibilitychange', refresh) }
  }, [userId, enabled])
  return {unreadCount,unreadStale}
}
