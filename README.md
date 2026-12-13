# XenonStream (`oscarlosu-lab/xenonstream`)

> **[Leer en español (README_ES.md)](README_ES.md)** · **[Official Website (Xbox Gaming UI)](https://oscarlosu-lab.github.io/xenonstream/)**

[![Release](https://img.shields.io/github/v/release/oscarlosu-lab/xenonstream?style=flat-square&color=107c10&label=Release)](https://github.com/oscarlosu-lab/xenonstream/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/oscarlosu-lab/xenonstream/total?style=flat-square&logo=github&color=4ade80&label=Downloads)](https://github.com/oscarlosu-lab/xenonstream/releases)
[![Xbox Suite Downloads](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/oscarlosu-lab/oscarlosu-lab/main/badges/xbox-suite.json&style=flat-square&logo=github&label=Xbox%20Suite)](https://github.com/oscarlosu-lab/xenonstream/releases)
[![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20Linux%20%7C%20Steam%20Deck%20%7C%20macOS-0078D6?style=flat-square&logo=xbox)](https://github.com/oscarlosu-lab/xenonstream/releases/latest)
[![Electron](https://img.shields.io/badge/Electron-45.6.1-47848F?style=flat-square&logo=electron)](packages/desktop/package.json)
[![License](https://img.shields.io/github/license/oscarlosu-lab/xenonstream?style=flat-square)](LICENSE)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20Project-FF5E5B?style=flat-square&logo=ko-fi&logoColor=white)](https://ko-fi.com/oscarlosu)

**XenonStream** is an open-source, cross-platform **Xbox Cloud Gaming (xCloud)** and **Xbox Remote Play** desktop client for **Windows 10/11**, **Linux (X11 / Wayland / Flatpak / AppImage / DEB)**, **Steam Deck**, **macOS (Universal DMG)**, and Windows PC gaming handhelds (**ASUS ROG Ally**, **Lenovo Legion Go**, **MSI Claw**), built with TypeScript, Electron 45, and [`xbox-xcloud-player`](https://github.com/unknownskl/xbox-xcloud-player).

_DISCLAIMER: XenonStream is not affiliated with Microsoft, Xbox, or Moonlight. All rights and trademarks belong to their respective owners._

> **🧪 Steam Deck testers wanted: [v1.4.0-rc.1](https://github.com/oscarlosu-lab/xenonstream/releases/tag/1.4.0-rc.1)** is a release candidate with a console-style Home, a new library, an on-screen keyboard and faster cloud launches. It has **not been tested on a real Steam Deck**. If you have one, please try it and [tell us how it went](https://github.com/oscarlosu-lab/xenonstream/issues). The stable version is still **v1.3.0**.

---

## Key Features (`v1.4.0-rc.1`)

> These are the features of the release candidate. The stable version is still v1.3.0, which does not have the console-style Home, the new library, the on-screen keyboard, streaming profiles or the other items listed in the [changelog](CHANGELOG.md).

| Area | Capabilities |
|---|---|
| **Console Experience** | Console-style **Home** of rows (Jump back in, Pinned, My consoles, Recently added, Optimized for Xbox Series X\|S), **pin games to Home** from a `☰` options menu, library with **`LB`/`RB` category tabs, `LT`/`RT` screen jumps and continuous scroll**, tile badges (Game Pass, X\|S, One, Free, Owned, KB+M), console-style game page with screenshots and **View in Store**, on-screen **button hints bar**, gamepad **on-screen keyboard** (Steam keyboard kept on Steam Deck), opt-in **TV mode** (fullscreen at start) and **Classic layout** fallback. |
| **LAN Quality & Codecs** | Private-IPv4 `host`-first UDP ICE sorting + TCP fallback, low-latency WebRTC receivers (`playoutDelayHint=0`, `contentHint='motion'`), **`StallWatchdog`** (~250 ms decode-stall keyframe recovery), **720p / 1080p / 1440p** selector, unlimited bitrate (`0` = no SDP cap), **H.264 / HEVC (`H.265`) / AV1** codec selector with H.264 High fallback + `video/rtx`/`red`/`ulpfec` preserved, real-time **GPU Video Pipeline** (**AMD FSR 1.0 EASU+RCAS** & **AMD FidelityFX CAS** in WebGL2, **NVIDIA RTX VSR / Intel VSR Passthrough**, **Clarity Boost**, **RTP-clock Frame Pacing** `Off/Auto/Smooth`, **Native scRGB / Pseudo-HDR** + **Live A/B Split Compare** — all *Off* by default), configurable **Remote Play public port** (`remote_port` & per-console overrides), and Windows `ABOVE_NORMAL` stream priority. |
| **Linux, Steam Deck & macOS** | Linux **VA-API** hardware video decoding (AMD / Intel by default, NVIDIA with two options) + **Wayland** (`UseOzonePlatform`, runtime Mesa `25.08` default with `XENONSTREAM_PATCHED_MESA=1` opt-in, launcher X11/Wayland selection) in AppImage, DEB, and Flatpak (`io.github.oscarlosu_lab.xenonstream`); **macOS Universal DMG** with microphone entitlements (`entitlements.mac.plist`) and system permission prompts. |
| **Auth & Security** | Renderer **`sandbox: true`** + strict `http:`/`https:` IPC `openExternal` allowlist, **DPAPI / Keychain (`safeStorage`)** token encryption (`enc:v1:`), automatic **401 token refresh** + 20 s `xal-node` auth timeouts/retries, **Multi-Account** switcher, **Microsoft QR login**, isolated **Multi-Instance** profiles (`--profile=<name>`), **1-Click SHA-256 Verified Updater**, and hardened Express 5 Web UI (`127.0.0.1` default bind, rate-limiting, WS origin check). |
| **Input & Co-op** | `CompactGamepadDriver` (standard pads prioritized first, hotplug, **0–100% vibration strength slider + Test button**, trigger-rumble fallback, clean loop stop), **configurable Gamepad System Menu shortcut** (default `LB + RB + Menu` hold `400 ms`) + unified in-UI/in-stream overlay, **auto-focused zero-dead-zone Game Pass gamepad navigation**, **cross-platform Gyroscope aiming** (Steam Deck / DualSense / Switch Pro via WebHID, Gamepad Pose & DeviceMotion → Right Stick or Mouse), opt-in **Local Co-op** (up to 4 pads), opt-in **Touch Overlay** (*Standard / Racing / Minimal*), **Custom Button Remapping**, M&K mutual exclusivity + sensitivity slider + `Esc` = Xbox Home / `Shift+Esc` = `Esc`, and standalone `Alt` suppression. |
| **Streaming UX & Diagnostics** | **Obsidian Neon Emerald-Cyan UI**, **instant-collapse top bar chevron (`▲`/`▼`)**, live **`✨` Pipeline popover** (Upscaler + HDR + Frame Pacing + A/B Split), **draggable 36px green real-time FPS HUD** (`F9` toggle, `<fps>FPS`, `z-index: 100`, viewport-clamped), persisted stream volume, instant **PNG Screenshots** (`p` / camera button), **In-Game Text Entry & Dialogs** (`ShowVirtualKeyboard` / `ShowMessageDialog`), hide/show video toggle, on-demand `StreamDebug`, `stream-path.log` with 5 MB rotation, and **`chrome://gpu`** + **`chrome://webrtc-internals`**, **streaming profiles** (general or per cloud game), **cloud play time counter** with optional monthly limit, **region speed test & connection summary**, and a clear **notice with Try again** when a session drops. |
| **Audio, Library & i18n** | Live **Audio Output (`setSinkId`) & Microphone** selector, Console **Power On/Off/Refresh** buttons, resilient xCloud library with isolated **`catalog-cache.json`** (~30 MB off `config.json`), **Game Pass** filter, **category tabs, Playable toggle & accent- and punctuation-tolerant name search**, opt-in **Discord Rich Presence**, **16 languages** (incl. Arabic RTL & `EN ↔ System` quick toggle), **Electron `45.6.1`**, and **381 automated tests**. |

See [CHANGELOG.md](CHANGELOG.md), [NOTICE](NOTICE), and [the project website](https://oscarlosu-lab.github.io/xenonstream/) for full details.

---

## Testing status of v1.4.0-rc.1

We say plainly what was checked and what was not, so you know what to expect and where your help counts most.

| Checked | Result |
|---|---|
| Automated tests | 447 pass (440 unit tests + 7 cloud gaming tests) |
| Builds | Windows, Linux (AppImage, `.deb`, Flatpak) and macOS packages built by CI, checksums in `SHA256SUMS.txt` |
| Windows 11 | The portable build opens |
| Linux PC | The AppImage and the `.deb` start at 1280x800, the Steam Deck screen size, on a virtual display |
| Flatpak | Installed and opened on a Linux PC at 1280x800: the window fills the screen and shows the sign-in page. Software centres list it as version 1.1.1 by mistake; the app inside is 1.4.0-rc.1 and the next build fixes the listing |

**Not tested yet:** a real Steam Deck (Game Mode, Steam Input, the Steam keyboard, sleep and wake), macOS, upgrading an installed v1.3.0 with the Windows installer, HDR screens, and physical controllers with gyro or vibration. The packaged builds were only checked to start: playing a game with them still has to be confirmed.

**How to help:** try it and [open an issue](https://github.com/oscarlosu-lab/xenonstream/issues/new?template=1-bug.yml&title=%5B1.4.0-rc.1%5D%20) with your device, system, package type and what happened. Good results are just as useful. The [release page](https://github.com/oscarlosu-lab/xenonstream/releases/tag/1.4.0-rc.1) has a checklist of what to try.

---

## Install

Download the latest release from [GitHub Releases](https://github.com/oscarlosu-lab/xenonstream/releases/latest):

- **Windows**: `XenonStream-Setup-1.3.0.exe` (NSIS installer) or `XenonStream-1.3.0-win.zip` (portable).
- **Linux / Steam Deck**: `.AppImage`, `.deb`, or `.flatpak` (`io.github.oscarlosu_lab.xenonstream`).
- **macOS**: Universal `.dmg` (Apple Silicon + Intel).
- **NVIDIA on Linux** (optional, v1.4.0-rc.1): video is decoded by the processor unless you install `nvidia-vaapi-driver` and start XenonStream with `--use-angle=gl-egl --enable-features=VaapiOnNvidiaGPUs`. *System menu → connection summary* says whether the graphics card can decode. If the picture fails, start it without them.
- **Release candidate (pre-release, for testing)**: [v1.4.0-rc.1](https://github.com/oscarlosu-lab/xenonstream/releases/tag/1.4.0-rc.1): `XenonStream-Setup-1.4.0-rc.1.exe`, `XenonStream-1.4.0-rc.1-win.zip`, `XenonStream-1.4.0-rc.1.AppImage`, `xenonstream-desktop_1.4.0-rc.1_amd64.deb`, `xenonstream.flatpak` and `XenonStream-1.4.0-rc.1-universal.dmg`. Installed v1.3.0 copies are not offered it automatically.
- **Compile from source**: see [Local Development](#local-development).

---

## Keyboard & Stream Shortcuts

| Key / Shortcut | Action |
|---|---|
| `LB + RB + Menu` (hold `400 ms`, configurable) | Open / close XenonStream System Menu (UI & stream) |
| `B` / `LB` / `RB` (UI) | Back / close modal, and Previous / Next library category |
| `F9` | Toggle draggable real-time FPS HUD |
| `~` | Toggle on-demand Debug stats panel |
| `p` | Capture PNG screenshot to `Pictures\XenonStream` |
| `Esc` (M&K pointer lock) | Press Xbox Home (Nexus) button |
| `Shift + Esc` (M&K pointer lock) | Send `Esc` key to the game |
| `N`, `V`, `M`, `A/B/X/Y`, `[` `]`, `-` `=` | Default Keyboard-to-Gamepad bindings (configurable in *Settings → Input*) |
| `Ctrl + Shift + K` (Keyboard to Gamepad) | Hold: show the key bindings. Tap: pin them, free the mouse and pick a preset |
| `Ctrl + .` (Keyboard to Gamepad) | Switch to the next keyboard preset |

### Mouse on a stick (Keyboard to Gamepad)

With *Settings → Input → Mouse moves the right stick* on, a click on the stream captures the mouse and its movement drives the right stick (or the left stick in steering presets). Genre presets pick the bindings; built-in presets are read-only, so make a copy to edit one.

- **`Esc` releases the mouse.** In this mode `Esc` belongs to the pointer capture, not the game, and does not press the Xbox button. Click the stream again to capture the mouse.
- **Full screen:** leaving full screen with `Esc` releases the mouse first, and a second `Esc` leaves full screen.
- **Stream menu and pinned overlay:** opening either releases the mouse and every held key, so nothing stays pressed in the game.
- **Cloud games with their own mouse and keyboard support:** XenonStream offers to use the game's own support instead (once per game). The choice takes effect the next time the game starts, because the input mode is fixed when the stream starts. The global *Mouse & Keyboard* option always uses the game's own support.


---

## Optional Launch Arguments

| Argument | Description |
|---|---|
| `--fullscreen` | Starts XenonStream in fullscreen mode |
| `--connect=<value>` | Auto-starts stream after auth (`F000000000000000` for console, `xcloud_<title>` for xCloud) |
| `--profile=<name>` | Launches an isolated concurrent instance (`userData` + encrypted `tokenstore` under `profiles/<name>`) |
| `--console=<id>` | Sets the target console ID for the instance window title and IPC |

---

## Local Development

### Requirements
- Node.js 24 (`node -v`)
- Yarn 1.22 (`yarn -v`)

### Steps
```bash
git clone https://github.com/oscarlosu-lab/xenonstream.git
cd xenonstream
yarn
yarn desktop dev
```

Run checks & production build:
```bash
yarn desktop lint:strict
yarn desktop typecheck
yarn desktop test:xcloud
yarn desktop test:sanitizers
yarn desktop build
```

---

## License & Attribution

Licensed under the [MIT License](LICENSE). Built with gratitude upon [`unknownskl/greenlight`](https://github.com/unknownskl/greenlight) and [`unknownskl/xbox-xcloud-player`](https://github.com/unknownskl/xbox-xcloud-player) — see [NOTICE](NOTICE).
