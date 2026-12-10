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



function xCloudInfo() {
    const router = useRouter()
    const productDetails = useQuery('xcloudinfo_titleId_'+router.query.titleid, () => Ipc.send('xCloud', 'getTitle', { titleId: router.query.titleid}), {
        enabled: typeof router.query.titleid === 'string',
        staleTime: 10*1000,
        refetchInterval: (data) => data?.catalogPending ? 2000 : false,
    })
    const catalog = productDetails.data?.catalogDetails
    const productName = catalog?.ProductTitle || String(router.query.titleid || '...')
    const { t } = useTranslation()
    const hasEntitlement = productDetails.data?.hasEntitlement === true
    const { settings, setSettings } = useSettings()
    const pinId = typeof router.query.titleid === 'string' ? router.query.titleid : ''
    const pinned = pinId !== '' && isPinned(settings.xcloud_pinned, pinId)
    const imageUrl = (url?:string) => {
        if(!url){
            return '/images/logo.png'
        }
        return url.startsWith('//') ? 'https:'+url : url
    }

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
                        <h2>{t('page.titleInfo.by')} { catalog?.PublisherName }</h2>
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
                    </div>
                </div>
            </React.Fragment>}

        </React.Fragment>
    )
}

export default xCloudInfo
