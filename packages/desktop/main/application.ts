import { app as ElectronApp, BrowserWindow, ipcMain, shell } from 'electron'
import { isPrereleaseVersion } from './helpers/updaterCore'
import Store from 'electron-store'
import { randomUUID } from 'crypto'
import Debug from 'debug'
import { redactLog } from '../shared/redactLog'
import { audioSyncFieldTrials } from './helpers/audioSync'
import { applyLsfgEnvironment, lsfgLinuxAngleBackend, lsfgLinuxVulkanFeatures, lsfgWindowOptions, normalizeLsfgCompat } from '../shared/lsfgCompat'
import { createWindow, xboxWorker, updater } from './helpers'
import { ensureMinimumVisibleSize } from './helpers/create-window'
import { parseDevServerPort } from './helpers/devServerUrl'
import { parseSafeExternalUrl } from './helpers/externalUrl'
import { registerGyroHidPermissions } from './helpers/hidPermissions'
import { formatInstanceWindowTitle, mergeFeatures, parseStartupFlags, resolveInstanceUserDataPath, StartupFlags } from './helpers/instanceProfile'
import { setMainLanguage } from './helpers/i18n'
import { serveAppDirectory } from './helpers/appProtocol'
import { showAppNotice } from './helpers/notice'
import { keepTvZoom } from './helpers/tvDisplay'
import { formatEndDetails } from '../shared/streamEnd'
import Authentication from './authentication'
import Ipc from './ipc'
import WebUI from './webui'
import DiscordManager from './helpers/discord'

import xboxWebApi from 'xbox-webapi'
import xCloudApi from './helpers/xcloudapi'

import { CloudRegion, cloudRegions } from '../shared/networkTest'
import pkg from '../package.json'

import i18n from 'i18next';

const DEV_SERVER_ORIGIN = 'http://localhost'

export default class Application {

    private _log
    public _store: Store
    private _startupFlags: StartupFlags = {
        fullscreen: false,
        autoStream: '',
        profile: '',
        consoleId: '',
    }

    public _isProduction:boolean = (process.env.NODE_ENV === 'production')
    private _isCi:boolean = (process.env.CI !== undefined)
    private _isMac:boolean = (process.platform === 'darwin')
    private _isWindows:boolean = (process.platform === 'win32')
    private _isQuitting:boolean = false

    public _mainWindow
    public _ipc:Ipc
    public _webUI:WebUI
    public _discord:DiscordManager
    public _authentication:Authentication

    private t = i18n.t.bind(i18n);

