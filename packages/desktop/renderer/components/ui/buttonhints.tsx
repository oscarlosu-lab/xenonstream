import React from 'react'
import { useRouter } from 'next/router'
import { useTranslation } from 'react-i18next'
import { ButtonHint, HintButton, hintsForRoute, SEARCH_FILLED_EVENT } from '../../../shared/buttonHints'
import { GamepadMenuShortcutPreset } from '../../../shared/gamepadShortcut'

const GLYPH_TEXT: Record<HintButton, string> = {
    a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', view: '⧉', menu: '☰', ls: 'LS', rs: 'RS',
}

function useGamepadConnected(): boolean {
    const [connected, setConnected] = React.useState(false)
    React.useEffect(() => {
        if (typeof navigator === 'undefined' || !navigator.getGamepads) return
        const check = () => {
            const pads = navigator.getGamepads()
            let any = false
            for (let i = 0; i < pads.length; i++) {
                if (pads[i]?.connected) { any = true; break }
            }
            setConnected(any)
        }
        check()
        window.addEventListener('gamepadconnected', check)
        window.addEventListener('gamepaddisconnected', check)
        // Some platforms only report pads after the first button press; re-check slowly.
        const timer = window.setInterval(check, 2000)
        return () => {
            window.removeEventListener('gamepadconnected', check)
            window.removeEventListener('gamepaddisconnected', check)
            window.clearInterval(timer)
        }
    }, [])
    return connected
}

export function Glyph({ button }: { button: HintButton }) {
    return <span className={ `component_buttonhints_glyph component_buttonhints_glyph_${button}` }>{ GLYPH_TEXT[button] }</span>
}

function HintItem({ hint }: { hint: ButtonHint }) {
    const { t } = useTranslation()
    return (
        <span className="component_buttonhints_item">
            { hint.buttons.map((button, index) => (
                <React.Fragment key={ button }>
                    { index > 0 && !hint.pair ? <span className="component_buttonhints_plus">+</span> : null }
                    <Glyph button={ button } />
                </React.Fragment>
            )) }
            <span className="component_buttonhints_label">
                { hint.hold ? t('hints.hold', { action: t(`hints.${hint.label}`) }) : t(`hints.${hint.label}`) }
            </span>
        </span>
    )
}

interface Props {
    preset: GamepadMenuShortcutPreset;
    hidden?: boolean;
}

/** Console-style legend of the buttons that work on the current screen. Shown only while a controller is connected. */
function ButtonHints({ preset, hidden = false }: Props) {
    const router = useRouter()
    const connected = useGamepadConnected()
    const visible = connected && !hidden
    const [searchFilled, setSearchFilled] = React.useState(false)

    React.useEffect(() => {
        const onFilled = (event: Event) => setSearchFilled((event as CustomEvent<boolean>).detail === true)
        window.addEventListener(SEARCH_FILLED_EVENT, onFilled)
        return () => window.removeEventListener(SEARCH_FILLED_EVENT, onFilled)
    }, [])

    React.useEffect(() => {
        if (typeof document === 'undefined') return
        document.body.classList.toggle('xs-buttonhints-visible', visible)
        return () => { document.body.classList.remove('xs-buttonhints-visible') }
    }, [visible])

    if (!visible) return null
    const hints = hintsForRoute(router.pathname, preset, searchFilled)

    return (
        <div className="component_buttonhints" role="note" aria-label="Controller buttons">
            { hints.map((hint) => <HintItem key={ hint.label } hint={ hint } />) }
        </div>
    )
}

export default ButtonHints
