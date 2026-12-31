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
import { showAppNotice, showAppNoticeChoice } from './notice'
import { plainReleaseNotes } from '../../shared/releaseNotes'
import {
    createUpdateSnoozeUntil,
    findSha256SumsAsset,
    getLocalInstallerFileName,
    GithubReleaseObject,
    retryWhileLocked,
    normalizeVersion,
    selectLatestRelease,
    selectReleaseAsset,
    shouldPromptForUpdate,
    shouldRunAutomaticUpdateCheck,
    verifyDownloadedAsset,
    writeStreamToFile,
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
const PERIODIC_CHECK_MS = 60 * 60 * 1000

let periodicTimer: ReturnType<typeof setInterval> | undefined

interface UpdaterStoreLike {
    get?(key: string, defaultValue?: unknown): unknown;
    set?(key: string, value: unknown): void;
}

function getStore(logger: unknown): UpdaterStoreLike | undefined {
    const candidate = (logger as { _store?: UpdaterStoreLike } | undefined)?._store
    return candidate && typeof candidate.get === 'function' && typeof candidate.set === 'function'
        ? candidate
        : undefined
}

function readAutoCheckEnabled(logger: unknown): boolean {
    const store = getStore(logger)
    if (!store) return true
    const settings = store.get?.('settings', {})
    return settings && typeof settings === 'object'
        ? (settings as Record<string, unknown>).updater_auto_check !== false
        : true
}

function readUpdaterState(logger: unknown): Record<string, unknown> {
    const store = getStore(logger)
    if (!store) return {}
    const current = store.get?.('updater_state', {})
    return current && typeof current === 'object' ? (current as Record<string, unknown>) : {}
}

function patchUpdaterState(logger: unknown, patch: Record<string, unknown>): void {
    const store = getStore(logger)
    if (!store) return
    const current = readUpdaterState(logger)
    store.set?.('updater_state', { ...current, ...patch })
}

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

    if (!periodicTimer) {
        periodicTimer = setInterval(runUpdateCheck, PERIODIC_CHECK_MS)
        if (typeof periodicTimer.unref === 'function') {
            periodicTimer.unref()
        }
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

    const isManual = !silent
    const nowMs = Date.now()
    const autoCheckEnabled = readAutoCheckEnabled(logger)
    const state = readUpdaterState(logger)
    const lastCheckMs = Number(state.last_check_utc ?? 0)
    const skippedVersion = String(state.skipped_version ?? '')
    const snoozeUntilMs = Number(state.snooze_until_utc ?? 0)

    if (!isManual && !shouldRunAutomaticUpdateCheck(autoCheckEnabled, lastCheckMs, nowMs)) {
        logger.log('updater', __filename + '[checkForUpdates()] Skipping automatic check due to cooldown or user preference.')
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

        latestRelease = selectLatestRelease(releases, Boolean(prereleases))
        patchUpdaterState(logger, { last_check_utc: nowMs })
    } catch (error) {
        console.error(error)
        logger.log('updater', __filename + '[checkForUpdates()] Error while checking for updates:', error)

        if (!silent) {
            showDialog(logger, t('updater.unableToCheckForUpdates'), 'error')
        }
    }

    if (!latestRelease) return

    if (compare(latestRelease.tag_name, electron.app.getVersion(), '>')) {
        if (!shouldPromptForUpdate(latestRelease.tag_name, autoCheckEnabled, skippedVersion, snoozeUntilMs, nowMs, isManual)) {
            logger.log('updater', __filename + '[checkForUpdates()] Suppressing update prompt due to snooze/skip:', latestRelease.tag_name)
            return
        }
        logger.log('updater', __filename + '[checkForUpdates()] New version found:', latestRelease.tag_name)
        await showUpdateDialog(latestRelease, logger)
    } else {
        logger.log('updater', __filename + '[checkForUpdates()] Application is newest version. Current version:', electron.app.getVersion(), 'Newest version:', latestRelease.tag_name)
        if (!silent) {
            showDialog(logger, t('updater.alreadyOnLatestVersion') + electron.app.getVersion() + '. ' + t('updater.newestVersion') + ' ' + latestRelease.tag_name)
        }
    }
}

async function downloadToFile(url: string, destPath: string): Promise<void> {
    const response = await axios.get(url, {
        responseType: 'stream',
        timeout: DOWNLOAD_TIMEOUT_MS,
    })

    await writeStreamToFile(response.data, destPath)
}

async function openInstaller(installerPath: string, failurePrefix: string): Promise<void> {
    await retryWhileLocked(async () => {
        const openError = await electron.shell.openPath(installerPath)
        if (openError) {
            throw new Error(`${failurePrefix}: ${openError}`)
        }
    })
}

async function downloadVerifyAndInstall(release: GithubReleaseObject, logger): Promise<void> {
    const asset = selectReleaseAsset(release.assets, process.platform)
    const sumsAsset = findSha256SumsAsset(release.assets)

    if (!asset || !sumsAsset) {
        const safeReleaseUrl = parseSafeExternalUrl(release.html_url)
        const download = await showAppNotice(logger, {
            type: 'warning',
            message: t('updater.newReleaseAvailable'),
            detail: `${release.tag_name}\n${t('updater.unableToCheckForUpdates')}`,
            confirmLabel: safeReleaseUrl ? t('updater.downloadBtn') : undefined,
            closeLabel: safeReleaseUrl ? t('updater.laterBtn') : t('updater.closeBtn'),
        })
        if (download && safeReleaseUrl) {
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
                logger,
                `${t('updater.integrityFailed')}\nExpected: ${verification.expected ?? 'missing'}\nActual: ${verification.actual}`,
                'error',
            )
            return
        }

        logger?.log?.('updater', `Verified ${assetLookupName} SHA-256: ${verification.actual}`)

        if (process.platform === 'win32') {
            await openInstaller(installerPath, 'Failed to launch installer')
            electron.app.quit()
        } else if (process.platform === 'darwin') {
            await openInstaller(installerPath, 'Failed to open update image')
        } else {
            if (localFileName.endsWith('.AppImage')) {
                await fs.promises.chmod(installerPath, 0o755)
            }
            electron.shell.showItemInFolder(installerPath)
            showDialog(logger, `${t('updater.installerReadyLinux')}\n${installerPath}\nSHA-256: ${verification.actual}`)
        }
    } catch (error) {
        await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {})
        logger?.log?.('updater', 'Update download/install failed:', error)
        showDialog(logger, t('updater.unableToCheckForUpdates'), 'error')
    }
}

