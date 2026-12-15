import '../styles.css'

import React from 'react'
import Head from 'next/head'
import Ipc from '../lib/ipc'
import { useRouter } from 'next/router'
import Header from '../components/header'
import Footer from '../components/footer'
import Auth from '../components/auth'
import SidebarFriends from '../components/sidebar/friends'
import SystemMenuOverlay from '../components/ui/systemmenu'
import TitleOptions from '../components/ui/game/titleoptions'
import ButtonHints from '../components/ui/buttonhints'
import AskDialogHost from '../components/ui/askdialog'
import MainNotices from '../components/ui/mainnotices'
import OnScreenKeyboardHost from '../components/ui/osk/host'
import useGamepadNavigation from '../lib/use-gamepad-navigation'
import { GamepadComboHoldDetector, clampMenuShortcutHoldMs, normalizeMenuShortcutPreset } from '../../shared/gamepadShortcut'
import type { DeviceLogin } from '../../device-login'
import { ASK_DIALOG_EVENT, showNotice } from '../lib/confirm'
import { formatEndDetails, STREAM_END_DIALOG_EVENT } from '../../shared/streamEnd'
import i18n from 'i18next'
import '../lib/i18n'

import { UserProvider, useSettings } from '../context/userContext'
import { LanguageProvider } from '../context/languageContext'

import {
    QueryClient,
    QueryClientProvider,
} from 'react-query'

function GamepadControllerShell({ children }: { children: React.ReactNode }) {
    const router = useRouter()
    const { settings } = useSettings()
    const [appMenuOpen, setAppMenuOpen] = React.useState(false)
    const isStreaming = router.pathname.startsWith('/stream/')
    // The stream page has its own input; the pad drives the app again only while its "session ended" notice or a question is up.
    const [streamEndDialog, setStreamEndDialog] = React.useState(false)
    React.useEffect(() => {
        const onDialog = (event: Event) => setStreamEndDialog((event as CustomEvent<boolean>).detail === true)
        window.addEventListener(STREAM_END_DIALOG_EVENT, onDialog)
        return () => window.removeEventListener(STREAM_END_DIALOG_EVENT, onDialog)
    }, [])
    const [askDialog, setAskDialog] = React.useState(false)
    React.useEffect(() => {
        const onDialog = (event: Event) => setAskDialog((event as CustomEvent<boolean>).detail === true)
        window.addEventListener(ASK_DIALOG_EVENT, onDialog)
        return () => window.removeEventListener(ASK_DIALOG_EVENT, onDialog)
    }, [])
    const shortcutPreset = normalizeMenuShortcutPreset(settings.input_menu_shortcut)
    const holdMs = clampMenuShortcutHoldMs(settings.input_menu_shortcut_hold_ms)

    const handleBack = React.useCallback(() => {
        if (appMenuOpen) {
            setAppMenuOpen(false)
            return
        }
        if (router.pathname !== '/home' && router.pathname !== '/') {
            router.back()
        }
    }, [appMenuOpen, router])

    useGamepadNavigation(router.isReady && (!isStreaming || streamEndDialog || askDialog), {
        routeKey: router.asPath,
        ignoreHeldInput: isStreaming,
        menuShortcutPreset: shortcutPreset,
        onBack: handleBack,
    })

    React.useEffect(() => {
        if (isStreaming) {
            setAppMenuOpen(false)
        }
    }, [isStreaming])

    React.useEffect(() => {
        if (!router.isReady || shortcutPreset === 'disabled' || typeof navigator === 'undefined' || !navigator.getGamepads) {
            return
        }
        const detector = new GamepadComboHoldDetector()
        const timer = window.setInterval(() => {
            if (document.hidden || !document.hasFocus()) {
                detector.reset()
                return
            }
            const res = detector.update(navigator.getGamepads(), shortcutPreset, holdMs, performance.now())
            if (res.triggered) {
                if (isStreaming) {
                    window.dispatchEvent(new CustomEvent('xenonstream:toggle-system-menu'))
                } else {
                    setAppMenuOpen((prev) => !prev)
                }
            }
        }, 32)
        return () => {
            window.clearInterval(timer)
        }
    }, [router.isReady, isStreaming, shortcutPreset, holdMs])

    return (
        <React.Fragment>
            {children}
            <ButtonHints preset={shortcutPreset} hidden={isStreaming || appMenuOpen} />
            <TitleOptions disabled={isStreaming || appMenuOpen} />
            {!isStreaming ? (
                <SystemMenuOverlay
                    mode="app"
                    open={appMenuOpen}
                    onClose={() => setAppMenuOpen(false)}
                />
            ) : null}
            <AskDialogHost />
            <MainNotices hold={isStreaming || !router.isReady} />
            {!isStreaming ? <OnScreenKeyboardHost mode={settings.ui_onscreen_keyboard} /> : null}
        </React.Fragment>
    )
}


