import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { getDomain, type DomainInfo } from '../services/api'

interface DomainState {
  domain: DomainInfo | null
  loading: boolean
  error: string | null
  reload: () => void
}

const DomainContext = createContext<DomainState | undefined>(undefined)

/** Loads the ShopNest company profile + taxonomy once from GET /api/domain. */
export function DomainProvider({ children }: { children: React.ReactNode }) {
  const [domain, setDomain] = useState<DomainInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    getDomain()
      .then(setDomain)
      .catch((e) => setError(e instanceof Error ? e.message : 'Could not load the company profile'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(load, [load])

  return <DomainContext.Provider value={{ domain, loading, error, reload: load }}>{children}</DomainContext.Provider>
}

export function useDomain(): DomainState {
  const ctx = useContext(DomainContext)
  if (!ctx) throw new Error('useDomain must be used within <DomainProvider>')
  return ctx
}

export function useBrand(): string {
  return useDomain().domain?.company_profile.brand ?? 'ShopNest'
}
