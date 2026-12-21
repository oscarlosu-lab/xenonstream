# Changelog

## v1.4.3 (2026-12-21) — Native Windows WinRT Gyroscope Polling, Anti-Deadzone & Calibration Persistence

- **Native Windows WinRT Sensor Bridge (`main/helpers/winSensorBridge.ts`, `main/ipc.ts`, `main/preload.ts`)**: Polls `Windows.Devices.Sensors.Gyrometer.GetDefault().GetCurrentReading()` and `Accelerometer.GetDefault().GetCurrentReading()` synchronously (~100 Hz) via built-in Windows PowerShell with zero native addons or admin rights, reading the device model (`SystemProductName`), ref-counted per window with clean teardown on `before-quit`, eliminating Chromium/WinRT `ReadingChanged` stalls on Bosch BMI323 Windows handhelds (ROG Ally / Ally X / ROG Xbox Ally X / Legion Go / MSI Claw). Source priority: `WebHID > Windows Native > Gamepad Pose > Generic Sensor > DeviceMotion`.
- **Frozen Sensor Buffer Guard (`renderer/lib/gyroService.ts`)**: Stops 150 ms Generic Sensor flicker back to `DeviceMotion` and zeroes frozen Chromium shared-memory readings stuck bit-identically for >450 ms (`FROZEN_BUFFER_MS = 450`, `FROZEN_MIN_MAG_DPS = 1.5 °/s`).
- **Smart Handheld Axes, Variance Auto-Calibration & Persisted 3-Axis Bias (`shared/gyroProcessor.ts`, `shared/gyroProtocol.ts`)**: Upgraded `Auto` horizontal turn axis to Smart Handheld Combined (both steering-wheel/seesaw tilt and horizontal pan work in every posture; explicit `Player Space` gravity projection kept as a selectable mode), aligned `rotateXYForScreen` 90°/270° mapping with Chromium's `SensorReadingRemapper`, replaced fixed 2.5 °/s auto-bias with variance-based stillness calibration (auto-zeroing resting sensor bias up to ±15 °/s such as `-3.1 °/s` pitch drift), and persisted 3-axis manual calibration offsets (`biasYaw`, `biasPitch`, `biasRoll`) applied pre-axis-resolution with one-click `Calibrate / Zero` and `Reset Calibration` in *Settings → Input*.
- **Right-Stick Anti-Deadzone (`shared/gyroProcessor.ts`, `settings/input.tsx`, `systemmenu.tsx`)**: Added circular radial Right Stick Anti-Deadzone (default `12%`, range `0–35%`) with smooth ramp and `100 °/s` full-stick scale to overcome console/xCloud in-game inner deadzones symmetrically.
- **Live Gyroscope Diagnostics & Trusted-Origin Permission Fix (`main/helpers/hidPermissions.ts`, `settings/input.tsx`)**: Added raw sensor + gravity diagnostic readout and `Windows Native` source badge + device model in Live Gyroscope Test; restored explicit trusted-origin permission allowlist (`sensors`, `hid`, `pointerLock`, `fullscreen`, `media`, `audioCapture`, clipboard, `keyboardLock`, `notifications`) while denying untrusted origins.
- **16-Language i18n Parity & Tests**: Updated all 16 locales (736 keys each, 100% parity, UTF-8 no BOM) and expanded sanitizer tests (**477 automated tests**: 66 Jest suites / 470 tests + 7 xCloud tests).

## v1.4.2 (2026-12-21) — Library Scroll Recovery, Frozen Filter Context, Hold-RT A–Z Wheel & Handheld Gyroscope Fix

