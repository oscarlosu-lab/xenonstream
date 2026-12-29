import { PICTURE_WAIT_LIMIT_MS } from '../../shared/streamLaunch'

const CHECK_MS = 100

/**
 * Calls `onReady` once the video is shown with the given height, or after `limitMs` whatever it shows by then.
 * Listens for the video's `resize` event when available to react immediately, with a 100 ms poll fallback.
 * Returns a function that stops waiting without calling it.
 */
export function waitForPictureHeight(
    readVideo: () => HTMLVideoElement | null | undefined,
    height: number,
    onReady: () => void,
    limitMs = PICTURE_WAIT_LIMIT_MS,
): () => void {
    const startedAt = Date.now()
    let done = false
    let boundVideo: HTMLVideoElement | undefined

    const unbind = () => {
        if (boundVideo && typeof boundVideo.removeEventListener === 'function') {
            boundVideo.removeEventListener('resize', check)
        }
        boundVideo = undefined
    }

    const bind = (video: HTMLVideoElement | null | undefined) => {
        if (video === boundVideo) {
            return
        }
        unbind()
        if (video && typeof video.addEventListener === 'function') {
            boundVideo = video
            video.addEventListener('resize', check)
        }
    }

    const stop = () => {
        if (done) {
            return
        }
        done = true
        clearInterval(timer)
        unbind()
    }

    const check = () => {
        if (done) {
            return
        }
        const video = readVideo()
        bind(video)
        if (video?.videoHeight === height || Date.now() - startedAt >= limitMs) {
            stop()
            onReady()
        }
    }

    const timer = setInterval(check, CHECK_MS)
    bind(readVideo())
    return stop
}
