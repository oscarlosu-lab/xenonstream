import React from 'react'
import { useRouter } from 'next/router'
import { useTranslation } from 'react-i18next'
import type xPlayer from 'xbox-xcloud-player'
import Ipc from '../../lib/ipc'
import { streamFromServerId } from '../../../shared/kbmPresets'
import { splitHoursMinutes } from '../../../shared/cloudUsage'
import { remindTimeLeft, secondsLeftAt, timeLeftFromMessage, TimeLeftReading, TIME_LEFT_WARN_SECONDS } from '../../../shared/cloudTimeLeft'

/** Cloud play time left, shown with the toolbar and, when it is about to run out, for a moment on its own. */
function CloudTimeLeft({ xPlayer, barVisible }: { xPlayer: xPlayer; barVisible: boolean }) {
    const { t } = useTranslation()
    const router = useRouter()
    const isCloud = streamFromServerId(router.query.serverid).type === 'cloud'
    const [reading, setReading] = React.useState<TimeLeftReading | undefined>(undefined)
    const [now, setNow] = React.useState(() => Date.now())

    React.useEffect(() => {
        const bus = xPlayer?.getEventBus?.()
        if (!isCloud || !bus) return undefined
        const onMessage = (message: unknown) => {
            const seconds = timeLeftFromMessage(message)
            if (seconds === undefined) return
            const at = Date.now()
            setNow(at)
            setReading({ seconds, at })
            Ipc.send('xCloud', 'setCloudTimeLeft', { seconds }).catch(() => undefined)
        }
        bus.on('message', onMessage)
        return () => {
            bus.removeListener('message', onMessage)
        }
    }, [xPlayer, isCloud])

    const known = reading !== undefined
    React.useEffect(() => {
        if (!known) return undefined
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
    }, [known])

    if (!reading) return null
    const seconds = secondsLeftAt(reading, now)
    const reminding = remindTimeLeft(seconds)
    if (!barVisible && !reminding) return null

    const { hours, minutes } = splitHoursMinutes(seconds)
    return (
        <div
            className={ 'component_cloudtimeleft' + (seconds <= TIME_LEFT_WARN_SECONDS ? ' component_cloudtimeleft_low' : '') }
            role={ reminding ? 'status' : undefined }
        >
            <i className="fa-solid fa-clock"></i> { seconds < 60 ? t('cloudUsage.leftLastMinute') : t('cloudUsage.left', { hours, minutes }) }
        </div>
    )
}

export default CloudTimeLeft
