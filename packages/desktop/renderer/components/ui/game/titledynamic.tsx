import React from 'react'
import Link from 'next/link'
import Image from 'next/image'
import Ipc from '../../../lib/ipc'
import Loader from '../loader'
import { useQuery } from 'react-query'
import { useTranslation } from 'react-i18next'
import TitleBadges from './titlebadges'

interface GameTitleProps {
    titleId: string;
    initialFocus?: boolean;
}

interface titleDataState {
    titleId?: string;
    catalogPending?: boolean;
    hasEntitlement?: boolean;
    isFreeInStore?: boolean;
    catalogDetails?: {
        ProductTitle: string;
        Image_Tile: {
            URL: string;
        };
        Attributes?: unknown;
        AvailablePlatforms?: unknown;
        PassMetadataByPassProductId?: unknown;
    };
}

function GameTitleDynamic({
    titleId,
    initialFocus = false,
}: GameTitleProps) {
    const titleData = useQuery<titleDataState>('titledynamic_titleId_'+titleId, () => Ipc.send('xCloud', 'getTitle', { titleId: titleId }), {
        staleTime: 300*1000,
        refetchInterval: (data) => data?.catalogPending ? 2000 : false,
    })
    const { t } = useTranslation()

    const title = titleData.data?.catalogDetails?.ProductTitle || titleId
    const catalogImage = titleData.data?.catalogDetails?.Image_Tile?.URL
    let image = '/images/logo.png'
    if(catalogImage){
        image = catalogImage.startsWith('//') ? 'https:'+catalogImage : catalogImage
    }

    return (
        <React.Fragment>
            <div className={ `component_gametitle${titleData.data?.hasEntitlement === false ? ' component_gametitle_unentitled' : ''}` } data-title-id={ titleId }>
                { (titleData.isLoading !== true) ? (
                    <Link
                        href={ titleData.data?.hasEntitlement !== true ? `/xcloud/info/${ titleId }` : `/stream/xcloud_${ titleId }` }
                        className="component_gametitle_link"
                        data-gamepad-tile="true"
                        data-gamepad-initial-focus={ initialFocus ? '' : undefined }
                    >
                        <Image
                            src={ image }
                            alt={ title }
                            width='280' height='280'
                            loading='lazy'
                            decoding='async'
                            style={{
                                width: 140,
                                height: 140,
                                borderRadius: '4px',
                                objectFit: 'contain',
                            }} ></Image>

                        <TitleBadges source={ titleData.data } compact />
                        <div className='component_gametitle_title'><p>{ title }</p></div>
                    </Link>
                ) : <Loader></Loader> }

                <div className='component_gametitle_infopage'>
                    <Link href={ '/xcloud/info/'+titleId } title={t("page.xCloudLibrary.viewGamePageIcon")} data-gamepad-skip=""><i className="fa-solid fa-info" /></Link>
                </div>
            </div>
        </React.Fragment>
    )
}

export default GameTitleDynamic
