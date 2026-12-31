export const defaultSettings = {
    xhome_bitrate: 0,
    xcloud_bitrate: 0,
    xcloud_show_non_entitled: true,
    // Monthly cloud play limit in hours for the play time counter (0 = no limit), see shared/cloudUsage.ts.
    xcloud_monthly_limit_hours: 0,
    // Title ids pinned to Home (newest first), see shared/pins.ts.
    // Plain JS on purpose: the main-process bundle also imports this file without TypeScript.
    xcloud_pinned: [''].slice(1),
    // Escape hatch: keep the pre-1.4 consoles-only Home and the separate xCloud page.
    ui_classic_layout: false,
    // TV mode: the main window opens fullscreen on Home, like a console.
    ui_tv_mode: false,
    // Set once the one-time note about the 1.4 library buttons has been dismissed.
    ui_tip_library_buttons_seen: false,
    video_profiles: [],
    video_codec: 'h264',
    stream_resolution: 0,
    // Streaming profile picked for a single cloud game, by title id, see shared/streamProfiles.ts.
    stream_title_profiles: {},
    discord_rpc_enabled: false,
    discord_rpc_client_id: '',
    preferred_game_language: 'en-US',
    controller_vibration: true,
    controller_vibration_strength: 100,
    video_size: 'default',
    force_region_ip: '',
    input_touch: false,
    touch_layout_preset: 'standard',
    input_mousekeyboard: false,
    input_mouse_sensitivity: 50,
    input_mousekeyboard_config: {
        ArrowLeft: 'DPadLeft',
        ArrowUp: 'DPadUp',
        ArrowRight: 'DPadRight',
        ArrowDown: 'DPadDown',

        Enter: 'A',
        a: 'A',

        Backspace: 'B',
        b: 'B',

        x: 'X',
        y: 'Y',

        '[': 'LeftShoulder',
        ']': 'RightShoulder',

        '-': 'LeftTrigger',
        '=': 'RightTrigger',

        v: 'View',
        m: 'Menu',
        n: 'Nexus',
    },
    input_newgamepad: false,
    // Keyboard to Gamepad: the mouse on a stick, presets by genre (bindings by KeyboardEvent.code)
    input_kbm_mouse: false,
    input_kbm_mouse_sensitivity: 50,
    input_kbm_invert_y: false,
    input_kbm_presets: [],
    input_kbm_default_preset: 'builtin:action',
    input_kbm_title_presets: {},
    input_kbm_remote_preset: '',
    input_kbm_autoselect: true,
    input_kbm_native_hint: true,
    input_kbm_native_titles: {},
    input_kbm_migrated: false,
    input_kbm_keys_hint_shown: false,
    input_local_coop: false,
    input_gamepad_remap: {},
    input_menu_shortcut: 'lb_rb_menu',
    input_menu_shortcut_hold_ms: 400,
    input_gyro_mode: 'off',
    input_gyro_activation: 'left_trigger',
    input_gyro_yaw_axis: 'auto',
    input_gyro_swap_axes: false,
    input_gyro_sensitivity: 100,
    input_gyro_deadzone: 2,
    input_gyro_anti_deadzone: 12,
    input_gyro_smoothing: 20,
    input_gyro_invert_x: false,
    input_gyro_invert_y: false,
    input_gyro_bias_yaw: 0,
    input_gyro_bias_pitch: 0,
    input_gyro_bias_roll: 0,
    app_lowresolution: false,
    clarity_boost_strength: 0,
    video_upscaler: 'off',
    video_upscaler_sharpness: 0.5,
    video_frame_pacing: 'off',
    video_hdr_mode: 'off',
    video_hdr_preset: 'balanced',
    video_hdr_peak_nits: 600,
    video_hdr_highlight_boost: 0.35,
    video_hdr_vibrance: 0.2,
    video_hdr_black_crush: 0.02,
    video_hdr_wayland: false,
    video_lsfg_compat: false,
    stream_fps_overlay: false,
    stream_fps_overlay_pos: { x: 16, y: 78 },

    video_enabled: true,
    audio_enabled: true,
    // Prefer sound in time with the picture over sound without gaps. Read when the app starts.
    audio_sync_priority: false,
    stream_volume: 1,
    // Device ids from navigator.mediaDevices. '' means system default.
    audio_input_device: '',
    audio_output_device: '',

    // WebUI
    webui_autostart: false,
    webui_port: 9003,
    webui_allow_lan: false,

    // Auto-updater policy
    updater_auto_check: true,
    updater_skipped_version: '',
    updater_snooze_until_utc: 0,
    updater_last_check_utc: 0,

    // Remote Play public port forwarding (global default + per-console overrides)
    remote_port: 9002,
    remote_port_consoles: {},

    // On-screen keyboard for text fields: 'auto' = Steam keyboard in a Steam session, the built-in one elsewhere;
    // 'steam' = Steam keyboard only; 'off' = none.
    ui_onscreen_keyboard: 'auto',

    // Selected language for i18n. Empty means: follow the system language
    language: '',
}
