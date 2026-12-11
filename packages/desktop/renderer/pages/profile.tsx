import React from 'react'
import Head from 'next/head'
import Link from 'next/link'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import Ipc from '../lib/ipc'
import Card from '../components/ui/card'

interface CachedUser {
    gamertag?: string
    gamerpic?: string
    gamerscore?: string
}

function Profile() {
    const { t } = useTranslation()
    const [user, setUser] = React.useState<CachedUser>({})

    React.useEffect(() => {
        let alive = true
        Ipc.send('app', 'loadCachedUser').then((cached) => {
            if (alive && cached && typeof cached === 'object') setUser(cached as CachedUser)
        }).catch(() => undefined)
        return () => { alive = false }
    }, [])

    return (
        <React.Fragment>
            <Head>
                <title>XenonStream - { t('profile.title') }</title>
            </Head>

            <div className="page_profile" style={{ paddingTop: 20 }}>
                <Card>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 32, padding: 20 }}>
                        <div className="component_auth_profile_gamerpic">
                            { user.gamerpic ? <Image src={ user.gamerpic } alt={ user.gamertag || '' } width={ 100 } height={ 100 } className="component_auth_profile_gamerpic_img" /> : null }
                        </div>
                        <div>
                            <h1 style={{ paddingBottom: 5 }}>{ user.gamertag }</h1>
                            { user.gamerscore !== undefined ? <p>{ t('settings.about.gamerscore') }: { user.gamerscore }</p> : null }
                            <p style={{ marginTop: 16 }}>
                                <Link href="/settings/home" className="btn btn-primary" data-gamepad-initial-focus="">
                                    { t('profile.manageAccount') }
                                </Link>
                            </p>
                        </div>
                    </div>
                </Card>
            </div>
        </React.Fragment>
    )
}

export default Profile