// This default export is required in a new `pages/_app.js` file.
export default function MyApp({ Component, pageProps }) {
    const router = useRouter()
    const [queryClient] = React.useState(() => new QueryClient())

    const [loggedIn, setLoginState] = React.useState(false)
    const [prevUserState, setPrevUserState] = React.useState({
        signedIn: false,
        gamertag: '',
        gamerpic: '',
        gamerscore: '',
        level: '',
        recovering: false,
    })
    // const [headerLinks, setHeaderLinks] = React.useState([])
    // const [streamingMode, setStreamingMode] = React.useState(false)
    const [isLoading, setIsLoading] = React.useState(false)
    const [deviceLogin, setDeviceLogin] = React.useState<DeviceLogin | null>(null)

    React.useEffect(() => {
        let isMounted = true
        let autoStreamTimeout: ReturnType<typeof setTimeout> | undefined

        Ipc.send('app', 'loadCachedUser').then((user) => {
            if (!isMounted) {
                return
            }
            setPrevUserState({
                signedIn: user.signedIn,
                gamertag: user.gamertag,
                gamerpic: user.gamerpic,
                gamerscore: user.gamerscore,
                level: user.level,
                recovering: user.recovering === true,
            })
        }).catch(() => {
            // Ignore startup cache read errors
        })

        const authInterval = setInterval(() => {
            console.log('Requesting AuthState...')
            Ipc.send('app', 'getAuthState').then(async (args) => {
                if (!isMounted) {
                    return
                }
                console.log('Received AuthState:', args)
                setIsLoading(args.isAuthenticating)
                const nextLogin = args.isAuthenticating ? await window.XenonStream.getDeviceLogin?.() ?? null : null
                if (!isMounted) {
                    return
                }
                setDeviceLogin((current) => current?.userCode === nextLogin?.userCode &&
                    current?.verificationUri === nextLogin?.verificationUri ? current : nextLogin)

                if(args.isAuthenticating === true){
                    setPrevUserState((prev) => ({ ...prev, ...args.user}))

                } else if(args.isAuthenticated === true && args.user.signedIn === true){
                    clearInterval(authInterval)

                    if(loggedIn === false){
                        Ipc.send('app', 'onUiShown').then((result) => {
                            if (!isMounted) {
                                return
                            }
                            if(result.autoStream !== '')
                                autoStreamTimeout = setTimeout(() => {
                                    router.push('/stream/' + encodeURIComponent(result.autoStream))
                                }, 1000)
                        }).catch(() => {
                            // Ignore onUiShown errors
                        })
                    }

                    setLoginState(true)
                    setPrevUserState((prev) => ({ ...prev, ...args.user}))
                }
            }).catch(() => {
                // Ignore auth polling errors
            })
        }, 500)

        const errorHandler = function(event) {
            console.error('Unhandled rejection (promise: ', event.promise, ', reason: ', event.reason, ').')
            void showNotice({
                message: i18n.t('errors.unexpected'),
                detail: formatEndDetails(event.reason),
                closeLabel: i18n.t('updater.closeBtn'),
            })
        }
        window.addEventListener('unhandledrejection', errorHandler)

        // cleanup this component
        return () => {
            isMounted = false
            window.removeEventListener('unhandledrejection', errorHandler)

            if(autoStreamTimeout !== undefined)
                clearTimeout(autoStreamTimeout)

            if(authInterval)
                clearInterval(authInterval)
        }
    }, [])

    // Shortcut to a game opened while the app was already running. A running game is never interrupted.
    const isStreamPage = router.pathname.startsWith('/stream')
    React.useEffect(() => {
        if(! loggedIn){
            return
        }
        const listener = Ipc.onAction('app', 'onShortcut', () => {
            Ipc.send('app', 'onUiShown').then((result) => {
                if(result.autoStream !== '' && ! isStreamPage){
                    router.push('/stream/'+encodeURIComponent(result.autoStream))
                }
            }).catch(() => {
                // Nothing to open
            })
        })
        return () => Ipc.removeListener('app', listener)
    }, [loggedIn, isStreamPage, router])

    // Cloud gaming did not answer while signing in: show it as soon as the app gets it
    React.useEffect(() => {
        if(! loggedIn || prevUserState.recovering !== true){
            return
        }
        const timer = setInterval(() => {
            Ipc.send('app', 'loadCachedUser').then((user) => {
                if(user.recovering !== true){
                    queryClient.setQueryData('cachedUser', user)
                    setPrevUserState((prev) => ({ ...prev, ...user }))
                }
            }).catch(() => {
                // Try again on the next tick
            })
        }, 3000)
        return () => clearInterval(timer)
    }, [loggedIn, prevUserState.recovering, queryClient])

    // function isStreaming(){
    //     return streamingMode
    // }

    let appBody
    if(loggedIn && prevUserState.gamertag !== ''){
        appBody = (
            <React.Fragment>
                <Header gamertag={ prevUserState.gamertag } level={ parseInt(prevUserState.level) } />

                <div id="app_body">
                    <div id="app_body_container">
                        <Component {...pageProps} />
                    </div>
                </div>

                <div id="app_sidebar" style={{
                    display: 'block',
                }}>
                    <SidebarFriends></SidebarFriends>
                </div>
                <Footer />
            </React.Fragment>)

    } else {
        appBody = (
            <React.Fragment>
                <Auth signedIn={ prevUserState.signedIn} gamertag={ prevUserState.gamertag } gamerpic={ prevUserState.gamerpic } gamerscore={ prevUserState.gamerscore } isLoading={ isLoading } deviceLogin={ deviceLogin } />
            </React.Fragment>)
    }

    return (
        <React.Fragment>
            <Head>
                <title>XenonStream</title>
            </Head>

            <div style={ {
                background: 'radial-gradient(920px 540px at 12% -8%, rgba(16, 185, 129, 0.24), transparent 62%), radial-gradient(760px 480px at 90% 105%, rgba(6, 182, 212, 0.18), transparent 60%), linear-gradient(180deg, #060a0d 0%, #091217 52%, #05090c 100%)',
                width: '100vw',
                height: '100vh',
            }}>
                <QueryClientProvider client={queryClient}>
                    <UserProvider>
                        <LanguageProvider>
                            <GamepadControllerShell>
                                {appBody}
                            </GamepadControllerShell>
                        </LanguageProvider>
                    </UserProvider>
                </QueryClientProvider>
            </div>
        </React.Fragment>
    )
}
