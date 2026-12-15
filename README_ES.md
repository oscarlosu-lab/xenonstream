# XenonStream (`oscarlosu-lab/xenonstream`)

> **[Read in English (README.md)](README.md)** · **[Web Oficial (Diseño Xbox Gaming)](https://oscarlosu-lab.github.io/xenonstream/)**

[![Release](https://img.shields.io/github/v/release/oscarlosu-lab/xenonstream?style=flat-square&color=107c10&label=Release)](https://github.com/oscarlosu-lab/xenonstream/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/oscarlosu-lab/xenonstream/total?style=flat-square&logo=github&color=4ade80&label=Descargas)](https://github.com/oscarlosu-lab/xenonstream/releases)
[![Xbox Suite Downloads](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/oscarlosu-lab/oscarlosu-lab/main/badges/xbox-suite.json&style=flat-square&logo=github&label=Suite%20Xbox)](https://github.com/oscarlosu-lab/xenonstream/releases)
[![Platforms](https://img.shields.io/badge/Plataformas-Windows%20%7C%20Linux%20%7C%20Steam%20Deck%20%7C%20macOS-0078D6?style=flat-square&logo=xbox)](https://github.com/oscarlosu-lab/xenonstream/releases/latest)
[![Electron](https://img.shields.io/badge/Electron-45.6.1-47848F?style=flat-square&logo=electron)](packages/desktop/package.json)
[![License](https://img.shields.io/github/license/oscarlosu-lab/xenonstream?style=flat-square)](LICENSE)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20Project-FF5E5B?style=flat-square&logo=ko-fi&logoColor=white)](https://ko-fi.com/oscarlosu)

**XenonStream** es un cliente open-source multiplataforma para **Xbox Cloud Gaming (xCloud)** y **Xbox Remote Play** en **Windows 10/11**, **Linux (X11 / Wayland / Flatpak / AppImage / DEB)**, **Steam Deck**, **macOS (DMG Universal)** y consolas portátiles PC (**ASUS ROG Ally**, **Lenovo Legion Go**, **MSI Claw**), construido con TypeScript, Electron 45 y [`xbox-xcloud-player`](https://github.com/unknownskl/xbox-xcloud-player).

_AVISO: XenonStream no está afiliado con Microsoft, Xbox ni Moonlight. Todas las marcas pertenecen a sus respectivos propietarios._

> **🧪 Buscamos probadores con Steam Deck: [v1.4.0-rc.1](https://github.com/oscarlosu-lab/xenonstream/releases/tag/1.4.0-rc.1)** es una versión candidata con un Inicio al estilo de la consola, biblioteca nueva, teclado en pantalla y arranque más rápido en la nube. **No se ha probado en una Steam Deck real**. Si tienes una, pruébala y [cuéntanos cómo ha ido](https://github.com/oscarlosu-lab/xenonstream/issues). La versión estable sigue siendo la **v1.3.0**.

---

## Características principales (`v1.4.0-rc.1`)

> Estas son las funciones de la versión candidata. La versión estable sigue siendo la v1.3.0, que no tiene el Inicio al estilo de la consola, la biblioteca nueva, el teclado en pantalla, los perfiles de streaming ni lo demás que aparece en el [registro de cambios](CHANGELOG.md).

| Área | Capacidades |
|---|---|
| **Experiencia de consola** | **Inicio** por filas como en la consola (Seguir jugando, Anclados, Mis consolas, Añadidos recientemente, Optimizados para Xbox Series X\|S), **anclar juegos al Inicio** desde un menú de opciones `☰`, biblioteca con **pestañas de categoría en `LB`/`RB`, saltos de pantalla con `LT`/`RT` y scroll continuo**, insignias en las carátulas (Game Pass, X\|S, One, Gratis, Comprado, Teclado y ratón), ficha de juego estilo consola con capturas y **Ver en la Tienda**, **barra de botones** en pantalla, **teclado en pantalla** para mando (en Steam Deck se mantiene el de Steam), **modo TV** opcional (pantalla completa al iniciar) y **diseño clásico** como alternativa. |
| **Calidad LAN y Códecs** | Ruta ICE UDP `host`-first en IPv4 privada + respaldo TCP, receptores WebRTC de baja latencia (`playoutDelayHint=0`, `contentHint='motion'`), **`StallWatchdog`** (recuperación de congelaciones en ~250 ms), selector **720p / 1080p / 1440p**, bitrate sin tope (`0` = sin límite SDP), selector **H.264 / HEVC (`H.265`) / AV1** con respaldo H.264 High y `video/rtx`/`red`/`ulpfec` intactos, **Pipeline GPU en tiempo real** (**AMD FSR 1.0 EASU+RCAS** y **AMD FidelityFX CAS** en WebGL2, **NVIDIA RTX VSR / Intel VSR Passthrough**, **Clarity Boost**, **Frame Pacing RTP** `Off/Auto/Smooth`, **HDR Nativo scRGB / Pseudo-HDR** y **Comparador A/B en vivo** — todo *Desactivado* por defecto), **puerto público configurable en Remote Play** (`remote_port` y por consola) y prioridad `ABOVE_NORMAL` en Windows. |
| **Linux, Steam Deck y macOS** | Decodificación por hardware **VA-API** en Linux (AMD / Intel por defecto, NVIDIA con dos opciones) + **Wayland** (Mesa del runtime `25.08` por defecto con opt-in `XENONSTREAM_PATCHED_MESA=1`, selección X11/Wayland desde el lanzador) en AppImage, DEB y Flatpak (`io.github.oscarlosu_lab.xenonstream`); **DMG Universal en macOS** con permisos de micrófono (`entitlements.mac.plist`). |
| **Auth y Seguridad** | Renderizado con **`sandbox: true`** + allowlist estricta `http:`/`https:` para `openExternal`, cifrado **DPAPI / Keychain (`safeStorage`, `enc:v1:`)**, auto-refresh **401** + timeouts/reintentos 20 s en `xal-node`, **Multi-Cuenta**, **código QR Microsoft**, **Multi-Instancia** (`--profile=<nombre>`), **Updater en 1 clic verificado por `SHA256SUMS.txt`** y Web UI Express 5 endurecida (`127.0.0.1` por defecto, rate-limit y validación de origen WS). |
| **Entrada y Co-op** | `CompactGamepadDriver` (mandos estándar primero, hotplug, **deslizador de vibración 0–100% + botón Probar**, respaldo trigger-rumble, parada limpia del bucle 60 Hz), **atajo configurable de mando para el Menú del Sistema** (`LB + RB + Menu` 400 ms por defecto) + overlay unificado en UI/stream, **navegación Game Pass con foco automático y cero zonas muertas**, **apuntado por giroscopio multiplataforma** (Steam Deck / DualSense / Switch Pro vía WebHID, Gamepad Pose y DeviceMotion → stick derecho o ratón), **Cooperativo Local** opt-in (hasta 4 mandos), **Touch Overlay** opt-in (*Estándar / Carreras / Mínimo*), **Remapeo personalizado**, exclusividad Ratón/Teclado + sensibilidad + `Esc` = Home / `Shift+Esc` = `Esc` y supresión de tecla `Alt`. |
| **UX de Stream y Diagnóstico** | **Interfaz Obsidian Neon Emerald-Cyan**, **flechita (`▲`/`▼`) para ocultar/mostrar la barra superior al instante**, menú en vivo **`✨` del Pipeline** (Reescalado + HDR + Frame Pacing + Comparador A/B), **HUD FPS real arrastrable en verde 36px** (`F9`, `<fps>FPS`, `z-index: 100`, ajustado al viewport), volumen persistente, **Capturas PNG** (`p` o botón cámara), **Chat / teclado virtual in-game** (`ShowVirtualKeyboard` / `ShowMessageDialog`), botón ocultar/mostrar vídeo, `StreamDebug` bajo demanda, `stream-path.log` con rotación 5 MB y **`chrome://gpu`** + **`chrome://webrtc-internals`**, **perfiles de streaming** (generales o por juego de la nube), **contador de horas de nube** con límite mensual opcional, **prueba de velocidad por región y resumen de conexión**, y un **aviso claro con Reintentar** cuando se corta la sesión. |
| **Audio, Biblioteca e Idiomas** | Selector en vivo de **salida de audio (`setSinkId`) y micrófono**, botones **Encender / Apagar / Actualizar** consolas, biblioteca xCloud resiliente con caché aislada en **`catalog-cache.json`** (~30 MB fuera de `config.json`), filtro **Game Pass**, **pestañas de categorías, conmutador Jugables y búsqueda por nombre tolerante a tildes y signos**, **Discord Rich Presence** opt-in, **16 idiomas** (incl. RTL árabe y botón rápido `EN ↔ Sistema`), **Electron `45.6.1`** y **454 tests automatizados**. |

Consulta [CHANGELOG.md](CHANGELOG.md), [NOTICE](NOTICE) y [la web del proyecto](https://oscarlosu-lab.github.io/xenonstream/) para el detalle completo.

---

## Estado de las pruebas de la v1.4.0-rc.1

Contamos con claridad qué se ha comprobado y qué no, para que sepas qué esperar y dónde ayuda más tu prueba.

| Comprobado | Resultado |
|---|---|
| Tests automáticos | 447 superados (440 unitarios + 7 de juego en la nube) |
| Compilaciones | Paquetes de Windows, Linux (AppImage, `.deb`, Flatpak) y macOS generados por CI, con sumas en `SHA256SUMS.txt` |
| Windows 11 | La versión portable se abre |
| PC con Linux | El AppImage y el `.deb` arrancan a 1280x800, la resolución de la Steam Deck, en una pantalla virtual |
| Flatpak | Instalado y abierto en un PC con Linux a 1280x800: la ventana ocupa la pantalla y muestra el inicio de sesión. Las tiendas de software lo muestran por error como versión 1.1.1; la app es la 1.4.0-rc.1 y la próxima compilación corrige la ficha |

**Sin probar todavía:** una Steam Deck real (modo Juego, Steam Input, el teclado de Steam, suspender y reanudar), macOS, actualizar una v1.3.0 instalada con el instalador de Windows, pantallas HDR y mandos físicos con giroscopio o vibración. Los paquetes solo se han comprobado al arrancar: falta confirmar una partida con ellos.

**Cómo ayudar:** pruébala y [abre una incidencia](https://github.com/oscarlosu-lab/xenonstream/issues/new?template=1-bug.yml&title=%5B1.4.0-rc.1%5D%20) con tu dispositivo, sistema, tipo de paquete y lo que pasó. Los buenos resultados también sirven. La [página de la versión](https://github.com/oscarlosu-lab/xenonstream/releases/tag/1.4.0-rc.1) tiene una lista de qué probar.

---

## Instalación

Descarga la última versión desde [GitHub Releases](https://github.com/oscarlosu-lab/xenonstream/releases/latest):

- **Windows**: `XenonStream-Setup-1.3.0.exe` (instalador NSIS) o `XenonStream-1.3.0-win.zip` (portable).
- **Linux / Steam Deck**: `.AppImage`, `.deb` o `.flatpak` (`io.github.oscarlosu_lab.xenonstream`).
- **macOS**: `.dmg` Universal (Apple Silicon + Intel).
- **NVIDIA en Linux** (opcional, v1.4.0-rc.1): el vídeo lo decodifica el procesador salvo que instales `nvidia-vaapi-driver` e inicies XenonStream con `--use-angle=gl-egl --enable-features=VaapiOnNvidiaGPUs`. *Menú del sistema → resumen de conexión* dice si la gráfica puede decodificar. Si la imagen falla, inícialo sin ellas.
- **Versión candidata (preliminar, para pruebas)**: [v1.4.0-rc.1](https://github.com/oscarlosu-lab/xenonstream/releases/tag/1.4.0-rc.1): `XenonStream-Setup-1.4.0-rc.1.exe`, `XenonStream-1.4.0-rc.1-win.zip`, `XenonStream-1.4.0-rc.1.AppImage`, `xenonstream-desktop_1.4.0-rc.1_amd64.deb`, `xenonstream.flatpak` y `XenonStream-1.4.0-rc.1-universal.dmg`. Las copias instaladas de la v1.3.0 no la reciben automáticamente.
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
