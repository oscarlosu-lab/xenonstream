import React from 'react'
import { useTranslation } from 'react-i18next'
import type { SharedStreamStatsSnapshot } from '../../lib/streamStats'
import { gpuVideoDecoding } from '../../lib/decoderInfo'
import { averageNetwork, NetworkRating, NetworkSample, rateNetwork } from '../../../shared/networkTest'

export const RATING_COLOR: Record<NetworkRating, string> = { good: '#4ade80', fair: '#ff9f1a', poor: '#ff6b6b' }

// The verdict covers the last seconds: one late packet must not make it jump.
const HISTORY = 10

/** Connection of the running stream, shown while the menu is open. */
function NetworkSummary({ snapshot }: { snapshot?: SharedStreamStatsSnapshot }) {
    const { t } = useTranslation()
    const [samples, setSamples] = React.useState<NetworkSample[]>([])

    React.useEffect(() => {
        if (!snapshot) return
        const jitter = snapshot.video?.jitter
        // Loss and bitrate compare two readings: the first one after opening the menu has neither, only zeros.
        const compared = snapshot.hud.bitrateMbps > 0
        setSamples((previous) => [...previous, {
            latencyMs: snapshot.hud.rttMs,
            jitterMs: typeof jitter === 'number' ? jitter * 1000 : null,
            lossPercent: compared ? snapshot.hud.lossPercent : null,
            bitrateMbps: compared ? snapshot.hud.bitrateMbps : null,
            audioDelayMs: snapshot.audioDelayMs,
        }].slice(-HISTORY))
    }, [snapshot])

    const [gpuDecoding, setGpuDecoding] = React.useState<boolean | null>(null)
    const codec = snapshot?.hud.codec ?? ''
    const width = snapshot?.hud.width ?? 0
    const height = snapshot?.hud.height ?? 0
    const reported = (snapshot?.video as { powerEfficientDecoder?: boolean } | undefined)?.powerEfficientDecoder
    React.useEffect(() => {
        let current = true
        gpuVideoDecoding({ powerEfficientDecoder: reported }, codec, width, height).then((result) => {
            if (current) setGpuDecoding(result)
        })
        return () => { current = false }
    }, [reported, codec, width, height])

    const average = averageNetwork(samples)
    const rating = rateNetwork(average)
    const show = (value: number | null, digits: number, unit: string) => value === null ? '--' : value.toFixed(digits) + unit

    return (
        <div className="xs-sysmenu-section" id="sysmenu_network">
            <h3>
                { t('networkTest.streamTitle') }
                { rating ? <span style={ { color: RATING_COLOR[rating] } }> · { t('networkTest.' + rating) }</span> : null }
            </h3>
            <div className="xs-sysmenu-network">
                <span>{ t('networkTest.latency') } <bdi>{ show(average.latencyMs, 0, ' ms') }</bdi></span>
                <span>{ t('networkTest.jitter') } <bdi>{ show(average.jitterMs, 0, ' ms') }</bdi></span>
                <span>{ t('networkTest.loss') } <bdi>{ show(average.lossPercent, 1, ' %') }</bdi></span>
                <span>{ t('networkTest.bitrate') } <bdi>{ show(average.bitrateMbps, 1, ' Mbps') }</bdi></span>
                <span>{ t('networkTest.audioDelay') } <bdi>{ show(average.audioDelayMs, 0, ' ms') }</bdi></span>
                <span>{ t('networkTest.gpuDecoding') } <bdi>{ gpuDecoding === null ? '--' : t(gpuDecoding ? 'networkTest.available' : 'networkTest.unavailable') }</bdi></span>
            </div>
        </div>
    )
}

export default NetworkSummary
