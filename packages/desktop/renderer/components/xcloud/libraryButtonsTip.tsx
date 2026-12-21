import React from 'react'
import { useTranslation } from 'react-i18next'
import { useSettings } from '../../context/userContext'
import { Glyph } from '../ui/buttonhints'

/** One-time note about the 1.4 library buttons (LB/RB category, LT/RT jump). Hidden for good once dismissed. */
function LibraryButtonsTip() {
    const { t } = useTranslation()
    const { settings, setSettings } = useSettings()

    if (settings.ui_tip_library_buttons_seen === true) {
        return null
    }

    return (
        <div className="component_library_buttons_tip" role="note">
            <strong>{ t('page.xCloudLibrary.buttonsTipTitle') }</strong>
            <span className="component_library_buttons_tip_item">
                <Glyph button="lb" /><Glyph button="rb" /> { t('hints.category') }
            </span>
            <span className="component_library_buttons_tip_item">
                <Glyph button="lt" /><Glyph button="rt" /> { t('hints.jump') }
            </span>
            <span className="component_library_buttons_tip_item">
                <Glyph button="rt" /> { t('page.xCloudLibrary.buttonsTipWheel') }
            </span>
            <button
                type="button"
                className="btn"
                onClick={ () => setSettings({ ...settings, ui_tip_library_buttons_seen: true }) }
            >
                { t('page.xCloudLibrary.buttonsTipOk') }
            </button>
        </div>
    )
}

export default LibraryButtonsTip
