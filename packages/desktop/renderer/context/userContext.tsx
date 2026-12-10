import React, { useContext, useEffect, useState } from 'react'
import Ipc from '../lib/ipc'
import { defaultSettings } from './userContext.defaults'
import i18n from '../lib/i18n'
import { migrateLegacySettings, sanitizeUserPresets } from '../../shared/kbmPresets'

// Once: the old key map (by the character of the key) becomes a preset bound to physical keys, so no binding is lost.
function migrateKeyboardSettings(settings: any): any {
    if (!settings || settings.input_kbm_migrated === true) {
        return settings
    }
    const result = migrateLegacySettings(
        settings.input_mousekeyboard_config,
        defaultSettings.input_mousekeyboard_config,
        sanitizeUserPresets(settings.input_kbm_presets),
        settings.input_kbm_default_preset,
        i18n.t('settings.kbm.migratedPresetName', { defaultValue: 'My keys' }),
    )
    const migrated = {
        ...settings,
        input_kbm_presets: result.userPresets,
        input_kbm_default_preset: result.defaultPresetId,
        input_kbm_migrated: true,
    }
    if (result.unmapped.length > 0) {
        console.warn('Keyboard keys that could not be placed on a physical key:', result.unmapped)
    }
    Ipc.send('settings', 'setSettings', migrated)
    return migrated
}

export const SettingsContext = React.createContext({
    settings: defaultSettings,
    setSettings: (settings) => null,  
})
export const useSettings = () => useContext(SettingsContext)

export const UserProvider = ({ children }) => {
    const [settings, setSettings] = useState(defaultSettings)

    function setSettingsAndSaveToLocalStorage(newSettings: any) {
        setSettings(newSettings)
        Ipc.send('settings', 'setSettings', newSettings)

        return newSettings
    }

    useEffect(() => {

        const localSettings = localStorage.getItem('settings')
        if(localSettings !== null) {
            // We have a local settings item. Lets migrate to backend.
            console.log('Settings found in localStorage. Migrating to backend:', localSettings)
            const migSetting = JSON.parse(localSettings)
            Ipc.send('settings', 'setSettings', migSetting).then(() => {
                console.log('Settings migrated. Removing from localStorage and loading from backend')
                localStorage.removeItem('settings')
                Ipc.send('settings', 'getSettings').then((settings) => {
                    setSettings(migrateKeyboardSettings(settings))
                }).catch((error) => {
                    console.log('Failed to migrate settings. Error:', error)
                })
            })
        } else {
            Ipc.send('settings', 'getSettings').then((settings) => {
                setSettings(migrateKeyboardSettings(settings))
            })
        }
        
    }, [])

    return <SettingsContext.Provider value={{ settings, setSettings: setSettingsAndSaveToLocalStorage }}>
        {children}
    </SettingsContext.Provider>
}
