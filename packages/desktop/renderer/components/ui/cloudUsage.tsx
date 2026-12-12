import React from 'react'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import Ipc from '../../lib/ipc'
import { useSettings } from '../../context/userContext'
import { cloudUsageStatus, splitHoursMinutes } from '../../../shared/cloudUsage'

const LEVEL_COLOR = { none: undefined, ok: undefined, warn: '#ff9f1a', over: '#ff4d4d' }

/** Cloud play time this month, optionally against the monthly limit set in Settings. */
function CloudUsage({ compact = false }: { compact?: boolean }) {
    const { t } = useTranslation()
    const { settings } = useSettings()
    const usage = useQuery('xCloudUsage', () => Ipc.send('xCloud', 'getCloudUsage'), { staleTime: 0, refetchInterval: 60 * 1000 })

    const usedSeconds = Number((usage.data as { usedSeconds?: number } | undefined)?.usedSeconds ?? 0)
    const status = cloudUsageStatus(usedSeconds, settings.xcloud_monthly_limit_hours)
    const { hours, minutes } = splitHoursMinutes(status.usedSeconds)
    const text = status.limitSeconds > 0
        ? t('cloudUsage.usedOfLimit', { hours, minutes, limit: status.limitSeconds / 3600 })
        : t('cloudUsage.used', { hours, minutes })
    const note = status.level === 'over' ? t('cloudUsage.over') : (status.level === 'warn' ? t('cloudUsage.warn') : '')

    if (usage.data === undefined) return null

    if (compact) {
        return (
            <p className="cloud_usage" style={ { margin: 0, padding: '10px 20px 0', fontSize: 14, opacity: 0.85, color: LEVEL_COLOR[status.level] } }>
                <i className="fa-solid fa-cloud"></i>&nbsp; { t('cloudUsage.title') }: { text }{ note ? ' · ' + note : '' }
            </p>
        )
    }

    return (
        <span style={ { display: 'block', color: LEVEL_COLOR[status.level] } }>
            { text }{ note ? ' · ' + note : '' }
        </span>
    )
}

export default CloudUsage