    constructor(){
        console.log(__filename+'[constructor()] Starting XenonStream v'+pkg.version)
        this._log = Debug('xenonstream')

        // ElectronApp.commandLine.appendSwitch('use-vulkan')
        // ElectronApp.commandLine.appendSwitch('use-angle', 'vulkan')
        // ElectronApp.commandLine.appendSwitch('enable-features', 'Vulkan,VulkanFromANGLE,DefaultANGLEVulkan,VaapiVideoDecoder,PlatformHEVCDecoderSupport,CanvasOopRasterization')
        // ElectronApp.commandLine.appendSwitch('disable-features', 'UseChromeOSDirectVideoDecoder')
        // ElectronApp.commandLine.appendSwitch('enable-gpu-rasterization')
        // ElectronApp.commandLine.appendSwitch('enable-oop-rasterization')
        ElectronApp.commandLine.appendSwitch('enable-accelerated-video-decode')
        const enabledFeatures = ['WebRtcAllowH265Receive']
        if (process.platform === 'linux') {
            enabledFeatures.push('VaapiVideoDecoder', 'VaapiVideoDecodeLinuxGL', 'UseOzonePlatform')
            ElectronApp.commandLine.appendSwitch('ozone-platform-hint', 'auto')
        } else if (process.platform === 'darwin') {
            ElectronApp.commandLine.appendSwitch('disable-features', 'XboxUseGameControllerDataFetcherMac')
        }
        // Let WebRTC offer H.265 for receiving (and enable Linux VA-API/Wayland when on Linux)
        // appendSwitch replaces the value: what the user passes on the command line is kept
        ElectronApp.commandLine.appendSwitch('enable-features', mergeFeatures(enabledFeatures, ElectronApp.commandLine.getSwitchValue('enable-features')))
        ElectronApp.commandLine.appendSwitch('enable-zero-copy')

        this.readStartupFlags()
        this.applyInstanceProfile()

        // Enforce one running process per userData profile so two instances never
        // corrupt the same electron-store / encrypted tokenstore, while allowing
        // separate --profile=<name> instances to run concurrently.
        if (this._isCi === false && !ElectronApp.requestSingleInstanceLock()) {
            this.log('application', __filename+'[constructor()] Another instance is already running for this profile. Quitting.')
            ElectronApp.quit()
            return
        }

        ElectronApp.on('second-instance', (_event, argv) => {
            if (this._mainWindow) {
                if (this._mainWindow.isMinimized()) {
                    this._mainWindow.restore()
                }
                ensureMinimumVisibleSize(this._mainWindow, 1280, 800)
                this._mainWindow.show()
                this._mainWindow.focus()
            }
            // A game shortcut used while the app is open: the interface picks the game up like at startup.
            const target = parseStartupFlags(argv).autoStream
            if (target !== '') {
                this._startupFlags.autoStream = target
                this._ipc?._channels.app.send('app', { action: 'onShortcut', id: 0, data: {} })
            }
        })

        this._store = new Store({ cwd: ElectronApp.getPath('userData') })
        const audioTrials = audioSyncFieldTrials(this._store.get('settings'))
        if (audioTrials !== undefined) {
            ElectronApp.commandLine.appendSwitch('force-fieldtrials', audioTrials)
        }
        const lsfgEnabled = normalizeLsfgCompat(this._store.get('settings'))
        if (applyLsfgEnvironment(process.env, process.platform, lsfgEnabled)) {
            this.log('application', __filename+'[constructor()] Enabled ENABLE_LSFG_VK=1 for lsfg-vk compatibility')
        }
        const vulkanFeatures = lsfgLinuxVulkanFeatures(process.platform, lsfgEnabled)
        if (vulkanFeatures.length > 0) {
            ElectronApp.commandLine.appendSwitch(
                'enable-features',
                mergeFeatures(vulkanFeatures, ElectronApp.commandLine.getSwitchValue('enable-features')),
            )
        }
        const angleBackend = lsfgLinuxAngleBackend(process.platform, lsfgEnabled)
        if (angleBackend) {
            ElectronApp.commandLine.appendSwitch('use-angle', angleBackend)
        }
        this.loadApplicationDefaults()

        // ElectronApp.removeAsDefaultProtocolClient('ms-xal-public-beta-000000004c20a908')

        this._ipc = new Ipc(this)
        this._authentication = new Authentication(this)

        this._ipc.startUp()
        this.registerExternalUrlHandler()
        this._webUI = new WebUI(this)
        this._discord = new DiscordManager(this)
        this._discord.syncWithSettings()
    }

    log(namespace = 'application', ...args){
        const logger = this._log.extend(namespace)
        if(logger.enabled){
            logger(...(args.map(redactLog) as [unknown, ...unknown[]]))
        }
    }

    getStartupFlags(){
        return this._startupFlags
    }

    private registerExternalUrlHandler(){
        ipcMain.removeHandler('xenonstream:open-external')
        ipcMain.handle('xenonstream:open-external', async (_event, rawUrl: unknown) => {
            const safeUrl = parseSafeExternalUrl(rawUrl)
            if (safeUrl === null) {
                this.log('electron', 'Blocked unsafe openExternal URL:', String(rawUrl))
                return false
            }
            await shell.openExternal(safeUrl)
            return true
        })
    }

    resetAutostream(){
        this._startupFlags.autoStream = ''
    }

    readStartupFlags(){
        this.log('application', __filename+'[readStartupFlags()] Program args detected:', process.argv)
        this._startupFlags = parseStartupFlags(process.argv)
        this.log('application', __filename+'[readStartupFlags()] End result of startupFlags:', this._startupFlags)
    }

    applyInstanceProfile(){
        if (this._isCi === true) {
            const random = randomUUID()
            const ciDir = `${ElectronApp.getPath('userData')} (${random})`
            ElectronApp.setPath('userData', ciDir)
            ElectronApp.setPath('sessionData', ciDir)
            return
        }

        let targetUserData = ElectronApp.getPath('userData')
        if (this._isProduction === false) {
            targetUserData = `${targetUserData} (development)`
        }
        if (this._startupFlags.profile) {
            targetUserData = resolveInstanceUserDataPath(targetUserData, this._startupFlags.profile)
            this.log('application', __filename+'[applyInstanceProfile()] Isolated profile userData:', targetUserData)
        }
        ElectronApp.setPath('userData', targetUserData)
        ElectronApp.setPath('sessionData', targetUserData)
    }

