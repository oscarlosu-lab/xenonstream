import IpcBase from './base'
import { defaultSettings } from '../../renderer/context/userContext.defaults'
import { setMainLanguage } from '../helpers/i18n'
import { applyWindowFullscreenMode, normalizeLsfgCompat } from '../../shared/lsfgCompat'

export default class IpcSettings extends IpcBase {

    setSettings(args:(typeof defaultSettings)){
        return new Promise((resolve) => {
            // Check for changes which we need to take action on
            // const settings = this._application._store.get('settings', defaultSettings) as Object
            // const prevSettings = {...defaultSettings, ...settings}
            const prevSettings = {...defaultSettings, ...(this._application._store.get('settings', {}) as object)}
            const newSettings = {...defaultSettings, ...args}

            // TV mode applies at once, but only when the setting itself changes (F11 and stream fullscreen stay untouched)
            const lsfgChangedWhileTv = newSettings.ui_tv_mode === true && prevSettings.video_lsfg_compat !== newSettings.video_lsfg_compat
            if (prevSettings.ui_tv_mode !== newSettings.ui_tv_mode || lsfgChangedWhileTv) {
                const win = this._application._mainWindow
                if (win && !win.isDestroyed()) {
                    applyWindowFullscreenMode(win, process.platform, newSettings.ui_tv_mode === true, normalizeLsfgCompat(newSettings))
                }
            }

            // Perform save
            this._application._store.set('settings', newSettings)
            if (prevSettings.ui_tv_mode !== newSettings.ui_tv_mode) this._application._tvZoom?.refresh()
            this._application._discord?.syncWithSettings()

            // Keep native dialogs in the selected language
            setMainLanguage(newSettings.language)
            resolve(newSettings)
        })
    }

    getSettings(){
        return new Promise<typeof defaultSettings>((resolve) => {
            const settings = this._application._store.get('settings', defaultSettings) as object
            resolve({...defaultSettings, ...settings})
        })
    }

    getWebUIStatus(){
        return new Promise((resolve) => {
            resolve((this._application._webUI._express ? true : false))
        })
    }

    startWebUI(){
        return new Promise((resolve) => {
            const rawSettings = this._application._store.get('settings', defaultSettings) as object
            const settings = {...defaultSettings, ...rawSettings}
            this._application._webUI.startServer(settings.webui_port, settings.webui_allow_lan === true)
            resolve(true)
        })
    }


    stopWebUI(){
        return new Promise((resolve) => {
            this._application._webUI.stopServer()
            resolve(false)
        })
    }

    setLowResolution(){
        return new Promise((resolve) => {
            
            this.getSettings().then((settings) => {
                if(settings.app_lowresolution === false){
                    this._application._mainWindow.setSize(985, 615)
                    settings.app_lowresolution = true

                } else {
                    this._application._mainWindow.setSize(1280, 800)
                    settings.app_lowresolution = false
                }

                this.setSettings(settings).catch((error) => {
                    console.error('ERROR: Failed to save low resolution setting:', error)
                })
            }).catch((error) => {
                console.error('ERROR: Failed to retrieve settings:', error)
            })


            // if(this._application._mainWindow.height !)
            // this._application._mainWindow.setSize(960, 600)
             
            resolve(true)
        })
    }
}