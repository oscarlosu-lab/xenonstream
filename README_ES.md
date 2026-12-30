# XenonStream (`oscarlosu-lab/xenonstream`)

> **[Read in English (README.md)](README.md)** · **[Web Oficial (Diseño Xbox Gaming)](https://oscarlosu-lab.github.io/xenonstream/)**

[![Release](https://img.shields.io/github/v/release/oscarlosu-lab/xenonstream?style=flat-square&color=107c10&label=Release)](https://github.com/oscarlosu-lab/xenonstream/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/oscarlosu-lab/xenonstream/total?style=flat-square&logo=github&color=4ade80&label=Descargas)](https://github.com/oscarlosu-lab/xenonstream/releases)
[![Xbox Suite Downloads](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/oscarlosu-lab/oscarlosu-lab/main/badges/xbox-suite.json&style=flat-square&logo=github&label=Suite%20Xbox)](https://github.com/oscarlosu-lab/xenonstream/releases)
[![Platforms](https://img.shields.io/badge/Plataformas-Windows%20%7C%20Linux%20%7C%20Steam%20Deck-0078D6?style=flat-square&logo=xbox)](https://github.com/oscarlosu-lab/xenonstream/releases/latest)
[![Electron](https://img.shields.io/badge/Electron-45.8.2-47848F?style=flat-square&logo=electron)](packages/desktop/package.json)
[![License](https://img.shields.io/github/license/oscarlosu-lab/xenonstream?style=flat-square)](LICENSE)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20Project-FF5E5B?style=flat-square&logo=ko-fi&logoColor=white)](https://ko-fi.com/oscarlosu)

**XenonStream** es un cliente open-source multiplataforma para **Xbox Cloud Gaming (xCloud)** y **Xbox Remote Play** en **Windows 10/11**, **Linux (X11 / Wayland / Flatpak / AppImage / DEB)**, **Steam Deck** y consolas portátiles PC (**ASUS ROG Ally**, **Lenovo Legion Go**, **MSI Claw**), construido con TypeScript, Electron 45 y [`xbox-xcloud-player`](https://github.com/unknownskl/xbox-xcloud-player).

_AVISO: XenonStream no está afiliado con Microsoft, Xbox ni Moonlight. Todas las marcas pertenecen a sus respectivos propietarios._

---

## Características principales (`v1.4.5`)

| Área | Capacidades |
|---|---|
| **Experiencia de consola** | **Inicio** por filas como en la consola (Seguir jugando, Anclados, Mis consolas, Añadidos recientemente, Optimizados para Xbox Series X\|S), **anclar juegos al Inicio** desde un menú de opciones `☰`, biblioteca al estilo Xbox Series con **barra de ordenación y Novedades, barra alfabética A–Z y cabeceras por letra, panel de filtros (Consola, Entrada, Jugadores y Funcionalidades), barra superior fija de contexto activo y categorías, rueda radial A–Z manteniendo `RT`, pestañas `LB`/`RB`, saltos con `LT`/`RT`, subida de scroll fluida y scroll continuo**, insignias en las carátulas (Game Pass, X\|S, One, Gratis, Comprado, Teclado y ratón), ficha de juego estilo consola con capturas y **Ver en la Tienda**, **barra de botones** en pantalla, **teclado en pantalla** para mando (solo se abre al confirmar con `A`/`Y`; en Steam Deck se mantiene el de Steam), **modo TV** opcional (pantalla completa al iniciar) y **diseño clásico** como alternativa. |
| **Calidad LAN y Códecs** | Ruta ICE UDP `host`-first en IPv4 privada + respaldo TCP, receptores WebRTC de baja latencia (`playoutDelayHint=0`, `contentHint='motion'`), **`StallWatchdog`** (recuperación de congelaciones en ~250 ms), selector **720p / 1080p / 1440p**, bitrate sin tope (`0` = sin límite SDP), selector **H.264 / HEVC (`H.265`) / AV1** con respaldo H.264 High y `video/rtx`/`red`/`ulpfec` intactos, **Pipeline GPU en tiempo real** (**AMD FSR 1.0 EASU+RCAS** y **AMD FidelityFX CAS** en WebGL2, **NVIDIA RTX VSR / Intel VSR Passthrough**, **Clarity Boost**, **Frame Pacing RTP** `Off/Auto/Smooth`, **HDR Nativo scRGB / Pseudo-HDR** y **Comparador A/B en vivo** — todo *Desactivado* por defecto), **puerto público configurable en Remote Play** (`remote_port` y por consola) y prioridad `ABOVE_NORMAL` en Windows. |
| **Linux, Steam Deck y macOS** | Decodificación por hardware **VA-API** en Linux (AMD / Intel por defecto, NVIDIA con dos opciones) + **Wayland** (Mesa del runtime `25.08` por defecto con opt-in `XENONSTREAM_PATCHED_MESA=1`, selección X11/Wayland desde el lanzador) en AppImage, DEB y Flatpak (`io.github.oscarlosu_lab.xenonstream`); **DMG Universal en macOS** con permisos de micrófono (`entitlements.mac.plist`). |
| **Auth y Seguridad** | Renderizado con **`sandbox: true`** + allowlist estricta `http:`/`https:` para `openExternal`, cifrado **DPAPI / Keychain (`safeStorage`, `enc:v1:`)**, auto-refresh **401** + timeouts/reintentos 20 s en `xal-node`, **Multi-Cuenta**, **código QR Microsoft**, **Multi-Instancia** (`--profile=<nombre>`), **Updater en 1 clic verificado por `SHA256SUMS.txt`** y Web UI Express 5 endurecida (`127.0.0.1` por defecto, rate-limit y validación de origen WS). |
| **Entrada y Co-op** | `CompactGamepadDriver` (mandos estándar primero, hotplug, **deslizador de vibración 0–100% + botón Probar**, respaldo trigger-rumble, parada limpia del bucle 60 Hz), **atajo configurable de mando para el Menú del Sistema** (`LB + RB + Menu` 400 ms por defecto) + overlay unificado en UI/stream, **navegación Game Pass con foco automático y cero zonas muertas**, **apuntado por giroscopio multiplataforma** (Steam Deck / DualSense / Switch Pro / portátiles Windows vía WebHID, **sondeo nativo WinRT en Windows (~100 Hz)**, Gamepad Pose, Generic Sensor y DeviceMotion con protección contra búfer congelado, **Auto combinado inteligente / Player Space**, intercambio X/Y, **anti-zona muerta del stick derecho**, **autocalibración por varianza y sesgo de 3 ejes persistido**, y **probador/calibrador en vivo** → stick derecho o ratón), **Cooperativo Local** opt-in (hasta 4 mandos), **Touch Overlay** opt-in (*Estándar / Carreras / Mínimo*), **Remapeo personalizado**, exclusividad Ratón/Teclado + sensibilidad + `Esc` = Home / `Shift+Esc` = `Esc` y supresión de tecla `Alt`. |
| **UX de Stream y Diagnóstico** | **Interfaz Obsidian Neon Emerald-Cyan**, **flechita (`▲`/`▼`) para ocultar/mostrar la barra superior al instante**, menú en vivo **`✨` del Pipeline** (Reescalado + HDR + Frame Pacing + Comparador A/B), **HUD FPS real arrastrable en verde 36px** (`F9`, `<fps>FPS`, `z-index: 100`, ajustado al viewport), volumen persistente, **Capturas PNG** (`p` o botón cámara), **Chat / teclado virtual in-game** (`ShowVirtualKeyboard` / `ShowMessageDialog`), botón ocultar/mostrar vídeo, `StreamDebug` bajo demanda, `stream-path.log` con rotación 5 MB y **`chrome://gpu`** + **`chrome://webrtc-internals`**, **perfiles de streaming** (generales o por juego de la nube), **contador de horas de nube** con límite mensual opcional, **prueba de velocidad por región y resumen de conexión**, y un **aviso claro con Reintentar** cuando se corta la sesión. |
| **Audio, Biblioteca e Idiomas** | Selector en vivo de **salida de audio (`setSinkId`) y micrófono**, botones **Encender / Apagar / Actualizar** consolas, biblioteca xCloud resiliente con caché aislada en **`catalog-cache.json`** (~30 MB fuera de `config.json`), **búsqueda case-insensitive de `productId`/`StoreId`** (corrige `DayZ`, `Fallout 76`, `No Man's Sky`), filtro **Game Pass**, **pestañas fijas de categorías, conmutador Jugables y búsqueda por nombre tolerante a tildes y signos**, **Añadir a Steam con carátulas**, **fallback automático `1440p → 1080p` ante pantalla negra**, **giroscopio WinRT por eventos en Windows**, compatibilidad experimental opt-in con **`lsfg-vk` / Lossless Scaling**, **Discord Rich Presence** opt-in, **16 idiomas** (incl. RTL árabe y botón rápido `EN ↔ Sistema`), **Electron `45.8.2`** y **505 tests automatizados**. |

Consulta [CHANGELOG.md](CHANGELOG.md), [NOTICE](NOTICE) y [la web del proyecto](https://oscarlosu-lab.github.io/xenonstream/) para el detalle completo.

---

## Instalación

Descarga la última versión desde [GitHub Releases](https://github.com/oscarlosu-lab/xenonstream/releases/latest):

- **Windows**: `XenonStream-Setup-1.4.5.exe` (instalador NSIS) o `XenonStream-1.4.5-win.zip` (portable).
- **Linux / Steam Deck**: `.AppImage`, `.deb` o `.flatpak` (`io.github.oscarlosu_lab.xenonstream`).
- **macOS**: Compilaciones pausadas desde `v1.4.4` (último DMG Universal para macOS: [`v1.4.3`](https://github.com/oscarlosu-lab/xenonstream/releases/tag/v1.4.3)).
- **NVIDIA en Linux** (opcional): el vídeo lo decodifica el procesador salvo que instales `nvidia-vaapi-driver` e inicies XenonStream con `--use-angle=gl-egl --enable-features=VaapiOnNvidiaGPUs`. *Menú del sistema → resumen de conexión* dice si la gráfica puede decodificar. Si la imagen falla, inícialo sin ellas.
- **Compilar desde el código fuente**: consulta [Desarrollo local](#desarrollo-local).

---

## Atajos durante el stream

| Tecla / Atajo | Acción |
|---|---|
| `LB + RB + Menu` (mantener `400 ms`, configurable) | Abrir / cerrar Menú del Sistema XenonStream (UI y stream) |
| `B` / `LB` / `RB` (UI) | Volver / cerrar modal y categoría anterior / siguiente en biblioteca |
| `F9` | Mostrar / ocultar contador de FPS en tiempo real |
| `~` | Mostrar / ocultar panel de estadísticas de depuración |
| `p` | Guardar captura PNG en `Imágenes\XenonStream` |
| `Esc` (en pointer lock M&K) | Pulsar botón Xbox Home (Nexus) |
| `Shift + Esc` (en pointer lock M&K) | Enviar tecla `Esc` al juego |
| `N`, `V`, `M`, `A/B/X/Y`, `[` `]`, `-` `=` | Controles por defecto de Teclado a Mando (configurables en *Ajustes → Entrada*) |
| `Ctrl + Mayús + K` (Teclado a Mando) | Mantener: ver las asignaciones. Pulsar: fijarlas, liberar el ratón y elegir preajuste |
| `Ctrl + .` (Teclado a Mando) | Pasar al siguiente preajuste de teclado |

### Ratón como stick (Teclado a Mando)

Con *Ajustes → Entrada → El ratón mueve el stick derecho* activado, un clic en el stream captura el ratón y su movimiento mueve el stick derecho (o el izquierdo en los preajustes de volante). Los preajustes por género eligen las asignaciones; los integrados son de solo lectura, así que haz una copia para editarlos.

- **`Esc` libera el ratón.** En este modo `Esc` pertenece a la captura del puntero, no al juego, y no pulsa el botón Xbox. Haz clic en el stream para volver a capturarlo.
- **Pantalla completa:** salir de pantalla completa con `Esc` libera primero el ratón, y un segundo `Esc` sale de pantalla completa.
- **Menú del stream y panel fijado:** al abrirlos se liberan el ratón y todas las teclas, para que nada quede pulsado en el juego.
- **Juegos en la nube con ratón y teclado propios:** XenonStream ofrece usar el soporte del propio juego (una vez por juego). La elección se aplica la próxima vez que arranque el juego, porque el modo de entrada se fija al iniciar el stream. La opción global *Ratón y teclado* siempre usa el soporte del juego.


---

## Argumentos opcionales de arranque

| Argumento | Descripción |
|---|---|
| `--fullscreen` | Inicia XenonStream en pantalla completa |
| `--connect=<valor>` | Inicia el stream tras autenticar (`F000000000000000` para consola, `xcloud_<título>` para xCloud) |
| `--profile=<nombre>` | Lanza una instancia simultánea aislada (`userData` + `tokenstore` cifrado en `profiles/<nombre>`) |
| `--console=<id>` | Asigna el ID de consola objetivo al título de la ventana y al IPC |

---

## Desarrollo local

### Requisitos
- Node.js 24 (`node -v`)
- Yarn 1.22 (`yarn -v`)

### Pasos
```bash
git clone https://github.com/oscarlosu-lab/xenonstream.git
cd xenonstream
yarn
yarn desktop dev
```

Verificación y build de producción:
```bash
yarn desktop lint:strict
yarn desktop typecheck
yarn desktop test:xcloud
yarn desktop test:sanitizers
yarn desktop build
```

---

## Licencia y atribución

Licenciado bajo la [Licencia MIT](LICENSE). Basado con agradecimiento en [`unknownskl/greenlight`](https://github.com/unknownskl/greenlight) y [`unknownskl/xbox-xcloud-player`](https://github.com/unknownskl/xbox-xcloud-player) — ver [NOTICE](NOTICE).
