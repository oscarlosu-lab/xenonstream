import React, { useContext, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/router'
import Ipc from '../lib/ipc'
import { defaultSettings } from './userContext.defaults'
import i18n from '../lib/i18n'
import { migrateLegacySettings, sanitizeUserPresets } from '../../shared/kbmPresets'
import { removeOverlay, streamOverlay } from '../../shared/streamProfiles'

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
    const router = useRouter()
    const serverId = router?.pathname === '/stream/[serverid]' ? router.query.serverid : undefined

    // A game with its own streaming profile: its values sit on top of the saved settings for that stream only.
    const [changedKeys, setChangedKeys] = useState<string[]>([])
    const overlay = useMemo(() => streamOverlay(settings, serverId, changedKeys), [settings, serverId, changedKeys])
    const effectiveSettings = useMemo(() => ({ ...settings, ...overlay }), [settings, overlay])
    useEffect(() => setChangedKeys((keys) => keys.length > 0 ? [] : keys), [serverId])

    function setSettingsAndSaveToLocalStorage(requested: any) {
        const { settings: newSettings, changed } = removeOverlay(requested, settings, overlay)
        if (changed.length > 0) {
            setChangedKeys((keys) => [...keys, ...changed])
        }
        setSettings(newSettings as typeof defaultSettings)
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

    return <SettingsContext.Provider value={{ settings: effectiveSettings, setSettings: setSettingsAndSaveToLocalStorage }}>
        {children}
    </SettingsContext.Provider>
}
