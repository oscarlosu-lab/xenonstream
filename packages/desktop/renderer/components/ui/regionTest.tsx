import React from 'react'
import { useTranslation } from 'react-i18next'
import Button from './button'
import Ipc from '../../lib/ipc'
import { NetworkRating, rateNetwork, regionLabel, RegionResult } from '../../../shared/networkTest'
import { RATING_COLOR } from './networkSummary'

type TestState = { status: 'idle' | 'running' | 'error' } | { status: 'done', regions: RegionResult[] }

function rowRating(region: RegionResult): NetworkRating | undefined {
    const rating = rateNetwork(region)
    // Attempts that got no answer are a bad sign even when the others were quick.
    return rating !== undefined && region.failed > 0 ? 'poor' : rating
}

/** Compares how fast the cloud regions of the account answer. Runs only when the button is pressed. */
function RegionTest() {
    const { t } = useTranslation()
    const [state, setState] = React.useState<TestState>({ status: 'idle' })
    const mounted = React.useRef(true)
    const running = React.useRef(false)
    const runIdRef = React.useRef(0)
    React.useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
            runIdRef.current += 1
            if (running.current) {
                running.current = false
                Promise.resolve(Ipc.send('xCloud', 'cancelTestRegions')).catch(() => {})
            }
        }
    }, [])

    function run() {
        if (state.status === 'running') return
        const runId = ++runIdRef.current
        running.current = true
        setState({ status: 'running' })
        Ipc.send('xCloud', 'testRegions').then((result: { regions?: RegionResult[] }) => {
            if (runId !== runIdRef.current) return
            running.current = false
            if (mounted.current) setState({ status: 'done', regions: result?.regions ?? [] })
        }).catch(() => {
            if (runId !== runIdRef.current) return
            running.current = false
            if (mounted.current) setState({ status: 'error' })
        })
    }

    const regions = state.status === 'done' ? state.regions : []

    return (
        <div className="region_test">
            <label>{ t('networkTest.title') }</label>
            <Button id="region_test_run" className="btn-small" label={ t(state.status === 'running' ? 'networkTest.running' : 'networkTest.run') } onClick={ run } />
            <div role="status">
                { state.status === 'error' ? <p>{ t('networkTest.error') }</p> : null }
                { state.status === 'done' && regions.length === 0 ? <p>{ t('networkTest.noRegions') }</p> : null }
                { regions.length > 0 ? (
                    <ul className="region_test_list">
                        { regions.map((region) => {
                            const rating = rowRating(region)
                            return (
                                <li key={ region.name }>
                                    <span>
                                        <bdi>{ regionLabel(region.name) }</bdi>
                                        { region.active ? <strong> · { t('networkTest.active') }</strong> : null }
                                    </span>
                                    <span style={ { color: rating ? RATING_COLOR[rating] : undefined } }>
                                        { region.latencyMs === null || rating === undefined
                                            ? t('networkTest.noAnswer')
                                            : <><bdi>{ Math.round(region.latencyMs) } ms</bdi> · { t('networkTest.' + rating) }</> }
                                        { region.latencyMs !== null && region.failed > 0 ? ' · ' + t('networkTest.failed', { failed: region.failed, sent: region.sent }) : '' }
                                    </span>
                                </li>
                            )
                        }) }
                    </ul>
                ) : null }
            </div>
            <small>{ t('networkTest.description') }</small>
        </div>
    )
}

export default RegionTest