- **Library Scroll-Up Recovery**: Added safe `scroll-padding` on `#app_body`, fixed double bottom `scroll-margin` on game tiles (`156px 0 16px`), ensured focused controls clear the fixed header/breadcrumb/sticky bars via `ensureElementVisibleInScrollContainer()`, switched all top resets to `scrollAppBodyToTop()`, and excluded fixed breadcrumb links in `closestInVerticalBand()` so pressing Up walks cleanly through Categories → Letters → Sort → Access → Search back to `scrollTop = 0`.
- **Frozen Active-Filter Context Bar**: Added a compact `.catalogfilters_stickycontext` row inside the sticky Library bar showing active Ownership, Sort, Letter (`RT` wheel shortcut), active filter count, search query, category, and game count while scrolling.
- **Hold-`RT` (`R2`) Radial A–Z Letter Wheel**: Short taps on `LT`/`RT` still jump one screen; holding `RT` (≥ 320 ms) opens a 28-slot circular wheel (`All`, `#`, `A`–`Z`) with stick-aim release selection, sticky-open D-Pad/mouse/touch selection, `B` cancel without bouncing out of the Library (`wasWheelModal` carried-input guard), and initial-focus targeting (`[data-gamepad-initial-focus]`) so cached mid-grid tiles never hijack scroll position.
- **Windows Handheld Gyroscope Fix, Player Space & Live Tester**: Fixed Chromium `DeviceMotionEvent.rotationRate` axis order (`alpha, beta, gamma` = `gx, gy, gz`) and screen rotation (`0/90/180/270°`), prioritized Generic Sensor API (`referenceFrame: 'screen'`) with scoped origin permission, added **Player Space** gravity-projected `auto` horizontal turn axis (`auto`, `yaw`, `roll`, `combined`) plus `Swap X / Y`, and added a **Live Gyroscope Test & Calibrate** widget in *Settings → Input* and quick controls in the System Menu.
- **16-Language i18n Parity & Tests**: Full translations across all 16 locales (UTF-8 no BOM) and new regression suites covering scroll recovery, the radial wheel, and handheld gyroscope axes (**475 automated tests**: 66 Jest suites / 468 tests + 7 xCloud tests).

## v1.4.1 (2026-12-16) — Gamepad Navigation, Auto-Keyboard Guard & Sticky Library Categories

- **Horizontal Strip Navigation (`use-gamepad-navigation.ts`)**: Pressing Left / Right inside category or A–Z letter strips now stays strictly within that strip and never drops down onto tall game tiles below.
- **Sequential Band-by-Band Vertical Navigation**: Pressing Up / Down in Settings and Library now steps cleanly to the immediate next row/band (and stays inside the Library grid until reaching Row 1) instead of skipping intermediate sections to hit a distant aligned control.
- **No Unwanted Virtual Keyboard Popups While Browsing**: Moving gamepad focus across text or number fields (such as *Monthly cloud limit*, *Remote Play port*, *Web UI port*, or *Search*) no longer opens Windows Touch Keyboard / SteamOS virtual keyboard automatically; it opens only when you explicitly confirm with `A` or `Y` (or click/type).
- **Sticky Library Categories Bar**: The Library categories strip (`LB` / `RB`) with the active category and game count now stays pinned below the header while scrolling, with adjusted `scroll-margin` and `LT`/`RT` jump height so focused tiles are never hidden (**465 automated tests**: 65 Jest suites / 458 tests + 7 xCloud tests).

## v1.4.0 (2026-12-15) — Console-Style Experience, On-Screen Keyboard, Profiles & Faster Launches

