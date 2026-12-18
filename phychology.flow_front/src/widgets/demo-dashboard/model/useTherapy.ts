import { useCallback, useEffect, useRef, useState } from 'react'
import { mockTherapyService } from './mockService'
import type { Snapshot, TherapyService } from './types'
export function useTherapy(service: TherapyService = mockTherapyService) {
  const [data, setData] = useState<Snapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const reload = useCallback(async () => {
    setLoading(true); setError(false)
    try { setData(await service.load()) } catch { setError(true) } finally { setLoading(false) }
  }, [service])
  useEffect(() => {
    let active = true
    service.load().then(value => { if (active) setData(value) }).catch(() => { if (active) setError(true) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [service])
  async function mutate(action: () => Promise<Snapshot>) {
    if (locked.current) return false
    locked.current = true; setBusy(true); setError(false)
    try { setData(await action()); return true } catch { setError(true); return false } finally { locked.current = false; setBusy(false) }
  }
  return { data, loading, error, busy, reload, mutate, service }
}

