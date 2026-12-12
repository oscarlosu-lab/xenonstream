import { PICTURE_WAIT_LIMIT_MS } from '../../shared/streamLaunch'

const CHECK_MS = 100

/**
 * Calls `onReady` once the video is shown with the given height, or after `limitMs` whatever it shows by then.
 * Returns a function that stops waiting without calling it.
 */
export function waitForPictureHeight(
    readVideo: () => HTMLVideoElement | null | undefined,
    height: number,
    onReady: () => void,
    limitMs = PICTURE_WAIT_LIMIT_MS,
): () => void {
    const startedAt = Date.now()
    const timer = setInterval(() => {
        if (readVideo()?.videoHeight === height || Date.now() - startedAt >= limitMs) {
            clearInterval(timer)
            onReady()
        }
    }, CHECK_MS)
    return () => clearInterval(timer)
}