    loadApplicationDefaults(){
        if(this._isProduction === true && this._isCi === false) {
            serveAppDirectory('app')

        } else if(this._isCi === true) {
            this._store.delete('user')
            this._store.delete('auth')

            serveAppDirectory('app')
        }

        ElectronApp.whenReady().then(() => {
            // Translate native dialogs with the language selected in the settings
            const settings = this._store.get('settings', {}) as { language?: string }
            setMainLanguage(settings.language)

            updater({
                // debug: true,
                silent: true,
                prereleases: isPrereleaseVersion(ElectronApp.getVersion()),
            }, this)

            this.log('electron', __filename+'[loadApplicationDefaults()] Electron has been fully loaded. Ready to open windows')

            this.openMainWindow()

            // Check authentication
            if(! this._authentication.checkAuthentication()){
                this._authentication.startAuthflow()
            }

        }).catch((error) => {
            this.log('electron', __filename+'[loadApplicationDefaults()] Electron has failed to load:', error)
        })

        ElectronApp.on('window-all-closed', () => {
            if(this._isMac === true){
                this.log('electron', __filename+'[loadApplicationDefaults()] Electron detected that all windows are closed. Running in background...')

            } else {
                this.log('electron', __filename+'[loadApplicationDefaults()] Electron detected that all windows are closed. Quitting app...')
                ElectronApp.quit()
            }
        })

        ElectronApp.on('activate', () => {
            if (this._mainWindow !== undefined) {
                ensureMinimumVisibleSize(this._mainWindow, 1280, 800)
                this._mainWindow.show()
            } else {
                this.openMainWindow()
            }
        })
        ElectronApp.on('before-quit', () => {
            this._isQuitting = true
            this._ipc?.dispose()
        })
    }

    _webApi:xboxWebApi
    // Undefined while the account has no token for that service
    _xHomeApi:xCloudApi
    _xCloudApi:xCloudApi
    _xboxWorker:xboxWorker
    // Cloud regions offered to the signed-in account; empty without cloud access
    _cloudRegions:CloudRegion[] = []


    // Creates the API clients with the given tokens. On a token refresh (keepStreamClients) the existing xCloudApi instances
    // only get the new token and keep their host, because they hold the state of the running stream session.
    setApiTokens(streamingTokens, webToken, keepStreamClients = false){
        if(! keepStreamClients){
            this._xHomeApi = undefined
            this._xCloudApi = undefined
            this._cloudRegions = []
        }

        // A service without a new token keeps the client it already had
        if(streamingTokens.xHomeToken !== undefined){
            this._xHomeApi = this.streamApiWithToken(this._xHomeApi, streamingTokens.xHomeToken, 'home', keepStreamClients)
        }
        if(streamingTokens.xCloudToken !== undefined){
            this._cloudRegions = cloudRegions(streamingTokens.xCloudToken.data?.offeringSettings?.regions)
            this._xCloudApi = this.streamApiWithToken(this._xCloudApi, streamingTokens.xCloudToken, 'cloud', keepStreamClients)
        }

        this._webApi = new xboxWebApi({
            token: webToken.data.Token,
            uhs: webToken.data.DisplayClaims.xui[0].uhs,
        })
    }

    private streamApiWithToken(current:xCloudApi|undefined, streamingToken, type:'home'|'cloud', keepClient:boolean):xCloudApi {
        if(keepClient && current !== undefined){
            current.setToken(streamingToken.data.gsToken)
            return current
        }
        const host = streamingToken.data.offeringSettings.regions.find(region => region.isDefault).baseUri.substring(8)
        return new xCloudApi(this, host, streamingToken.data.gsToken, type)
    }

    // Renews the API tokens after one was refused (see helpers/tokenrefresh.ts).
    refreshApiTokens():Promise<void> {
        return this._authentication.refreshApiTokens()
    }

