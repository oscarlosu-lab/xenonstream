import { useQuery } from 'react-query'
import Ipc from './ipc'
import { useSettings } from '../context/userContext'
import { takeUnseen } from '../../shared/homeRows'
import { normalizePins } from '../../shared/pins'

function asList(value: unknown): unknown[] {
    return Array.isArray(value) ? value : []
}

/**
 * Data for the console-style Home rows. Every row skips titles already shown above it.
 * Queries share their keys with the rest of the app, so mounting this twice costs no extra requests.
 */
export function useHomeRows(enabled: boolean) {
    const { settings } = useSettings()
    const recent = useQuery('xCloudRecentTitles', () => Ipc.send('xCloud', 'getRecentTitles'), { staleTime: 10*1000, enabled })
    const added = useQuery(['xCloudNewTitles', settings.xcloud_show_non_entitled], () => Ipc.send('xCloud', 'getNewTitles', { showNonEntitled: settings.xcloud_show_non_entitled }), { staleTime: 60*1000, enabled })
    const optimized = useQuery('xCloudOptimizedTitles', () => Ipc.send('xCloud', 'getOptimizedTitles'), { staleTime: 300*1000, enabled })

    const seen = new Set<string>()
    const jumpBackIn = takeUnseen(asList(recent.data), seen)
    const recentlyAdded = takeUnseen(asList(added.data), seen)
    const optimizedTitles = takeUnseen(asList(optimized.data), seen)

    return {
        jumpBackIn: { titles: jumpBackIn, fetched: recent.isFetched },
        // Pins always show in full and in pin order, even when a pinned game was also played recently.
        pinned: { titles: normalizePins(settings.xcloud_pinned), fetched: true },
        recentlyAdded: { titles: recentlyAdded, fetched: added.isFetched },
        optimized: { titles: optimizedTitles, fetched: optimized.isFetched },
    }
}
