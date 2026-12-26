import dns from 'dns'
import net from 'net'
import { CloudRegion, NETWORK_TEST_SAMPLES, NETWORK_TEST_TIMEOUT_MS, RegionResult, sortRegionResults, summarizeLatency } from '../../shared/networkTest'

const PORT = 443
const PAUSE_MS = 80
// All regions at once would slow each other down and spoil the times.
const PARALLEL_REGIONS = 3

export interface NetworkTestDeps {
    lookup: (host: string) => Promise<string>
    /** Time to open a connection in ms, or null if it failed. */
    connect: (address: string) => Promise<number | null>
    pause: () => Promise<void>
}

function lookup(host: string, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) {
        return Promise.reject(new Error('aborted'))
    }
    return new Promise((resolve, reject) => {
        let done = false
        const cleanup = () => {
            clearTimeout(timer)
            signal?.removeEventListener('abort', onAbort)
        }
        const onAbort = () => {
            if (done) return
            done = true
            cleanup()
            reject(new Error('aborted'))
        }
        const timer = setTimeout(() => {
            if (done) return
            done = true
            cleanup()
            reject(new Error('lookup timeout'))
        }, NETWORK_TEST_TIMEOUT_MS)
        signal?.addEventListener('abort', onAbort, { once: true })
        // IPv4 only: every one of these servers has it, and an IPv6 address may be unreachable from this network.
        dns.lookup(host, { family: 4 }, (error, address) => {
            if (done) return
            done = true
            cleanup()
            if (error) reject(error)
            else resolve(address)
        })
    })
}

// Opening a TCP connection takes one round trip. Nothing is sent over it.
function connect(address: string, signal?: AbortSignal): Promise<number | null> {
    if (signal?.aborted) {
        return Promise.resolve(null)
    }
    return new Promise((resolve) => {
        const startedAt = performance.now()
        const socket = net.connect({ host: address, port: PORT })
        let done = false
        const finish = (result: number | null) => {
            if (done) return
            done = true
            clearTimeout(timer)
            signal?.removeEventListener('abort', onAbort)
            socket.destroy()
            resolve(result)
        }
        const onAbort = () => finish(null)
        const timer = setTimeout(() => finish(null), NETWORK_TEST_TIMEOUT_MS)
        signal?.addEventListener('abort', onAbort, { once: true })
        socket.once('connect', () => finish(performance.now() - startedAt))
        // Stays attached: an error after the result must not reach the process as an uncaught one.
        socket.on('error', () => finish(null))
    })
}

function pauseWithAbort(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
        return Promise.resolve()
    }
    return new Promise((resolve) => {
        const onAbort = () => {
            clearTimeout(timer)
            resolve()
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort)
            resolve()
        }, PAUSE_MS)
        signal?.addEventListener('abort', onAbort, { once: true })
    })
}

async function firstAddress(hosts: string[], deps: NetworkTestDeps): Promise<string | undefined> {
    for (const host of hosts) {
        try {
            return await deps.lookup(host)
        } catch {
            // This service is not in the region: try the next one.
        }
    }
    return undefined
}

async function testRegion(region: CloudRegion, deps: NetworkTestDeps, signal?: AbortSignal): Promise<RegionResult> {
    const samples: Array<number | null> = []
    if (signal?.aborted) {
        return { name: region.name, active: region.active, ...summarizeLatency(samples) }
    }
    // Looked up once, so the name lookup is not part of the times.
    const address = await firstAddress(region.hosts, deps)
    for (let i = 0; address !== undefined && i < NETWORK_TEST_SAMPLES && !signal?.aborted; i++) {
        if (i > 0) await deps.pause()
        if (signal?.aborted) break
        samples.push(await deps.connect(address))
        // A server that does not answer at all is not worth the whole wait.
        if (i === 1 && samples.every((sample) => sample === null)) break
    }
    return { name: region.name, active: region.active, ...summarizeLatency(samples) }
}

/** Measures how long each region takes to answer, fastest first. It never starts a game session. */
export async function testRegions(
    regions: CloudRegion[],
    deps?: NetworkTestDeps,
    signal?: AbortSignal,
): Promise<RegionResult[]> {
    const activeDeps: NetworkTestDeps = deps ?? {
        lookup: (host) => lookup(host, signal),
        connect: (address) => connect(address, signal),
        pause: () => pauseWithAbort(signal),
    }
    const results: RegionResult[] = []
    const queue = [...regions]
    const worker = async () => {
        while (!signal?.aborted) {
            const region = queue.shift()
            if (region === undefined) break
            results.push(await testRegion(region, activeDeps, signal))
        }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL_REGIONS, regions.length) }, worker))
    return sortRegionResults(results)
}
