import React from 'react'
import Head from 'next/head'
import SettingsSidebar from '../../components/settings/sidebar'
import Card from '../../components/ui/card'
import Button from '../../components/ui/button'
import Ipc from '../../lib/ipc'
import { useSettings } from '../../context/userContext'
import { defaultSettings } from '../../context/userContext.defaults'
import { useTranslation } from 'react-i18next'
import { askConfirm } from '../../lib/confirm'


function SettingsWebUI() {
    const { settings, setSettings} = useSettings()
    const [webuiRunning, setWebuiRunning] = React.useState(false)
    const [portInput, setPortInput] = React.useState(settings.webui_port || 9003)
    const [portError, setPortError] = React.useState(false)
    const [saved, setSaved] = React.useState(false)
    const { t } = useTranslation()

    React.useEffect(() => {
        let isMounted = true

        const pollStatus = () => {
            Ipc.send('settings', 'getWebUIStatus').then((status) => {
                if (isMounted) {
                    setWebuiRunning(status)
                }
            }).catch(() => {
                // Ignore WebUI status polling errors on teardown
            })
        }

        const webuiStatusInterval = setInterval(pollStatus, 1000)
        pollStatus()

        return () => {
            isMounted = false
            clearInterval(webuiStatusInterval)
        }
    }, [])

    function setWebUIEnabled(){
        Ipc.send('settings', (webuiRunning) ? 'stopWebUI' : 'startWebUI').then((status) => {
            setWebuiRunning(status)
        }).catch(() => {
            // Ignore toggle errors
        })
    }

    function setWebUIAutostart(){
        setSettings({
            ...settings,
            webui_autostart: (! settings.webui_autostart),
        })
    }

    function setWebUIPort(e){
        const raw = e.target.value
        setPortInput(raw)

        const port = Number.parseInt(raw, 10)
        if(Number.isNaN(port) || port < 1024 || port > 65535){
            setPortError(true)
            return
        }

        setPortError(false)
        setSettings({
            ...settings,
            webui_port: port,
        })
        setSaved(true)
        setTimeout(() => setSaved(false), 2000)
    }

    async function resetDefaults(){
        if(!(await askConfirm(t('settings.common.resetDefaultsConfirm'), t('settings.common.resetDefaultsBtn')))) return

        setPortInput(defaultSettings.webui_port)
        setPortError(false)
        setSettings({
            ...settings,
            webui_autostart: defaultSettings.webui_autostart,
            webui_port: defaultSettings.webui_port,
        })
    }

    return (
        <React.Fragment>
            <Head>
                <title>XenonStream - {t('settings.webUI.pageTitle')}</title>
            </Head>

            <SettingsSidebar>
                <Card>
                    <h1>{t('settings.webUI.title')}</h1>

                    <p>
                        <label>{t('settings.webUI.enableWebUILabel')}</label>
                        <label style={{ minWidth: 0 }}>
                            <Button onClick={ () => setWebUIEnabled() } disabled={ window.XenonStream.isWebUI() } className={ ((webuiRunning) ? 'btn-cancel' : 'btn-primary') + ' btn-small' } label={ webuiRunning ? t('settings.webUI.stopWebUIBtn') : t('settings.webUI.startWebUIBtn') }></Button> &nbsp;
                            <Button onClick={ () => window.XenonStream.openExternal('http://127.0.0.1:'+settings.webui_port) } className={ 'btn-small' } label={ t('settings.webUI.openWebUIBtn') }></Button>
                        </label>
                    </p>

                    <p>
                        <label>{t('settings.webUI.autostartLabel')}</label>
                        <span style={{ minWidth: 0 }}>
                            <input type='checkbox' aria-label={t('settings.webUI.autostartLabel')} onChange={ setWebUIAutostart } checked={settings.webui_autostart} />
                        </span>
                    </p>

                    <p>
                        <label>{t('settings.webUI.portLabel')}</label>
                        <label style={{ minWidth: 0 }}>
                            <input type="number" min="1024" max="65535" onChange={ setWebUIPort } className="text" placeholder={t('settings.webUI.portPlaceholder')} value={ portInput } />
                        </label>
                        { portError && <small style={{ color: 'orange' }}>{t('settings.webUI.portInvalid')}</small> }
                        { !portError && saved && <small style={{ color: '#5bd75b' }}>{t('settings.common.savedNotice')}</small> }
                    </p>
                </Card>

                <p style={{ textAlign: 'end' }}>
                    <Button onClick={ resetDefaults } className='btn-small' label={ t('settings.common.resetDefaultsBtn') }></Button>
                </p>
            </SettingsSidebar>


        </React.Fragment>
    )
}

export default SettingsWebUI
