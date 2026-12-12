/** Size the interface is drawn for when it is seen from a sofa. */
const REFERENCE_WIDTH = 1920
const REFERENCE_HEIGHT = 1080
const MAX_ZOOM = 4

/**
 * How much TV mode enlarges the interface, from the size of the window in system pixels.
 * A 4K screen without system scaling gives 2; screens up to 1080p, or already scaled by the system, stay at 1.
 */
export function tvZoomFactor(width: number, height: number): number {
    const zoom = Math.min(width / REFERENCE_WIDTH, height / REFERENCE_HEIGHT)
    if (!Number.isFinite(zoom) || zoom <= 1) return 1
    return Math.min(MAX_ZOOM, Math.round(zoom * 100) / 100)
}
