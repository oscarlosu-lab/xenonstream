import React from 'react'
import type { TFunction } from 'i18next'
import { codeLabel, mouseCodeLabelKey } from '../../shared/keyCodes'
import type { KbmPreset } from '../../shared/kbmPresets'
import type { Bindings, PadControl } from '../../shared/virtualPad'

type LayoutMap = { get(code: string): string | undefined }

// Names printed on a controller: the same in every language
const PAD_ABBREVIATIONS: Partial<Record<PadControl, string>> = {
    A: 'A',
    B: 'B',
    X: 'X',
    Y: 'Y',
    LeftShoulder: 'LB',
    RightShoulder: 'RB',
    LeftTrigger: 'LT',
    RightTrigger: 'RT',
    LeftThumb: 'LS',
    RightThumb: 'RS',
}

/** The user's keyboard layout (which character each physical key types), when the browser can tell. */
export function useKeyboardLayout(): LayoutMap | null {
    const [layout, setLayout] = React.useState<LayoutMap | null>(null)
    React.useEffect(() => {
        let cancelled = false
        const keyboard = (typeof navigator !== 'undefined' ? (navigator as any).keyboard : undefined)
        if (keyboard && typeof keyboard.getLayoutMap === 'function') {
            keyboard.getLayoutMap().then((map: LayoutMap) => {
                if (!cancelled) {
                    setLayout(map)
                }
            }).catch(() => {
                // Unknown layout: the physical names are shown
            })
        }
        return () => {
            cancelled = true
        }
    }, [])
    return layout
}

export function presetName(preset: KbmPreset, t: TFunction): string {
    if (preset.builtIn && preset.genre) {
        return t('settings.kbm.genres.' + preset.genre)
    }
    return preset.name
}

export function controlLabel(control: PadControl, t: TFunction): string {
    return PAD_ABBREVIATIONS[control] ?? t('settings.kbm.controls.' + control)
}

export function keyLabel(code: string, layout: LayoutMap | null, t: TFunction): string {
    const mouseKey = mouseCodeLabelKey(code)
    return mouseKey ? t('settings.kbm.keys.' + mouseKey) : codeLabel(code, layout)
}

/** Key -> what it does, for display: a combo reads "LB + A". */
export function bindingRows(bindings: Bindings, layout: LayoutMap | null, t: TFunction): { code: string; key: string; action: string }[] {
    return Object.entries(bindings).map(([code, controls]) => ({
        code,
        key: keyLabel(code, layout, t),
        action: controls.map((control) => controlLabel(control, t)).join(' + '),
    }))
}