- **Console-Style Home**: A single Home made of horizontal rows: Jump back in, Pinned, My consoles, Recently added to Game Pass and Optimized for Xbox Series X|S, plus a Library tile. `/xcloud/home` now opens Home. Users without xCloud see only their consoles and pins. A **Classic layout** setting brings back the v1.3.0 home and library.
- **Pin to Home**: Press `☰` on any tile for an options menu (Play, Details, Pin/Unpin), or use the Pin button on the game page. Up to 30 pins, kept in pin order.
- **Xbox Series-Style Library**: Dedicated Sort & Novedades bar (`Default`, `Recently added` / `Novedades`, `A–Z` with Xbox-style letter section headers, `Z–A`, `Release date`, `Last played`), an A–Z letter jump/filter bar (`All`, `#`, `A`–`Z` with live per-letter availability), an expandable Xbox-style Filters panel (`Console`, `Input`: Controller / Mouse & keyboard, `Number of players`, `Capabilities`), a live game counter, category tabs switched with `LB` / `RB`, continuous scroll, and `LT` / `RT` screen jumps. Ownership filters (All, Playable, Game Pass, Free to play) sit above the bars. A one-time tip explains the new buttons to users coming from earlier versions.
- **Tile Badges**: Game Pass, Free, Owned (approximate), Optimized for Series X|S, Xbox One and keyboard & mouse, read from the catalog. Free-to-play games are no longer counted as entitled.
- **Game Page**: Hero art, publisher and release date, badges, a screenshots row, a big Start Stream button, Pin to Home and **View in Store**.
- **Gamepad Reliability**: Every page gets an initial focus, retried while content loads; `B` on a text field clears or leaves it instead of going back; the right stick scrolls; the window takes focus on the first pad press. A button hints bar shows the buttons for each screen and the system menu combo.
- **On-Screen Keyboard**: A gamepad keyboard for text fields (`A` types, `X` deletes, `Y` space, `LT` / `RT` move the cursor, `☰` confirms, `B` closes). Inside a Steam session (Steam Deck, Big Picture) the Steam keyboard is still used. Settings > Input: Auto, Steam only or Off.
- **Faster xCloud Launch**: Faster session polling during start-up, state pushed to the page instead of polled, and network candidates sent as soon as they are ready, falling back to the previous behaviour if the connection fails. A per-phase launch timing breakdown is logged for diagnostics.
- **Mouse on a Stick & Keyboard Presets**: Keyboard to Gamepad can drive a stick with the mouse (pointer lock), genre presets and physical key codes, import/export of presets, and per-title native keyboard & mouse where the game supports it.
- **TV Mode**: Optional setting that starts XenonStream fullscreen and can be toggled live.
- **Streaming Profiles**: Balanced, Data saver, Low latency and Best quality set bitrate, resolution and frame pacing in one step. A cloud game can have its own profile, used only while it streams.
- **Cloud Play Time Counter**: Counts this month's xCloud play time on your device, with an optional monthly limit and warnings at 80 % and 100 %.
- **Network Test & Connection Summary**: Settings > Streaming can measure how fast each cloud region of the account answers. The in-game system menu shows latency, jitter, packet loss, bitrate and audio delay, with a good / fair / poor verdict.
- **Keep Audio in Sync**: Optional setting (off by default, needs an app restart) that makes the sound catch up sooner after a pause in the network, at the cost of a short gap.
- **Session Drop Notice**: When a stream ends on its own, an in-app notice shows the reason with Try again / Back buttons. Short network drops show a "trying to recover" banner, and refused requests show the server's reason instead of an internal address.
- **Newest Release Sort**: The library can be sorted by release date.
- **Lower Controller Delay**: The controller is read right when its data is sent instead of on a separate timer. The wait inside the app drops from 17 ms to 8 ms on average (34 ms to 16 ms at worst).
- **Frame Pacing**: No longer drops most frames when the network is uneven.
- **Endless Loading Screen**: If the server closes the session while it is still waiting, the launch now ends with the notice instead of loading forever.
- **Settings Tabs on Gamepad**: `LB` / `RB` change the Settings section and keep the focus in the page.
- **Right-to-Left Layout**: In Arabic, the friends list no longer covers Settings, the Settings tabs are visible again, and margins and game art are on the correct side.
- **In-App Questions**: End stream, quit, log out, power off and reset now ask inside the app instead of in a desktop dialog, so a controller can answer (`A` / `B`). `B` also offers to leave while a stream is still loading or queued. Renaming a keyboard preset works again.
- **Stream Toolbar**: Stays on one line at 1280 px wide (Steam Deck) instead of wrapping over the game.
- **Native HDR**: The picture is no longer almost black; the HDR canvas now gets gamma-encoded values, as it expects.
- **Held Buttons**: A button still held when the screen changes no longer acts on the new one. Confirming "End stream" with `A` could start the first game on Home.
- **Page Reload**: Reloading a page (`F5`) no longer leaves the window blank.
- **Sign-In Resilience**: Remote Play and cloud gaming sign in separately. If one does not answer, the app opens with the other, and missing cloud gaming appears on its own when the service is back, without a restart. A momentary failure of the subscription service no longer leaves the account with the free-to-play games only.
- **Safer Debug Logs**: Sign-in keys are no longer written to the debug log, so it can be shared to ask for help.
- **Start a Game from a Shortcut**: The `☰` menu of a cloud game has **Copy launch command**, to paste in a desktop shortcut or a Steam entry. It also works while the app is already open; a game in progress is never interrupted.
- **While Playing**: A mouse pointer that has not moved for two seconds is hidden, except in Mouse & Keyboard mode or with a menu open. The connection summary in the system menu says whether the graphics card can decode the video of the current game.
- **Cloud Time Left**: While you play in the cloud, the stream toolbar shows the time Xbox says you have left, with a reminder at 10 and 5 minutes and during the last minute. Home and Settings keep the last value with its date.
- **Desktop Shortcut**: The `☰` menu of a cloud game can create its desktop shortcut on Windows and Linux.
- **Console Filter and A–Z Order**: The library can show only Xbox Series X|S or Xbox One games and be sorted by name. Every tile keeps its console badge.
- **Clear Notices**: Failed sign-ins, streams and settings say what happened and what to do, and a launch that gets stuck offers Try again / Back. Release notes are shown as plain text. A game your account does not include says so, and an unusable answer from the server ends the launch instead of loading forever.
- **TV Mode on a 4K TV (Linux)**: The interface is enlarged to a readable size.
- **NVIDIA on Linux**: `--enable-features` on the command line is respected, so video can be decoded on an NVIDIA graphics card (install `nvidia-vaapi-driver` and start it with `--use-angle=gl-egl --enable-features=VaapiOnNvidiaGPUs`).
- **Friends**: People removed from the friends list no longer stay in the sidebar until the app restarts.
- **Stability & Fixes**: Long labels in Settings wrap instead of overflowing in narrow windows (Arabic included); remaining English strings translated; new strings in all 16 languages; synchronous vibration hook with null-actuator guard; per-title virtual KBM mode respected; main-process notice reload recovery; cleaned duplicate System Menu library link; prerelease (`-rc`/`-beta`) & draft updater channel fixes. Electron `45.6.1` (**460 automated tests**: 65 Jest suites / 453 tests + 7 xCloud tests).

