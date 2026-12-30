import React from 'react'
import Head from 'next/head'
import Ipc from '../../../lib/ipc'
import Link from 'next/link'
import Image from 'next/image'
import { useRouter } from 'next/router'
import BreadcrumbBar from '../../../components/ui/breadcrumbbar'
import Button from '../../../components/ui/button'
import Loader from '../../../components/ui/loader'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import { useSettings } from '../../../context/userContext'
import { isPinned, togglePin } from '../../../../shared/pins'
import { storeUrl } from '../../../../shared/storeLink'
import { STREAM_PROFILE_IDS, titleStreamProfile, withTitleStreamProfile } from '../../../../shared/streamProfiles'
import TitleBadges from '../../../components/ui/game/titlebadges'



function xCloudInfo() {
    const router = useRouter()
    const productDetails = useQuery('xcloudinfo_titleId_'+router.query.titleid, () => Ipc.send('xCloud', 'getTitle', { titleId: router.query.titleid}), {
        enabled: typeof router.query.titleid === 'string',
        staleTime: 10*1000,
        refetchInterval: (data) => data?.catalogPending ? 2000 : false,
    })
    const catalog = productDetails.data?.catalogDetails
    const productName = catalog?.ProductTitle || String(router.query.titleid || '...')
    const { t, i18n } = useTranslation()
    const hasEntitlement = productDetails.data?.hasEntitlement === true
    const { settings, setSettings } = useSettings()
    const [canSteam, setCanSteam] = React.useState(false)
    const [steamStatus, setSteamStatus] = React.useState<'idle' | 'adding' | 'added' | 'failed'>('idle')
    const pinId = typeof router.query.titleid === 'string' ? router.query.titleid : ''
    const pinned = pinId !== '' && isPinned(settings.xcloud_pinned, pinId)
    const titleProfile = titleStreamProfile(settings.stream_title_profiles, pinId)

    React.useEffect(() => {
        if (typeof window === 'undefined' || window.XenonStream?.isWebUI?.() === true) {
            return
        }
        let active = true
        Promise.resolve(Ipc.send('app', 'canAddToSteam')).then((ok) => {
            if (active && ok === true) {
                setCanSteam(true)
            }
        }).catch(() => {})
        return () => {
            active = false
        }
    }, [])

    function handleAddGameToSteam(){
        if (steamStatus === 'adding' || pinId === '') {
            return
        }
        setSteamStatus('adding')
        const artwork = {
            poster: catalog?.Image_Poster?.URL,
            hero: catalog?.Image_Hero?.URL,
            header: catalog?.Image_Hero?.URL || catalog?.Image_Tile?.URL,
        }
        Promise.resolve(Ipc.send('app', 'addToSteam', {
            titleId: pinId,
            name: productName,
            artwork,
        })).then((res: { ok?: boolean } | undefined) => {
            setSteamStatus(res?.ok === true ? 'added' : 'failed')
        }).catch(() => {
            setSteamStatus('failed')
        })
    }
    const imageUrl = (url?:string) => {
        if(!url){
            return '/images/logo.png'
        }
        return url.startsWith('//') ? 'https:'+url : url
    }
    // The catalog uses 9998-12-30 for games without a known date.
    const releaseDate = (() => {
        const parsed = catalog?.OriginalReleaseDate ? new Date(catalog.OriginalReleaseDate) : null
        if(!parsed || isNaN(parsed.getTime()) || parsed.getFullYear() > 2100){
            return ''
        }
        try {
            return parsed.toLocaleDateString(i18n?.language || undefined, { year: 'numeric', month: 'long', day: 'numeric' })
        } catch {
            return parsed.toISOString().slice(0, 10)
        }
    })()
    const storePage = storeUrl(catalog?.StoreId, catalog?.ProductTitle, i18n?.language)
    const screenshots = (catalog?.Screenshots || []).filter((shot) => shot?.URL).slice(0, 12)

    return (
        <React.Fragment>
            <Head>
                <title>{`XenonStream - ${t('page.titleInfo.pageTitle')} ${router.query.titleid || ''}`}</title>
            </Head>

            <BreadcrumbBar>
                <Link href="/xcloud/home">{t('page.titleInfo.breadcrumb1')}</Link>
                <Link href="/xcloud/library">{t('page.titleInfo.breadcrumb2')}</Link>
                <Link href={ '/xcloud/info/'+router.query.titleid }>{productName}</Link>
            </BreadcrumbBar>

            {(productDetails.isLoading) ? <Loader /> : <React.Fragment>
                <div id="page_info_background" style={{
                    background: 'linear-gradient(0deg, rgba(26,27,30,0.7) 0%, rgba(26,27,30,0.7) 90%, rgba(26,27,30,0.7) 100%), url('+imageUrl(catalog?.Image_Hero?.URL)+')',
                    backgroundPosition: 'center',
                    backgroundRepeat: 'no-repeat',
                    backgroundSize: 'cover',
                }}></div>

                <div id="page_info_titleid">

                    <div id="page_info_hero">
                        <h1>{productName}</h1>
                        <h2>{t('page.titleInfo.by')} { catalog?.PublisherName }{ releaseDate ? <span> · {t('page.titleInfo.released')} {releaseDate}</span> : null }</h2>
                        <TitleBadges source={ productDetails.data } />
                    </div>

                    <div id="page_info_titleid_sidebar">
                        <Image src={ imageUrl(catalog?.Image_Poster?.URL) } alt={productName} width={ 640/4 } height={ 960/4 } /><br />
                        <br />

                        {hasEntitlement ? <Link href={ '/stream/xcloud_'+router.query.titleid } data-gamepad-initial-focus="">
                            <Button label={ t('page.titleInfo.startStreamBtn') } className='btn-primary' tabIndex={-1}></Button>
                        </Link> : <Button label={ t('page.titleInfo.purchaseRequiredBtn') } className='btn-primary' disabled={true}></Button>}
                        { pinId !== '' ? (
                            <div style={{ marginTop: 10 }}>
                                <Button
                                    label={ <span><i className="fa-solid fa-thumbtack"></i>&nbsp; { pinned ? t('tileOptions.unpin') : t('tileOptions.pin') }</span> }
                                    className='btn'
                                    onClick={ () => setSettings({ ...settings, xcloud_pinned: togglePin(settings.xcloud_pinned, pinId).pins }) }
                                />
                            </div>
                        ) : null }
                        { pinId !== '' && hasEntitlement ? (
                            <div style={{ marginTop: 10 }}>
                                <label htmlFor="title_stream_profile" style={{ display: 'block', marginBottom: 4 }}>{t('streamProfiles.titleLabel')}</label>
                                <select
                                    id="title_stream_profile"
                                    value={ titleProfile }
                                    onChange={ (e) => setSettings({ ...settings, stream_title_profiles: withTitleStreamProfile(settings.stream_title_profiles, pinId, e.target.value) }) }
                                >
                                    <option value="">{t('streamProfiles.titleGeneral')}</option>
                                    { STREAM_PROFILE_IDS.map((id) => <option key={ id } value={ id }>{t('streamProfiles.' + id)}</option>) }
                                </select>
                                { titleProfile !== '' ? <small style={{ display: 'block', marginTop: 4 }}>{t('streamProfiles.' + titleProfile + 'Hint')}</small> : null }
                            </div>
                        ) : null }
                        { storePage !== '' ? (
                            <div style={{ marginTop: 10 }}>
                                <Button
                                    label={ <span><i className="fa-solid fa-store"></i>&nbsp; { t('page.titleInfo.viewInStoreBtn') }</span> }
                                    title={ t('page.titleInfo.viewInStoreHint') }
                                    className='btn'
                                    onClick={ () => window.XenonStream.openExternal(storePage) }
                                />
                            </div>
                        ) : null }
                        { pinId !== '' && hasEntitlement && canSteam ? (
                            <div style={{ marginTop: 10 }}>
                                <Button
                                    id="title_add_to_steam"
                                    className='btn'
                                    label={ steamStatus === 'adding' ? t('steamShortcut.adding') : t('steamShortcut.addGame') }
                                    onClick={ handleAddGameToSteam }
                                />
                                { steamStatus === 'added' ? <small style={{ display: 'block', marginTop: 4, color: '#4ade80' }}>{t('steamShortcut.added')}</small> : null }
                                { steamStatus === 'failed' ? <small style={{ display: 'block', marginTop: 4, color: '#f87171' }}>{t('steamShortcut.failed')}</small> : null }
                            </div>
                        ) : null }
                    </div>

                    <div id="page_info_titleid_content">
                        <h3>{t('page.titleInfo.descriptionTitle')}</h3>

                        <p>
                            { catalog?.ProductDescriptionShort }
                        </p>

                        <h3>{t('page.titleInfo.capabilitiesTitle')}</h3>

                        <div>
                            {catalog?.Attributes?.map((item) => {
                                if(item.LocalizedName === '')
                                    return

                                return <span className='page_info_pill' id={ item.Name } key={item.Name }>{item.LocalizedName}</span>
                            })}
                        </div>

                        { screenshots.length > 0 ? <React.Fragment>
                            <h3>{t('page.titleInfo.screenshotsTitle')}</h3>
                            <div className="page_info_screenshots">
                                { screenshots.map((shot, index) => (
                                    <img
                                        key={ shot.URL }
                                        src={ imageUrl(shot.URL) + '?w=480' }
                                        alt={ shot.Caption || `${productName} ${index + 1}` }
                                        loading="lazy"
                                        decoding="async"
                                        tabIndex={ 0 }
                                        onFocus={ (e) => e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }
                                    />
                                )) }
                            </div>
                        </React.Fragment> : null }
                    </div>
                </div>
            </React.Fragment>}

        </React.Fragment>
    )
}

export default xCloudInfo
