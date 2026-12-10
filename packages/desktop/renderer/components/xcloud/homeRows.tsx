import React from 'react'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import TitleRow from './titleRow'
import Button from '../ui/button'
import { HomeSection } from '../../../shared/homeRows'
import { useHomeRows } from '../../lib/use-home-rows'

interface Props {
    sections: readonly HomeSection[];
    focusSection?: HomeSection;
}

/** Renders the cloud rows of the console-style Home (the consoles block is rendered by the page). */
function HomeRows({ sections, focusSection }: Props) {
    const { t } = useTranslation()
    const rows = useHomeRows(true)

    return (
        <React.Fragment>
            { sections.map((section) => {
                switch (section) {
                    case 'jumpBackIn':
                    case 'pinned':
                    case 'recentlyAdded':
                    case 'optimized': {
                        const row = rows[section]
                        return (
                            <TitleRow
                                key={ section }
                                titles={ row.titles }
                                loading={ !row.fetched }
                                initialFocusFirst={ focusSection === section }
                                emptyText={ section === 'jumpBackIn' || section === 'pinned' ? undefined : t('page.home.emptyRow') }
                            >
                                { t('page.home.' + section) }
                            </TitleRow>
                        )
                    }
                    case 'library':
                        return (
                            <div key={ section } className="component_home_library">
                                <h2 className="title">{ t('page.home.library') }</h2>
                                <Link href="/xcloud/library" data-gamepad-initial-focus={ focusSection === 'library' ? '' : undefined }>
                                    <Button label={ <span><i className="fa-solid fa-layer-group"></i>&nbsp; { t('page.home.libraryBtn') }</span> } className="btn-primary" tabIndex={ -1 } />
                                </Link>
                            </div>
                        )
                    default:
                        return null
                }
            }) }
        </React.Fragment>
    )
}

export default HomeRows