## v1.3.0 (2026-12-10) — Library Categories, Playable Filter & Name Search
- **Category Filter (`shared/catalogFilters.ts`, `components/xcloud/catalogFilterBar.tsx`)**: The xCloud library now shows an "All" chip plus the catalog's own categories, sorted by title count, with empty ones hidden. Cycle them with `LT` / `RT` on a gamepad. The strip scrolls without a visible scrollbar, fades at its end edge (mirrored in RTL) and wraps onto its own line in narrow windows.
- **Playable Toggle**: Switch between all games and the ones you can play now (Game Pass entitlement or free to play). An "owned only" view is not offered, because the catalog does not tell a purchase apart from a subscription entitlement.
- **Name Search**: Case-, accent- and punctuation-insensitive search where every word must match (`assassins creed` finds "Assassin's Creed", `spider man` finds "Spider-Man"), with a 150 ms debounce. `Y` focuses the search box (Steam on-screen keyboard when available) and `B` clears it. Filters combine, persist for the session, reset pagination to page 1, and an empty result offers "Clear filters". New strings are in all 16 languages.
- **Library Grid (`components/ui/viewportgrid.tsx`, `shared/gridLayout.ts`)**: Fixed-width column tracks so short rows line up under full ones, rows no longer stretch apart when there are few results, and the grid shares the page title's inset. D-pad up/down moves correctly between a full row and a shorter one (**164 automated tests**: 33 Jest suites / 157 tests + 7 xCloud tests).

## v1.2.1 (2026-12-10) — Windows Updater Launch Fix
- **1-Click Updater Installer Launch (`main/helpers/updaterCore.ts`, `main/helpers/updater.ts`)**: Fixed `spawn ... EACCES` on Windows when launching the downloaded installer: the download now resolves only after the file handle is fully closed (`writeStreamToFile`), and launching retries transient file locks (`EACCES`/`EBUSY`/sharing violations, e.g. antivirus scanning) with backoff (**141 automated tests**: 31 Jest suites / 134 tests + 7 xCloud tests).
- **Note for v1.1.x / v1.2.0 users**: If the in-app update fails with `EACCES`, close XenonStream and run the downloaded installer manually or download it from the release page; updates from v1.2.1 onward use the fixed launcher.

## v1.2.0 (2026-12-10) — Gamepad System Menu, Gyro Aiming & 16-Language i18n
- **Gamepad System Menu Shortcut & Unified Overlay (`shared/gamepadShortcut.ts`, `components/ui/systemmenu.tsx`)**: Added a configurable hold combo (default `LB + RB + Menu` held `400 ms`; presets `LB+RB+Menu`, `View+Menu`, `LB+RB+View`, `LS+RS`, `Disabled`) to toggle the XenonStream System Menu in both the main UI and during active streaming without interfering with games, plus live stream/video/gyro quick controls.
- **Game Pass Initial Focus & Zero-Dead-Zone Navigation (`renderer/lib/use-gamepad-navigation.ts`)**: Overhauled spatial D-Pad/Left-Stick navigation with automatic initial focus on Game Pass/library/console/auth/modal targets, `MutationObserver` focus recovery across async catalog loads and pagination, overflow-clipping & duplicate-link filtering, range slider & `<select>` control, `B` Back/Close, and `LB`/`RB` library pagination.
- **Cross-Platform Gyroscope Aiming (`shared/gyroProtocol.ts`, `shared/gyroProcessor.ts`, `renderer/lib/gyroService.ts`, `main/helpers/hidPermissions.ts`)**: Added Right-Stick and Mouse gyroscope aiming with configurable trigger/bumper/always activation, sensitivity, deadzone, smoothing, axis inversion, and stationary drift calibration via allowlisted WebHID (Steam Deck Neptune, DualSense, DualShock 4, Switch Pro), Gamepad `pose.angularVelocity`, and `DeviceMotion`.
- **16-Language i18n, RTL & Quick Toggle**: Added Hindi (`hi-IN`), Arabic (`ar-SA` with full RTL layout), and Indonesian (`id-ID`) with 100% key parity across all 16 locales and an instant `EN ↔ System` toggle button (**138 automated tests**: 31 Jest suites / 131 tests + 7 xCloud tests).

