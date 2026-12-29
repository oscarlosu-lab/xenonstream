import React from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'

interface GameTitleProps {
    name: string;
    src: string;
    titleId: string;
    initialFocus?: boolean;
}

function GameTitle({
    name,
    src,
    titleId,
    initialFocus = false,
}: GameTitleProps) {
    const { t } = useTranslation()

    return (
        <React.Fragment>
            <div className='component_gametitle'>
                <Link
                    href={ `/stream/xcloud_${ titleId }` }
                    className="component_gametitle_link"
                    data-gamepad-tile="true"
                    data-gamepad-initial-focus={ initialFocus ? '' : undefined }
                >
                    <Image src={ src } alt={ name } width='280' height='280' loading='lazy' decoding='async' style={{
                        width: 140,
                        height: 140,
                        borderRadius: '4px',
                    }} ></Image>

                    <div className='component_gametitle_title'><p>{ name }</p></div>
                </Link>

                <div className='component_gametitle_infopage'>
                    <Link href={ '/xcloud/info/'+titleId } title={t("page.xCloudLibrary.viewGamePageIcon")}><i className="fa-solid fa-info" /></Link>
                </div>
            </div>
        </React.Fragment>
    )
}

export default GameTitle
