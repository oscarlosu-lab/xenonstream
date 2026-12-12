import React from 'react'
import Loader from './loader'
import Card from './card'
import Button from './button'
import { useTranslation } from 'react-i18next'
import { askConfirm } from '../../lib/confirm'

interface StreamPreloadProps {
  onDisconnect?: () => void;
  waitingTime?: number;
  queuePosition?: number;
}

function StreamPreload({
    onDisconnect,
    waitingTime = 0,
    queuePosition = 0,
}: StreamPreloadProps) {
    const { t } = useTranslation()
    const [waitingSeconds, setWaitingSeconds] = React.useState(waitingTime > 0 ? waitingTime : 0)

    React.useEffect(() => {
        if (waitingTime <= 0) {
            return
        }

        let remainingSeconds = waitingTime
        setWaitingSeconds(remainingSeconds)

        const formattedWaitingTime = formatWaitingTime(remainingSeconds)
        const waitingContainer = document.getElementById('component_streamcomponent_waitingtimes')
        if (waitingContainer !== null) {
            waitingContainer.innerHTML = '<div>' + t("streamWindow.estimatedWaitingTimeMessage") + ' ' + '<span id="component_streamcomponent_waitingtimes_seconds">' + formattedWaitingTime + '</span></div>'
        }

        const secondsInterval = setInterval(() => {
            remainingSeconds = Math.max(0, remainingSeconds - 1)
            setWaitingSeconds(remainingSeconds)

            const secondsEl = document.getElementById('component_streamcomponent_waitingtimes_seconds')
            if (secondsEl !== null) {
                secondsEl.innerText = formatWaitingTime(remainingSeconds)
            } else {
                clearInterval(secondsInterval)
            }

            if (remainingSeconds <= 0) {
                clearInterval(secondsInterval)
            }
        }, 1000)

        return () => {
            clearInterval(secondsInterval)
        }
    }, [waitingTime])

    function streamDisconnect(){
        window.history.back()
    }

    async function endStream(){
        // The game may have started while the question was up: the answer still counts, unless the page is another one
        const page = window.location.href
        if(await askConfirm(t('streamWindow.endStreamConfirmMessage'), t('streamWindow.endStreamBtn')) && window.location.href === page){
            onDisconnect?.()
            window.history.back()
        }
    }

    const endStreamRef = React.useRef(endStream)
    endStreamRef.current = endStream

    // The pad belongs to the game from here on, so a long queue could not be left with it: B asks to end the stream.
    React.useEffect(() => {
        // Held from the previous screen until it is let go
        let held = true
        const timer = setInterval(() => {
            const pads = typeof navigator.getGamepads === 'function' ? Array.from(navigator.getGamepads()) : []
            const pressed = pads.some((pad) => pad?.connected && pad.buttons[1]?.pressed)
            if (pressed && !held && document.hasFocus() && document.querySelector('[role="dialog"][aria-modal="true"]') === null) {
                void endStreamRef.current()
            }
            held = pressed
        }, 32)
        return () => clearInterval(timer)
    }, [])

    function formatWaitingTime(rawSeconds: number): string {
        let formattedText = ''

        const hours = Math.floor(rawSeconds / 3600)
        const minutes = Math.floor((rawSeconds % 3600) / 60)
        const seconds = (rawSeconds % 3600) % 60

        if (hours > 0) {
            formattedText += hours + ' ' + t("streamWindow.timeHours") + ', '
        }

        if (minutes > 0) {
            formattedText += minutes + ' ' + t("streamWindow.timeMinutes") + ', '
        }

        if (seconds >= 0) {
            formattedText += seconds + ' ' + t("streamWindow.timeSeconds") + '.'
        }

        if(seconds === 0){
            formattedText += t('streamWindow.itsTakingALittleLonger')
        }

        return formattedText
    }

    return (
        <React.Fragment>
            <div>
                <div id="streamComponent">
                </div>

                <div id="component_streamcomponent_loader">
                    <Card className='padbottom'>
                        <h1>{t("streamWindow.loadingStreamTitle")}</h1>

                        <Loader></Loader>

                        <p>{t("streamWindow.gettingStreamReadyMessage")}</p>
                        <p id="component_streamcomponent_connectionstatus"></p>

                        <p id="component_streamcomponent_waitingtimes"></p>
                        {queuePosition > 0 && <p id="component_streamcomponent_queueposition">{t('streamWindow.queuePositionMessage', { position: queuePosition })}</p>}
                    </Card>
                </div>

                <div id="component_streamcomponent_gamebar">
                    <div id="component_streamcomponent_gamebar_menu">
                        <div style={{
                            width: '25%',
                        }}>
                            <Button label={<span><i className="fa-solid fa-xmark"></i> {t("streamWindow.endStreamBtn")}</span>} title={t("streamWindow.endStreamBtn")} className='btn-cancel' onClick={ () => {
                                endStream()
                            } }></Button> &nbsp;
                            <Button label={<span><i className="fa-solid fa-xmark"></i></span>} title={t("streamWindow.disconnectBtn")} className='btn' onClick={ () => {
                                streamDisconnect()
                            } }></Button>
                        </div>
                    </div>
                </div>
            </div>
        </React.Fragment>
    )
}

export default StreamPreload