## v1.1.1 (2026-12-08) — Streaming, Colorimetry & Platform Resilience
- **xCloud Disconnect Diagnostics (`xCloudPlayer`)**: Improved handling and surfacing of xCloud disconnect reasons during session teardown.
- **Video Colorimetry (`lib/videoPipeline`)**: Corrected Rec. 709 luma coefficients in GPU shader/color processing.
- **macOS & Wayland Resilience**: Improved macOS Steam Input / gamepad handling and hardened Wayland window restore behavior (`Electron 45.5.0`, all sanitizer & xCloud tests passing).

## v1.1.0 (2026-12-04) — Security, Resilience, Frame Pacing & HDR

### Security & Sandbox Hardening
- **Renderer Sandbox & Safe External URLs**: Enabled `sandbox: true` on the main `BrowserWindow` (`create-window.ts`) and moved `openExternal` behind a strict `http:`/`https:` IPC allowlist (`xenonstream:open-external` + `externalUrl.ts`).
- **Hardened Optional WebUI (`webui.ts`)**: Added `express-rate-limit` (resolving CodeQL `js/missing-rate-limiting`), changed default bind host to `127.0.0.1` (`webui_allow_lan: false`), enforced WebSocket `Origin` validation to block CSWSH, fixed multi-client WebSocket broadcast, and removed raw IPC stdout logging.
- **Dependencies & CI**: Updated `electron` to `45.5.0`, `electron-builder` to `26.18.0` (`app-builder-lib@26.18.0`, `builder-util-runtime@9.7.0`), moved dev-only packages out of runtime `dependencies`, and ignored `@babel/core` v8 major in `.github/dependabot.yml`.

### Core Stability, Performance & Flatpak
- **`StallWatchdog` Keyframe Recovery (`lib/stallWatchdog.ts`)**: Polls inbound WebRTC video stats every 100 ms and triggers `control.requestKeyframeRequest()` after 250 ms without decoded frames while packets arrive, cutting freeze recovery from ~3 s to ~0.5 s.
- **Isolated `catalog-cache.json`**: Moved the ~30 MB `xcloud_catalog_cache` out of `config.json` into its own `electron-store` file (`TitleManager`) with automatic migration and cleanup, eliminating main-process JSON parse spikes.
- **Auth Timeout & Retry Resilience**: Wrapped `xal-node` `getStreamingTokens()` (20 s timeout × 3 attempts) and `getWebToken()` (20 s timeout) to prevent indefinite loading hangs without forcing device-code re-login on transient timeouts.
- **Flatpak Mesa 25.08 & X11/Wayland Launcher**: Uses the `org.freedesktop.Platform 25.08` runtime Mesa by default (`XENONSTREAM_PATCHED_MESA=1` opt-in), `--socket=x11`, and selects X11/Wayland in `run.sh` before Electron boots.

### 1-Click SHA-256 Updater, Ergonomics & Video Pipeline
- **1-Click Verified Updater (`updater.ts`)**: Downloads platform installers from trusted GitHub Release URLs under explicit user confirmation and verifies `SHA256SUMS.txt` (`crypto.timingSafeEqual`) before launching, preserving user config and cache.
- **Game Ergonomics**: Added **0–100% vibration strength** slider + **Test vibration** button + trigger-rumble fallback in `CompactGamepadDriver`, suppressed standalone `Alt` menu-bar activation during gameplay, and persisted stream volume (`stream_volume`).
- **Opt-In RTP Frame Pacing & HDR (`Off` by default)**: Added **RTP-clock Frame Pacing** (`Off / Auto / Smooth`, `lib/framePacer.ts`), **HDR Output** (`Off / Auto / Pseudo-HDR / Native scRGB` with `CanvasHDR`, `lib/videoHdr.ts`), and a live **A/B Split Compare** slider in the `✨` stream toolbar popover.
- **Quality & Testing**: **122 automated tests** (28 Jest suites / 115 tests + 7 xCloud protocol tests), `lint:strict` 0 warnings, and live Playwright E2E verification.

