export type HdrMode = 'off' | 'auto' | 'native' | 'pseudo'
export type HdrPreset = 'natural' | 'balanced' | 'vivid'
export type ResolvedHdrMode = 'off' | 'native' | 'pseudo'

export interface VideoHdrConfig {
    mode: HdrMode;
    preset: HdrPreset;
    peakNits: number;
    highlightBoost: number;
    vibrance: number;
    blackCrush: number;
    waylandHdr?: boolean;
}

export interface HdrUniformValues {
    hdrModeInt: number;
    peakGain: number;
    highlightBoost: number;
    vibrance: number;
    blackCrush: number;
    paperWhiteNits: number;
}

const VALID_HDR_MODES = new Set<HdrMode>(['off', 'auto', 'native', 'pseudo'])
const VALID_HDR_PRESETS = new Set<HdrPreset>(['natural', 'balanced', 'vivid'])
const BT2408_PAPER_WHITE_NITS = 203

export const DEFAULT_HDR_CONFIG: VideoHdrConfig = {
    mode: 'off',
    preset: 'balanced',
    peakNits: 600,
    highlightBoost: 0.35,
    vibrance: 0.2,
    blackCrush: 0.02,
    waylandHdr: false,
}

export function normalizeHdrMode(raw: unknown): HdrMode {
    if (typeof raw === 'string' && VALID_HDR_MODES.has(raw as HdrMode)) {
        return raw as HdrMode
    }
    return 'off'
}

export function normalizeHdrPreset(raw: unknown): HdrPreset {
    if (typeof raw === 'string' && VALID_HDR_PRESETS.has(raw as HdrPreset)) {
        return raw as HdrPreset
    }
    return 'balanced'
}

export function getPresetHdrValues(
    preset: HdrPreset,
): Pick<VideoHdrConfig, 'highlightBoost' | 'vibrance' | 'blackCrush'> {
    switch (preset) {
        case 'natural':
            return { highlightBoost: 0.2, vibrance: 0.1, blackCrush: 0.01 }
        case 'vivid':
            return { highlightBoost: 0.55, vibrance: 0.35, blackCrush: 0.03 }
        case 'balanced':
        default:
            return { highlightBoost: 0.35, vibrance: 0.2, blackCrush: 0.02 }
    }
}

function clampFinite(raw: unknown, min: number, max: number, fallback: number): number {
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        return fallback
    }
    return Math.min(max, Math.max(min, raw))
}

export function clampHdrConfig(raw: Partial<VideoHdrConfig> = {}): VideoHdrConfig {
    return {
        mode: normalizeHdrMode(raw.mode),
        preset: normalizeHdrPreset(raw.preset),
        peakNits: Math.round(clampFinite(raw.peakNits, 200, 2000, DEFAULT_HDR_CONFIG.peakNits)),
        highlightBoost: clampFinite(raw.highlightBoost, 0, 1, DEFAULT_HDR_CONFIG.highlightBoost),
        vibrance: clampFinite(raw.vibrance, 0, 1, DEFAULT_HDR_CONFIG.vibrance),
        blackCrush: clampFinite(raw.blackCrush, 0, 0.15, DEFAULT_HDR_CONFIG.blackCrush),
        waylandHdr: Boolean(raw.waylandHdr),
    }
}

export function detectHdrDisplay(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return false
    }
    try {
        return window.matchMedia('(dynamic-range: high)').matches
    } catch {
        return false
    }
}

export function resolveActiveHdrMode(mode: HdrMode, displayIsHdr: boolean): ResolvedHdrMode {
    const normalized = normalizeHdrMode(mode)
    if (normalized === 'off') return 'off'
    if (normalized === 'native') return 'native'
    if (normalized === 'pseudo') return 'pseudo'
    return displayIsHdr ? 'native' : 'pseudo'
}

export function computeHdrUniforms(config: VideoHdrConfig, resolved: ResolvedHdrMode): HdrUniformValues {
    const hdrModeInt = resolved === 'native' ? 2 : (resolved === 'pseudo' ? 1 : 0)
    return {
        hdrModeInt,
        peakGain: Math.max(1.2, config.peakNits / BT2408_PAPER_WHITE_NITS),
        highlightBoost: config.highlightBoost,
        vibrance: config.vibrance,
        blackCrush: config.blackCrush,
        paperWhiteNits: BT2408_PAPER_WHITE_NITS,
    }
}

export const HDR_AND_SPLIT_GLSL_SNIPPET = `
vec3 applyXenonHdr(vec3 srgb, int hdrMode, float peakGain, float highlightBoost, float vibrance, float blackCrush) {
    if (hdrMode == 0) {
        return srgb;
    }

    vec3 c = clamp(srgb, 0.0, 1.0);
    if (blackCrush > 0.0) {
        c = max(c - vec3(blackCrush), vec3(0.0)) / max(1.0 - blackCrush, 0.001);
    }

    vec3 lin = pow(max(c, vec3(0.0)), vec3(2.2));

    if (vibrance > 0.0) {
        float luma = dot(lin, vec3(0.2126, 0.7152, 0.0722));
        float maxC = max(lin.r, max(lin.g, lin.b));
        float minC = min(lin.r, min(lin.g, lin.b));
        float sat = (maxC > 0.0001) ? (maxC - minC) / maxC : 0.0;
        float boost = 1.0 + vibrance * (1.0 - sat);
        lin = max(vec3(0.0), mix(vec3(luma), lin, boost));
    }

    float knee = 0.65;
    float peakVal = max(lin.r, max(lin.g, lin.b));
    if (peakVal > knee) {
        float t = clamp((peakVal - knee) / max(1.0 - knee, 0.001), 0.0, 1.0);
        float smoothT = t * t * (3.0 - 2.0 * t);
        if (hdrMode == 2) {
            float gain = mix(1.0, peakGain, smoothT);
            lin *= gain;
            return pow(lin, vec3(1.0 / 2.2));
        } else {
            float targetGain = 1.0 + highlightBoost * 0.75 * smoothT;
            vec3 expanded = lin * targetGain;
            // C1 soft shoulder back into [0.0, 1.0] for SDR/OLED displays
            vec3 shoulder = expanded / (1.0 + max(expanded - vec3(0.85), vec3(0.0)) * 0.65);
            return pow(clamp(shoulder, 0.0, 1.0), vec3(1.0 / 2.2));
        }
    }

    // The float canvas is extended sRGB: gamma encoded like the normal one, only without the limit at 1.0
    if (hdrMode == 2) {
        return pow(lin, vec3(1.0 / 2.2));
    }
    return pow(clamp(lin, 0.0, 1.0), vec3(1.0 / 2.2));
}

vec3 applySplitCompare(vec2 uv, vec3 originalRgb, vec3 enhancedRgb, float splitPos) {
    if (splitPos < 0.0) {
        return enhancedRgb;
    }
    if (abs(uv.x - splitPos) < 0.0018) {
        return vec3(0.06, 0.92, 0.68);
    }
    return (uv.x < splitPos) ? originalRgb : enhancedRgb;
}
`
