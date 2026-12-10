import React from 'react'
import ViewportGrid from '../ui/viewportgrid'
import GameTitleDynamic from '../ui/game/titledynamic'
import Loader from '../ui/loader'
import { useTranslation } from 'react-i18next'

interface Props {
  children: React.ReactNode;
  titles: string[];
  loading?: boolean;
  initialFocusFirst?: boolean;
}

function TitleRow({
    children,
    titles,
    loading = false,
    initialFocusFirst = false,
}: Props) {
    const { t } = useTranslation()
    const list = Array.isArray(titles) ? titles : []

    return (
        <React.Fragment>
            <div>
                <h2 className="title">{ children }</h2>

                { (list.length === 0) ? (
                    loading ? (
                        <ViewportGrid maxHeight={ 140 }>
                            <Loader></Loader>
                        </ViewportGrid>
                    ) : (
                        <p style={{ padding: '12px 16px', color: '#94a3b8', fontSize: '14px' }}>
                            {t('page.xCloud.noRecentGames', 'No recent games yet.')}
                        </p>
                    )
                ) : (
                    <ViewportGrid maxHeight={ 140 }>
                        { list.map((item, index) => (
                            <GameTitleDynamic
                                titleId={ item }
                                key={ item }
                                initialFocus={ initialFocusFirst && index === 0 }
                            />
                        )) }
                    </ViewportGrid>
                ) }
            </div>
        </React.Fragment>
    )
}

export default TitleRow