## v1.0.0 (2026-11-27) — Initial Standalone Cross-Platform Release

First standalone release of **XenonStream** (`oscarlosu-lab/xenonstream`) for **Windows, Linux (AppImage / DEB / Flatpak), Steam Deck, and macOS (Universal DMG)**, built on top of the MIT-licensed [`unknownskl/greenlight`](https://github.com/unknownskl/greenlight) and [`unknownskl/xbox-xcloud-player`](https://github.com/unknownskl/xbox-xcloud-player) foundations (see [NOTICE](NOTICE)).

### Cross-Platform & Streaming Quality
- **720p / 1080p / 1440p** stream resolution selector and unlimited bitrate (`0` = no SDP cap for xCloud & Remote Play).
- **H.264 / HEVC (`H.265`) / AV1** video codec selection (`applyVideoCodecPreferences`) with H.264 High/Main/Baseline fallback and preserved `video/rtx`, `video/red`, and `video/ulpfec`.
- **LAN Remote Play Optimization**: private-IPv4 `host`-first UDP ICE sorting with TCP fallback, `playoutDelayHint = 0`, `jitterBufferTarget = 0`, `track.contentHint = 'motion'`, Windows `PRIORITY_ABOVE_NORMAL` during stream, and `powerSaveBlocker`.
- **Configurable Remote Play Public Port**: global `remote_port` (default `9002`) and per-console `remote_port_consoles` overrides in *Settings → Streaming*.
- **Linux VA-API & Wayland**: `VaapiVideoDecoder`, `VaapiVideoDecodeLinuxGL`, `UseOzonePlatform`, `ozone-platform-hint=auto`, and Flatpak `io.github.oscarlosu_lab.xenonstream` (`--socket=wayland`).
- **macOS Microphone Entitlements**: `resources/entitlements.mac.plist`, `NSMicrophoneUsageDescription`, and IPC handlers (`getMicrophoneAccess`, `askMicrophoneAccess`, `openMicrophoneSettings`).
- **Real-Time GPU Video Upscaler & Enhancer**: **AMD FSR 1.0 (EASU + RCAS)** and **AMD FidelityFX CAS** in WebGL2 (`lib/videoUpscaler.ts` with in-place `texSubImage2D` and 1:1 native EASU bypass), **NVIDIA RTX VSR / Intel VSR Passthrough**, and legacy **Clarity Boost** (CSS/SVG), defaulting to *Off (Native)* with a live mid-stream `✨` A/B popover and sharpness slider.

### HUD, UI, Diagnostics, Input & Auth
- **Obsidian Neon Emerald-Cyan UI**: custom app icons (`icon.ico`, `icon.icns`, `icon.png`), frosted command header with pill navigation, branded QR login hero, gradient controls, and elevated game tiles.
- **Instant-Collapse Stream Bar & Draggable 36px Green FPS HUD**: compact `▲`/`▼` chevron toggle tab (`#component_streamcomponent_gamebar_toggle`) to hide or restore the stream toolbar immediately, MPO-safe toolbar CSS (no `backdrop-filter` on hidden/permanent stream overlays), plus `F9` real-time WebRTC `framesPerSecond` readout (`z-index: 100`, persisted coordinates clamped across window resizes).
- **Stream Toolbar & Diagnostics**: on-demand `StreamDebug`, `stream-path.log` with 5 MB rotation, PNG screenshots (`Pictures\XenonStream`), hide/show video toggle, and `chrome://gpu` + `chrome://webrtc-internals` windows.
- **Security & Multi-Account**: `safeStorage` / DPAPI encrypted token storage (`enc:v1:`), automatic 401 refresh, prefilled `?otc=` browser login, scannable Microsoft QR login, and isolated `--profile=<name>` instances.
- **Input, Audio, CI & Localization**: `CompactGamepadDriver`, 4-player local co-op, Touch Overlay presets, custom button remapping, M&K pointer lock (`Esc` = Xbox Home), live audio output (`setSinkId`) & mic selector, opt-in Discord Rich Presence, tracked `renderer/@types/images.d.ts` for clean CI typechecks, **13 languages**, **Electron 45.3.4**, and **98 automated tests** (91 Jest sanitizers/unit across 21 suites + 7 xCloud protocol tests).