    authenticationCompleted(streamingTokens, webToken){
        this.log('electron', __filename+'[authenticationCompleted()] authenticationCompleted called')
        this.setApiTokens(streamingTokens, webToken)

        this._authentication._isAuthenticating = false
        this._authentication._isAuthenticated = true

        this._webApi.providers.profile.get('/users/me/profile/settings?settings=GameDisplayName,GameDisplayPicRaw,Gamerscore,Gamertag').then((result) => {
            if(result.data.profileUsers.length > 0) {
                for(const setting in result.data.profileUsers[0].settings){

                    if(result.data.profileUsers[0].settings[setting].id === 'Gamertag'){
                        this._store.set('user.gamertag', result.data.profileUsers[0].settings[setting].value)

                    } else if(result.data.profileUsers[0].settings[setting].id === 'GameDisplayPicRaw'){
                        this._store.set('user.gamerpic', result.data.profileUsers[0].settings[setting].value)

                    } else if(result.data.profileUsers[0].settings[setting].id === 'Gamerscore'){
                        this._store.set('user.gamerscore', result.data.profileUsers[0].settings[setting].value)
                    }
                }
            }

            this._authentication.saveActiveAccount(webToken.data.DisplayClaims.xui[0].xid)

            // Run workers
            this._xboxWorker = new xboxWorker(this)
            this._ipc.onUserLoaded()

        }).catch((error) => {
            this.log('electron', __filename+'[authenticationCompleted()] Failed to retrieve user profile:', error)
            showAppNotice(this, {
                type: 'error',
                message: this.t('errors.failedToRetrieveUserProfile'),
                detail: formatEndDetails(error),
                closeLabel: this.t('updater.closeBtn'),
            }).catch((failure) => {
                this.log('electron', __filename+'[authenticationCompleted()] Could not show the message:', failure)
            })
        })
    }

    _tvZoom: { refresh: () => void } | undefined

    openMainWindow(){
        this.log('electron', __filename+'[openMainWindow()] Creating new main window')

        const windowOptions:any = {
            title: formatInstanceWindowTitle(this._startupFlags.profile, this._startupFlags.consoleId),
            backgroundColor: '#060a0d',
        }
        const storedSettings = this._store.get('settings', {}) as { ui_tv_mode?: boolean; video_lsfg_compat?: boolean }
        const wantFullscreen = this._startupFlags.fullscreen === true || storedSettings.ui_tv_mode === true
        const lsfgOpts = lsfgWindowOptions(process.platform, normalizeLsfgCompat(storedSettings), wantFullscreen)
        if (lsfgOpts.fullscreen !== undefined) {
            windowOptions.fullscreen = lsfgOpts.fullscreen
        } else if (wantFullscreen) {
            windowOptions.fullscreen = true
        }

        this._mainWindow = createWindow('main', {
            width: 1280,
            height: 800,
            ...windowOptions,
        })
        if (lsfgOpts.maximizeAfterCreate) {
            this._mainWindow.maximize()
        }
        registerGyroHidPermissions(this._mainWindow.webContents.session)
        this._tvZoom = keepTvZoom(this._mainWindow, () => (this._store.get('settings', {}) as { ui_tv_mode?: boolean }).ui_tv_mode === true)

        // Prevent standalone Alt from opening/focusing the OS menu bar during gameplay
        this._mainWindow.setMenuBarVisibility(false)
        this._mainWindow.webContents.on('before-input-event', (event, input) => {
            if (input.key === 'Alt' && !input.control && !input.shift && !input.meta) {
                event.preventDefault()
            }
        })

        this._mainWindow.on('show', () => {
            this.log('electron', __filename+'[openMainWindow()] Showing Main window.')
        })

        this._mainWindow.on('close', (event) => {
            if(this._isMac === true && this._isQuitting === false){
                event.preventDefault()
                this.log('electron', __filename+'[openMainWindow()] Main window has been hidden')
                this._mainWindow.hide()
            } else {
                this.log('electron', __filename+'[openMainWindow()] Main window has been closed')
                this._mainWindow = undefined
            }
        })

        if (this._isProduction === true && this._isCi === false) {
            this._mainWindow.loadURL('app://./home.html')
        } else {
            const devServerUrl = new URL(DEV_SERVER_ORIGIN)
            devServerUrl.port = String(parseDevServerPort(process.argv[2]))
            devServerUrl.pathname = '/home'

            this._mainWindow.loadURL(devServerUrl.toString())

            if(this._isCi !== true){
                this._mainWindow.webContents.openDevTools()
                this.openGPUWindow()
            }
        }
    }

    _gpuWindow

    openGPUWindow(){
        this._gpuWindow = new BrowserWindow({
            width: 800,
            height: 600,
        })

        // Load chrome://gpu
        this._gpuWindow.loadURL('chrome://gpu')

        // Open DevTools
        this._gpuWindow.webContents.openDevTools()
    }

    quit(){
        ElectronApp.quit()
    }

    restart(){
        this.quit()
        ElectronApp.relaunch()
    }
}

// Bootstrap the app. The Application constructor performs all startup side effects,
// so the instance is assigned (and exported) instead of being discarded.
export const application = new Application()
