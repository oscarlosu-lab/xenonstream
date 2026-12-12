import React from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import Ipc from '../../lib/ipc'
import { useSettings } from '../../context/userContext'
import { cloudUsageStatus, splitHoursMinutes } from '../../../shared/cloudUsage'
import type { TimeLeftReading } from '../../../shared/cloudTimeLeft'

const LEVEL_COLOR = { none: undefined, ok: undefined, warn: '#ff9f1a', over: '#ff4d4d' }

/** Cloud play time this month, optionally against the monthly limit set in Settings. */
function CloudUsage({ compact = false }: { compact?: boolean }) {
    const { t, i18n } = useTranslation()
    const { settings } = useSettings()
    const usage = useQuery('xCloudUsage', () => Ipc.send('xCloud', 'getCloudUsage'), { staleTime: 0, refetchInterval: 60 * 1000 })

    const data = usage.data as { usedSeconds?: number; timeLeft?: TimeLeftReading } | undefined
    const usedSeconds = Number(data?.usedSeconds ?? 0)
    const status = cloudUsageStatus(usedSeconds, settings.xcloud_monthly_limit_hours)
    const { hours, minutes } = splitHoursMinutes(status.usedSeconds)
    const text = status.limitSeconds > 0
        ? t('cloudUsage.usedOfLimit', { hours, minutes, limit: status.limitSeconds / 3600 })
        : t('cloudUsage.used', { hours, minutes })
    const note = status.level === 'over' ? t('cloudUsage.over') : (status.level === 'warn' ? t('cloudUsage.warn') : '')

    // What Xbox said the last time a cloud game ran here: the date tells how fresh it is.
    const left = data?.timeLeft
        ? t('cloudUsage.leftAccount', {
            ...splitHoursMinutes(data.timeLeft.seconds),
            date: new Date(data.timeLeft.at).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' }),
        })
        : ''
    const full = [text, note, left].filter(Boolean).join(' · ')

    if (usage.data === undefined) return null

    if (compact) {
        return (
            <p className="cloud_usage" style={ { margin: 0, padding: '10px 20px 0', fontSize: 14, opacity: 0.85, color: LEVEL_COLOR[status.level] } }>
                <i className="fa-solid fa-cloud"></i>&nbsp; { t('cloudUsage.title') }: { full }
            </p>
        )
    }

    return (
        <span style={ { display: 'block', color: LEVEL_COLOR[status.level] } }>
            { full }
        </span>
    )
}

export default CloudUsage
