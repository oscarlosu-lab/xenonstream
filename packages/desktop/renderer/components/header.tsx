import React from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/router'
import Ipc from '../lib/ipc'
import { useTranslation } from 'react-i18next'
import { useSettings } from '../context/userContext'
import XenonStreamLogo from '../public/images/logo.png'
import { askConfirm } from '../lib/confirm'

// import { ipcRenderer } from 'electron'

interface HeaderProps {
  hidden?: boolean;
  gamertag: string;
  level: number;
}

function Header({
    hidden = false,
    gamertag,
    level = 0,
}: HeaderProps) {
    const { t } = useTranslation()
    const router = useRouter()
    const { settings } = useSettings()
    // With the console-style Home the cloud rows live on Home, so this tab opens the full library.
    const classicLayout = settings.ui_classic_layout === true
    const xCloudUrl = classicLayout ? '/xcloud/home' : '/xcloud/library'

    // console.log('level:', level)
    const [headerLinks, setHeaderLinks] = React.useState([]);

    function createLinks(level){
        return (level > 1) ? [
            {
                name: classicLayout ? t('header.myConsoles') : t('page.home.title'),
                title: t('header.viewConsoles'),
                url: '/home',
                active: false,
            }, {
                name: t('header.xCloudLibrary'),
                title: t('header.browseXCloudLibrary'),
                url: xCloudUrl,
                active: false,
                // },{
                //   name: 'Debug',
                //   title: 'Debug page',
                //   url: '/debug'
            }, {
                name: t('header.settings'),
                title: t('header.changeSettings'),
                url: '/settings/home',
                active: false,
            }, {
                name: gamertag,
                title: t('header.viewProfile'),
                url: '/profile',
                active: false,
            },
        ] : [
            {
                name: t('header.myConsoles'),
                title: t('header.viewConsoles'),
                url: '/home',
                active: false,
            }, {
                name: t('header.settings'),
                title: t('header.changeSettings'),
                url: '/settings/home',
                active: false,
            }, {
                name: gamertag,
                title: t('header.viewProfile'),
                url: '/profile',
                active: false,
            },
        ]
    }

    // The active entry follows the current page (same first path segment), however the page was opened
    function isActive(url: string) {
        return url.split('/')[1] === router.pathname.split('/')[1]
    }

    function drawMenu() {
        return headerLinks.map((link) => (
            <li key={link.url}>
                <Link href={link.url} title={link.title} className={isActive(link.url) ? 'active' : ''}>{link.name}</Link>
            </li>
        ));
    }

    async function confirmQuit() {
        if(window.XenonStream.isWebUI() === true)
            return

        if(await askConfirm(t('header.quitQuestion'), t('systemMenu.quitAppBtn'))){
            Ipc.send('app', 'quit')
        }
    }

    React.useEffect(() => {
        if (!isNaN(level)) {
            setHeaderLinks(createLinks(level));
        }
    }, [level, t, gamertag, xCloudUrl, classicLayout]);

    return (
        <React.Fragment>
            <div id="component_header" className={hidden === true ? 'disabled' : ''}>
                <button type="button" onClick={ confirmQuit } id="actionBarLogo" title={t('header.home')}>
                    <span className="xs-brand-badge">
                        <Image src={ XenonStreamLogo } width="34" height="34" alt="XenonStream" />
                        <span className="xs-brand-wordmark">XENON<span className="xs-brand-accent">STREAM</span></span>
                    </span>
                </button>

                <ul className="menu">
                    { drawMenu() }
                </ul>
            </div>
        </React.Fragment>
    )
}

export default Header
