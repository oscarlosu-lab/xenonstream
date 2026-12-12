import React, { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/router'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import Button from '../button'
import Ipc from '../../../lib/ipc'
import { useSettings } from '../../../context/userContext'
import { GAMEPAD_OPTIONS_EVENT } from '../../../lib/use-gamepad-navigation'
import { isPinned, togglePin } from '../../../../shared/pins'

interface TitleSummary {
    hasEntitlement?: boolean;
    catalogDetails?: { ProductTitle?: string };
}

/** The game tile an event came from, if any (tiles carry `data-title-id`). */
function tileFrom(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element ? target.closest<HTMLElement>('[data-title-id]') : null
}

/**
 * Console-style options for a game tile: ☰ on the pad, or right click.
 * Play, game details and Pin / Unpin to Home.
 */
function TitleOptions({ disabled }: { disabled?: boolean }) {
    const { t } = useTranslation()
    const router = useRouter()
    const { settings, setSettings } = useSettings()
    const [titleId, setTitleId] = useState<string | undefined>(undefined)
    const [copyState, setCopyState] = useState<'copyLaunch' | 'copied' | 'copyFailed'>('copyLaunch')
    const [shortcutState, setShortcutState] = useState<'shortcut' | 'shortcutDone' | 'shortcutFailed'>('shortcut')
    const canShortcut = useQuery('canCreateShortcut', () => Ipc.send('app', 'canCreateShortcut'), { staleTime: Infinity })
    const opener = useRef<HTMLElement | null>(null)

    // Same query key as the tile, so the menu reuses its data with no extra request.
    const title = useQuery<TitleSummary>('titledynamic_titleId_'+titleId, () => Ipc.send('xCloud', 'getTitle', { titleId }), {
        enabled: Boolean(titleId),
        staleTime: 300*1000,
    })

    useEffect(() => {
        if (disabled) return undefined
        const open = (event: Event) => {
            const tile = tileFrom(event.target)
            const id = tile?.getAttribute('data-title-id')
            if (!tile || !id) return
            event.preventDefault()
            opener.current = tile.querySelector<HTMLElement>('[data-gamepad-tile]') ?? tile
            setCopyState('copyLaunch')
            setShortcutState('shortcut')
            setTitleId(id)
        }
        window.addEventListener(GAMEPAD_OPTIONS_EVENT, open)
        window.addEventListener('contextmenu', open)
        return () => {
            window.removeEventListener(GAMEPAD_OPTIONS_EVENT, open)
            window.removeEventListener('contextmenu', open)
        }
    }, [disabled])

    useEffect(() => {
        if (disabled) setTitleId(undefined)
    }, [disabled])

    if (!titleId) return null

    const close = () => {
        setTitleId(undefined)
        const back = opener.current
        opener.current = null
        // Give focus back to the tile, like closing a menu on the console.
        if (back && back.isConnected) window.setTimeout(() => back.focus(), 0)
    }
    const go = (href: string) => {
        setTitleId(undefined)
        opener.current = null
        router.push(href)
    }

    const pinned = isPinned(settings.xcloud_pinned, titleId)
    const name = title.data?.catalogDetails?.ProductTitle || titleId
    const playable = title.data?.hasEntitlement === true

    return (
        <div
            className="component_titleoptions"
            role="dialog"
            aria-modal="true"
            aria-label={ t('tileOptions.label') }
            onMouseDown={ (event) => { if (event.target === event.currentTarget) close() } }
        >
            <div className="component_titleoptions_panel">
                <h2>{ name }</h2>
                { playable ? (
                    <Button
                        label={ <span><i className="fa-solid fa-play"></i>&nbsp; { t('tileOptions.play') }</span> }
                        className="btn-primary"
                        initialFocus={ true }
                        onClick={ () => go('/stream/xcloud_'+titleId) }
                    />
                ) : null }
                <Button
                    label={ <span><i className="fa-solid fa-circle-info"></i>&nbsp; { t('tileOptions.details') }</span> }
                    className={ playable ? 'btn' : 'btn-primary' }
                    initialFocus={ !playable }
                    onClick={ () => go('/xcloud/info/'+titleId) }
                />
                <Button
                    label={ <span><i className="fa-solid fa-thumbtack"></i>&nbsp; { pinned ? t('tileOptions.unpin') : t('tileOptions.pin') }</span> }
                    className="btn"
                    onClick={ () => {
                        setSettings({ ...settings, xcloud_pinned: togglePin(settings.xcloud_pinned, titleId).pins })
                        close()
                    } }
                />
                { playable && canShortcut.data === true ? (
                    <Button
                        label={ <span role="status"><i className="fa-solid fa-desktop"></i>&nbsp; { t('tileOptions.'+shortcutState) }</span> }
                        className="btn"
                        onClick={ () => {
                            Ipc.send('app', 'createShortcut', { titleId, name })
                                .then((created) => setShortcutState(created === true ? 'shortcutDone' : 'shortcutFailed'))
                                .catch(() => setShortcutState('shortcutFailed'))
                        } }
                    />
                ) : null }
                { playable ? (
                    <Button
                        label={ <span role="status"><i className="fa-solid fa-link"></i>&nbsp; { t('tileOptions.'+copyState) }</span> }
                        className="btn"
                        onClick={ () => {
                            Ipc.send('app', 'copyLaunchCommand', { titleId })
                                .then((copied) => setCopyState(copied === true ? 'copied' : 'copyFailed'))
                                .catch(() => setCopyState('copyFailed'))
                        } }
                    />
                ) : null }
                <Button
                    label={ t('tileOptions.close') }
                    className="btn-cancel"
                    dataGamepadCancel={ true }
                    onClick={ close }
                />
            </div>
        </div>
    )
}

export default TitleOptions
