import axios from 'axios'
import electron from 'electron'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { compare } from 'compare-versions'
import gh from 'github-url-to-object'
import pkg from '../../package.json'
import i18n from 'i18next'
import { parseSafeExternalUrl } from './externalUrl'
import {
    findSha256SumsAsset,
    getLocalInstallerFileName,
    GithubReleaseObject,
    selectReleaseAsset,
    verifyDownloadedAsset,
} from './updaterCore'

interface Options {
    repository?: string;
    token?: string;
    debug?: boolean;
    silent?: boolean;
    prereleases?: boolean;
}

const t = i18n.t.bind(i18n)

export const defaultOptions: Options = {
    debug: false,
    silent: true,
    prereleases: false,
}

const DEFAULT_REPOSITORY = 'oscarlosu-lab/xenonstream'
const API_TIMEOUT_MS = 15_000
const DOWNLOAD_TIMEOUT_MS = 120_000

export function setUpdateNotification(options: Options = defaultOptions, logger) {
    const withDefaults: Options = { ...defaultOptions, ...options }

    const runUpdateCheck = () => {
        checkForUpdates(withDefaults, logger).catch((error) => {
            console.error(error)
            logger.log('updater', __filename + '[setUpdateNotification()] Error while checking for updates:', error)
        })
    }

    if (electron.app.isReady()) {
        runUpdateCheck()
    } else {
        electron.app.on('ready', runUpdateCheck)
    }
}

export async function checkForUpdates(
    { repository, token, debug, silent, prereleases }: Options = defaultOptions,
    logger,
) {
    logger.log('updater', __filename + '[checkForUpdates()] Running updater...', electron.app.isPackaged, debug)
    if (!electron.app.isPackaged && !debug) {
        logger.log('updater', __filename + '[checkForUpdates()] Not checking for updates because app is not packaged.')
        return
    }

    if (!repository) {
        const repoUrl = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
        const ghObj = repoUrl ? gh(repoUrl) : null
        repository = ghObj ? (ghObj.user + '/' + ghObj.repo) : DEFAULT_REPOSITORY
    }

    let latestRelease: null | GithubReleaseObject = null

    try {
        logger.log('updater', __filename + '[checkForUpdates()] Checking for updates on GitHub:', `https://api.github.com/repos/${repository}/releases`)
        const { data: releases } = await axios.get(`https://api.github.com/repos/${repository}/releases`, {
            timeout: API_TIMEOUT_MS,
            headers: token ? { authorization: `token ${token}` } : {},
        })

        for (const release in releases) {
            if (releases[release].prerelease === prereleases) {
                latestRelease = releases[release] as GithubReleaseObject
                break
            }
        }
    } catch (error) {
        console.error(error)
        logger.log('updater', __filename + '[checkForUpdates()] Error while checking for updates:', error)

        if (!silent) {
            showDialog(t('updater.unableToCheckForUpdates'), 'error')
        }
    }

    if (!latestRelease) return

    if (compare(latestRelease.tag_name, electron.app.getVersion(), '>')) {
        logger.log('updater', __filename + '[checkForUpdates()] New version found:', latestRelease.tag_name)
        await showUpdateDialog(latestRelease, logger)
    } else {
        logger.log('updater', __filename + '[checkForUpdates()] Application is newest version. Current version:', electron.app.getVersion(), 'Newest version:', latestRelease.tag_name)
        if (!silent) {
            showDialog(t('updater.alreadyOnLatestVersion') + electron.app.getVersion() + '. ' + t('updater.newestVersion') + ' ' + latestRelease.tag_name)
        }
    }
}

async function downloadToFile(url: string, destPath: string): Promise<void> {
    const response = await axios.get(url, {
        responseType: 'stream',
        timeout: DOWNLOAD_TIMEOUT_MS,
    })

    await new Promise<void>((resolve, reject) => {
        const writer = fs.createWriteStream(destPath)
        response.data.pipe(writer)
        writer.on('finish', resolve)
        writer.on('error', reject)
        response.data.on('error', reject)
    })
}

