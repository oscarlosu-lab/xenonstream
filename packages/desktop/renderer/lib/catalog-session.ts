import React from 'react'
import {
    CatalogFeature,
    CatalogGeneration,
    CatalogInputFilter,
    CatalogLetter,
    CatalogPlayerMode,
    CatalogSort,
    normalizeCatalogGeneration,
    normalizeCatalogInput,
    normalizeCatalogLetter,
    normalizeCatalogSort,
    normalizeFeatures,
    normalizeOwnershipFilter,
    normalizePlayerModes,
    OwnershipFilter,
} from '../../shared/catalogFilters'

export interface CatalogSessionState {
    category: string
    ownership: OwnershipFilter
    query: string
    sort: CatalogSort
    generation: CatalogGeneration
    letter: CatalogLetter
    input: CatalogInputFilter
    players: CatalogPlayerMode[]
    features: CatalogFeature[]
}

const DEFAULT_STATE: CatalogSessionState = {
    category: '',
    ownership: 'playable',
    query: '',
    sort: 'default',
    generation: 'any',
    letter: '',
    input: 'any',
    players: [],
    features: [],
}

// Module-level state: survives navigation inside the app for the whole session and resets on restart.
let sessionState: CatalogSessionState = { ...DEFAULT_STATE, players: [], features: [] }

function cloneState(state: CatalogSessionState): CatalogSessionState {
    return {
        ...state,
        players: [...state.players],
        features: [...state.features],
    }
}

export function getCatalogSessionState(): CatalogSessionState {
    return cloneState(sessionState)
}

export function updateCatalogSessionState(patch: Partial<CatalogSessionState>): CatalogSessionState {
    const next = { ...sessionState, ...patch }
    next.ownership = normalizeOwnershipFilter(next.ownership)
    next.category = typeof next.category === 'string' ? next.category : ''
    next.query = typeof next.query === 'string' ? next.query : ''
    next.sort = normalizeCatalogSort(next.sort)
    next.generation = normalizeCatalogGeneration(next.generation)
    next.letter = normalizeCatalogLetter(next.letter)
    next.input = normalizeCatalogInput(next.input)
    next.players = normalizePlayerModes(next.players)
    next.features = normalizeFeatures(next.features)
    sessionState = next
    return getCatalogSessionState()
}

export function resetCatalogSessionState(): CatalogSessionState {
    sessionState = { ...DEFAULT_STATE, players: [], features: [] }
    return getCatalogSessionState()
}

export function useCatalogSessionState(): [CatalogSessionState, (patch: Partial<CatalogSessionState>) => void] {
    const [state, setState] = React.useState<CatalogSessionState>(getCatalogSessionState)
    const update = React.useCallback((patch: Partial<CatalogSessionState>) => {
        setState(updateCatalogSessionState(patch))
    }, [])
    return [state, update]
}
