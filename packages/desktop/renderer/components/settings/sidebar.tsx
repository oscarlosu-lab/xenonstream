import React from 'react'
import Link from 'next/link'
import {useRouter} from 'next/router'
import { useTranslation } from 'react-i18next'

// LB/RB step through these in order, so a controller can change tab from anywhere on the page.
const SETTINGS_TABS = [
    { path: '/settings/home', label: 'settings.sidebar.about' },
    { path: '/settings/streaming', label: 'settings.sidebar.streaming' },
    { path: '/settings/input', label: 'settings.sidebar.input' },
    { path: '/settings/video', label: 'settings.sidebar.videoAudio' },
    { path: '/settings/webui', label: 'settings.sidebar.webUI' },
    { path: '/settings/debug', label: 'settings.sidebar.debug' },
]

interface SettingsSidebarProps {
  children: any;
}

function SettingsSidebar({
    children,
}: SettingsSidebarProps) {
    const router = useRouter()
    const { t } = useTranslation()
    const activeIndex = SETTINGS_TABS.findIndex(({ path }) => router.pathname.startsWith(path))

    return (
        <React.Fragment>
            <div id="component_settings_sidebar">
                <div id="component_settings_sidebar_menu">
                    <ul>
                        { SETTINGS_TABS.map(({ path, label }, index) => (
                            <li key={ path } className={ index === activeIndex ? 'active' : '' }>
                                <Link
                                    href={ path }
                                    data-gamepad-initial-focus={ index === activeIndex ? '' : undefined }
                                    data-gamepad-page-prev={ index === activeIndex - 1 ? '' : undefined }
                                    data-gamepad-page-next={ activeIndex >= 0 && index === activeIndex + 1 ? '' : undefined }
                                >{ t(label) }</Link>
                            </li>
                        )) }
                    </ul>
                </div>

                <div id="component_settings_sidebar_content">
                    { children }
                </div>
            </div>
        </React.Fragment>
    )
}

export default SettingsSidebar