async function downloadVerifyAndInstall(release: GithubReleaseObject, logger): Promise<void> {
    const asset = selectReleaseAsset(release.assets, process.platform)
    const sumsAsset = findSha256SumsAsset(release.assets)

    if (!asset || !sumsAsset) {
        const safeReleaseUrl = parseSafeExternalUrl(release.html_url)
        const { response } = await electron.dialog.showMessageBox({
            title: electron.app.getName(),
            type: 'warning',
            message: t('updater.newReleaseAvailable'),
            detail: `${release.tag_name}\n${t('updater.unableToCheckForUpdates')}`,
            buttons: safeReleaseUrl ? [t('updater.downloadBtn'), t('updater.laterBtn')] : [t('updater.closeBtn')],
            defaultId: 0,
            cancelId: safeReleaseUrl ? 1 : 0,
        })
        if (response === 0 && safeReleaseUrl) {
            await electron.shell.openExternal(safeReleaseUrl)
        }
        return
    }

    const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'xenonstream-update-'))
    const assetLookupName = path.basename(asset.name)
    const localFileName = getLocalInstallerFileName(assetLookupName, process.platform)
    const installerPath = path.join(tempDir, localFileName)

    try {
        logger?.log?.('updater', `Downloading SHA256SUMS.txt and ${assetLookupName}...`)
        const { data: sumsText } = await axios.get<string>(sumsAsset.browser_download_url, {
            responseType: 'text',
            timeout: API_TIMEOUT_MS,
        })

        await downloadToFile(asset.browser_download_url, installerPath)
        const verification = await verifyDownloadedAsset(installerPath, assetLookupName, String(sumsText))

        if (!verification.ok) {
            await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {})
            logger?.log?.('updater', 'SHA-256 verification failed:', verification)
            showDialog(
                `${t('updater.integrityFailed')}\nExpected: ${verification.expected ?? 'missing'}\nActual: ${verification.actual}`,
                'error',
            )
            return
        }

        logger?.log?.('updater', `Verified ${assetLookupName} SHA-256: ${verification.actual}`)

        if (process.platform === 'win32') {
            const openError = await electron.shell.openPath(installerPath)
            if (openError) {
                throw new Error(`Failed to launch installer: ${openError}`)
            }
            electron.app.quit()
        } else if (process.platform === 'darwin') {
            const openError = await electron.shell.openPath(installerPath)
            if (openError) {
                throw new Error(`Failed to open update image: ${openError}`)
            }
        } else {
            if (localFileName.endsWith('.AppImage')) {
                await fs.promises.chmod(installerPath, 0o755)
            }
            electron.shell.showItemInFolder(installerPath)
            showDialog(`${t('updater.installerReadyLinux')}\n${installerPath}\nSHA-256: ${verification.actual}`)
        }
    } catch (error) {
        await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {})
        logger?.log?.('updater', 'Update download/install failed:', error)
        showDialog(t('updater.unableToCheckForUpdates'), 'error')
    }
}

export async function showUpdateDialog(release: GithubReleaseObject, logger?: any) {
    const { response } = await electron.dialog.showMessageBox({
        title: electron.app.getName(),
        type: 'info',
        message: t('updater.newReleaseAvailable'),
        detail: `${t('updater.installedVersion')} ${electron.app.getVersion()}\n${t('updater.latestVersion')} ${release.tag_name}\n\n${release.body || ''}`.trim(),
        buttons: [t('updater.installNowBtn'), t('updater.laterBtn')],
        defaultId: 0,
        cancelId: 1,
    })

    if (response === 0) {
        await downloadVerifyAndInstall(release, logger)
    }
}

const showDialog = (detail: string, type: 'none' | 'info' | 'error' | 'question' | 'warning' = 'info') => {
    void electron.dialog.showMessageBox({
        title: electron.app.getName(),
        message: t('updater.updateChecker'),
        buttons: [t('updater.closeBtn')],
        defaultId: 0,
        cancelId: 0,
        type,
        detail,
    })
}