export async function showUpdateDialog(release: GithubReleaseObject, logger?: any) {
    const choice = await showAppNoticeChoice(logger, {
        message: t('updater.newReleaseAvailable'),
        detail: `${t('updater.installedVersion')} ${electron.app.getVersion()}\n${t('updater.latestVersion')} ${release.tag_name}\n\n${plainReleaseNotes(release.body || '')}`.trim(),
        confirmLabel: t('updater.installNowBtn'),
        closeLabel: t('updater.laterBtn'),
        secondaryLabel: t('updater.skipVersionBtn'),
    })

    if (choice === 'confirm') {
        patchUpdaterState(logger, { snooze_until_utc: 0, skipped_version: '' })
        await downloadVerifyAndInstall(release, logger)
    } else if (choice === 'secondary') {
        patchUpdaterState(logger, {
            skipped_version: normalizeVersion(release.tag_name),
            snooze_until_utc: 0,
        })
    } else if (choice === 'close') {
        patchUpdaterState(logger, { snooze_until_utc: createUpdateSnoozeUntil(Date.now()) })
    }
}

// `logger` is the application, which owns the window that shows the message.
function showDialog(logger: unknown, detail: string, type: 'info' | 'error' = 'info') {
    showAppNotice(logger, {
        type,
        message: t('updater.updateChecker'),
        detail,
        closeLabel: t('updater.closeBtn'),
    }).catch((error) => console.error(error))
}
