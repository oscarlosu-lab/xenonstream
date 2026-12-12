import React from 'react'
import { CatalogSort, normalizeCatalogSort, normalizeOwnershipFilter, OwnershipFilter } from '../../shared/catalogFilters'

export interface CatalogSessionState {
    category: string
    ownership: OwnershipFilter
    query: string
    sort: CatalogSort
}

const DEFAULT_STATE: CatalogSessionState = {
    category: '',
    ownership: 'playable',
    query: '',
    sort: 'default',
}

// Module-level state: survives navigation inside the app for the whole session and resets on restart.
let sessionState: CatalogSessionState = { ...DEFAULT_STATE }

export function getCatalogSessionState(): CatalogSessionState {
    return { ...sessionState }
}

export function updateCatalogSessionState(patch: Partial<CatalogSessionState>): CatalogSessionState {
    const next = { ...sessionState, ...patch }
    next.ownership = normalizeOwnershipFilter(next.ownership)
    next.category = typeof next.category === 'string' ? next.category : ''
    next.query = typeof next.query === 'string' ? next.query : ''
    next.sort = normalizeCatalogSort(next.sort)
    sessionState = next
    return getCatalogSessionState()
}

export function resetCatalogSessionState(): CatalogSessionState {
    sessionState = { ...DEFAULT_STATE }
    return getCatalogSessionState()
}

export function useCatalogSessionState(): [CatalogSessionState, (patch: Partial<CatalogSessionState>) => void] {
    const [state, setState] = React.useState<CatalogSessionState>(getCatalogSessionState)
    const update = React.useCallback((patch: Partial<CatalogSessionState>) => {
        setState(updateCatalogSessionState(patch))
    }, [])
    return [state, update]
}
