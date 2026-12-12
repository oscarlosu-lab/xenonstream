/**
 * Whether the graphics card can decode the video of the running stream.
 * The browser engine only names the decoder in use while the microphone is open, so otherwise this asks
 * what the device can do with the same codec and size. `null` when it cannot tell.
 */
export async function gpuVideoDecoding(
    video: { powerEfficientDecoder?: boolean } | undefined,
    codec: string,
    width: number,
    height: number,
): Promise<boolean | null> {
    if (typeof video?.powerEfficientDecoder === 'boolean') {
        return video.powerEfficientDecoder
    }
    if (!codec || codec === '--' || width <= 0 || height <= 0) {
        return null
    }
    try {
        const info = await navigator.mediaCapabilities.decodingInfo({
            type: 'webrtc',
            video: { contentType: 'video/' + codec, width, height, bitrate: 20_000_000, framerate: 60 },
        })
        return info.supported ? info.powerEfficient : null
    } catch {
        return null
    }
}
