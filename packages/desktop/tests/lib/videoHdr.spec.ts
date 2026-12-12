import {
    clampHdrConfig,
    computeHdrUniforms,
    getPresetHdrValues,
    HDR_AND_SPLIT_GLSL_SNIPPET,
    normalizeHdrMode,
    normalizeHdrPreset,
    resolveActiveHdrMode,
} from '../../lib/videoHdr'

describe('videoHdr config and GLSL helpers', () => {
    it('normalizes modes and presets with safe defaults', () => {
        expect(normalizeHdrMode('auto')).toBe('auto')
        expect(normalizeHdrMode('native')).toBe('native')
        expect(normalizeHdrMode('pseudo')).toBe('pseudo')
        expect(normalizeHdrMode('invalid')).toBe('off')

        expect(normalizeHdrPreset('natural')).toBe('natural')
        expect(normalizeHdrPreset('vivid')).toBe('vivid')
        expect(normalizeHdrPreset('unknown')).toBe('balanced')
    })

    it('clamps HDR config bounds and resolves auto mode by display capability', () => {
        const clamped = clampHdrConfig({
            mode: 'auto',
            preset: 'vivid',
            peakNits: 9999,
            highlightBoost: -2,
            vibrance: 4,
            blackCrush: 0.9,
        })
        expect(clamped.peakNits).toBe(2000)
        expect(clamped.highlightBoost).toBe(0)
        expect(clamped.vibrance).toBe(1)
        expect(clamped.blackCrush).toBe(0.15)

        expect(resolveActiveHdrMode('auto', true)).toBe('native')
        expect(resolveActiveHdrMode('auto', false)).toBe('pseudo')
        expect(resolveActiveHdrMode('off', true)).toBe('off')

        const vivid = getPresetHdrValues('vivid')
        expect(vivid.highlightBoost).toBeGreaterThan(getPresetHdrValues('natural').highlightBoost)
    })

    it('computes BT.2408 peakGain uniforms and exposes GLSL HDR + A/B split functions', () => {
        const cfg = clampHdrConfig({ mode: 'native', peakNits: 812 })
        const nativeUniforms = computeHdrUniforms(cfg, 'native')
        expect(nativeUniforms.hdrModeInt).toBe(2)
        expect(nativeUniforms.peakGain).toBeCloseTo(4.0, 2)

        const pseudoUniforms = computeHdrUniforms(cfg, 'pseudo')
        expect(pseudoUniforms.hdrModeInt).toBe(1)

        const offUniforms = computeHdrUniforms(cfg, 'off')
        expect(offUniforms.hdrModeInt).toBe(0)

        expect(HDR_AND_SPLIT_GLSL_SNIPPET).toContain('applyXenonHdr(')
        expect(HDR_AND_SPLIT_GLSL_SNIPPET).toContain('applySplitCompare(')
    })

    it('never hands linear light to the canvas, which expects gamma encoded values', () => {
        // Linear values were shown almost black
        expect(HDR_AND_SPLIT_GLSL_SNIPPET).not.toMatch(/return lin;/)
        expect(HDR_AND_SPLIT_GLSL_SNIPPET.match(/return pow\(lin, vec3\(1\.0 \/ 2\.2\)\);/g)).toHaveLength(2)
    })
})
