export const NETWORK_TEST_SAMPLES = 6
export const NETWORK_TEST_TIMEOUT_MS = 2000

export interface CloudRegion {
    name: string
    /** Servers to measure against; the first one that exists is used. */
    hosts: string[]
    active: boolean
}

export interface LatencySummary {
    /** Median connection time, or null when no attempt worked. */
    latencyMs: number | null
    /** Mean change between one attempt and the next. */
    jitterMs: number | null
    failed: number
    sent: number
}

export interface RegionResult extends LatencySummary {
    name: string
    active: boolean
}

export type NetworkRating = 'good' | 'fair' | 'poor'

/**
 * Public Microsoft servers inside the data centre of a cloud region, in order of preference (no single service covers
 * every region). The region servers of the sign-in answer are no use here: they are only three shared entry points,
 * so they would give every region of a continent the same time.
 */
export function regionHosts(name: string): string[] {
    const region = name.toLowerCase()
    return /^[a-z0-9]{2,40}$/.test(region)
        ? [region + '.api.cognitive.microsoft.com', region + '-0.in.applicationinsights.azure.com']
        : []
}

/** The regions Xbox offers this account, from the sign-in answer. */
export function cloudRegions(raw: unknown): CloudRegion[] {
    if (!Array.isArray(raw)) return []
    const regions: CloudRegion[] = []
    for (const entry of raw) {
        const name = typeof entry?.name === 'string' ? entry.name.trim() : ''
        const hosts = regionHosts(name)
        if (hosts.length === 0 || regions.some((region) => region.name === name)) continue
        regions.push({ name, hosts, active: entry.isDefault === true })
    }
    return regions
}

function round(value: number): number {
    return Math.round(value * 10) / 10
}

/** Sums up the attempts in the order they were made; null is an attempt that failed. */
export function summarizeLatency(samples: Array<number | null>): LatencySummary {
    const times = samples.filter((sample): sample is number => typeof sample === 'number' && Number.isFinite(sample) && sample >= 0)
    const summary = { failed: samples.length - times.length, sent: samples.length }
    if (times.length === 0) {
        return { latencyMs: null, jitterMs: null, ...summary }
    }
    const sorted = [...times].sort((a, b) => a - b)
    const middle = Math.floor(sorted.length / 2)
    const median = sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
    let change = 0
    for (let i = 1; i < times.length; i++) {
        change += Math.abs(times[i] - times[i - 1])
    }
    return {
        latencyMs: round(median),
        jitterMs: times.length > 1 ? round(change / (times.length - 1)) : null,
        ...summary,
    }
}

/** Fastest first; regions that never answered go last. */
export function sortRegionResults<T extends { name: string, latencyMs: number | null }>(results: T[]): T[] {
    return [...results].sort((a, b) =>
        (a.latencyMs ?? Infinity) === (b.latencyMs ?? Infinity)
            ? a.name.localeCompare(b.name)
            : (a.latencyMs ?? Infinity) - (b.latencyMs ?? Infinity))
}

/** How well a connection suits cloud play. The worst of the three values decides; unknown values do not count. */
export function rateNetwork({ latencyMs, jitterMs, lossPercent }: { latencyMs?: number | null, jitterMs?: number | null, lossPercent?: number | null }): NetworkRating | undefined {
    if (typeof latencyMs !== 'number') return undefined
    const jitter = jitterMs ?? 0
    const loss = lossPercent ?? 0
    if (latencyMs > 100 || jitter > 30 || loss > 2) return 'poor'
    if (latencyMs > 50 || jitter > 12 || loss > 0.5) return 'fair'
    return 'good'
}

// Longest first where one word starts with another.
const REGION_WORDS = [
    'Southeast', 'Southwest', 'Northeast', 'Northwest', 'South', 'North', 'East', 'West', 'Central',
    'Australia', 'Brazil', 'Canada', 'Chile', 'Europe', 'France', 'Germany', 'India', 'Indonesia', 'Israel', 'Italy', 'Japan', 'Korea',
    'Malaysia', 'Mexico', 'Norway', 'Poland', 'Qatar', 'Africa', 'Asia', 'Spain', 'Sweden', 'Switzerland', 'Zealand', 'New', 'UAE', 'UK', 'US',
]
const REGION_PATTERN = new RegExp('^(?:(?:' + REGION_WORDS.join('|') + ')|\\d+)+$', 'i')
const REGION_PART = new RegExp(REGION_WORDS.join('|') + '|\\d+', 'gi')

/** "WESTEUROPE" -> "West Europe", "EASTUS2" -> "East US 2". A name with unknown words stays as it is. */
export function regionLabel(name: string): string {
    if (!REGION_PATTERN.test(name)) return name
    return (name.match(REGION_PART) ?? [name])
        .map((part) => REGION_WORDS.find((word) => word.toLowerCase() === part.toLowerCase()) ?? part)
        .join(' ')
}

export interface NetworkSample {
    latencyMs: number | null
    jitterMs: number | null
    lossPercent: number | null
    bitrateMbps: number | null
    audioDelayMs: number | null
}

/** Mean of each value over the samples that have it. */
export function averageNetwork(samples: NetworkSample[]): NetworkSample {
    const mean = (key: keyof NetworkSample) => {
        const values = samples.map((sample) => sample[key]).filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
        return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null
    }
    return { latencyMs: mean('latencyMs'), jitterMs: mean('jitterMs'), lossPercent: mean('lossPercent'), bitrateMbps: mean('bitrateMbps'), audioDelayMs: mean('audioDelayMs') }
}
