# Glimmer

[![Glimmer (Windows)](https://github.com/Osiriz/glimmer/actions/workflows/glimmer.yml/badge.svg?branch=main)](https://github.com/Osiriz/glimmer/actions/workflows/glimmer.yml?query=branch%3Amain)
[![Glimmer server (Linux, Docker)](https://github.com/Osiriz/glimmer/actions/workflows/glimmer-server.yml/badge.svg?branch=main)](https://github.com/Osiriz/glimmer/actions/workflows/glimmer-server.yml?query=branch%3Amain)
[![CodeQL](https://github.com/Osiriz/glimmer/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/Osiriz/glimmer/actions/workflows/codeql.yml?query=branch%3Amain)
[![Coverage: 100 %](https://img.shields.io/badge/coverage-100%25-brightgreen)](docs/testing.md#3-coverage-policy)

Glimmer turns a **Turing Smart Screen** or a similar USB display into a small second display that keeps itself up to date: clock, weather, PC sensors, your Steam profile, your home server and more. It runs as a **Windows app** in the tray or as a **Docker container** on a home server.

**[See it live on the website](https://osiriz.github.io/glimmer/)**: the real cards, running in your browser.

![The display on a PC case, showing the PC sensors card with CPU, GPU and RAM](docs/images/display-photo.jpg)

![Six of the cards: clock, PC sensors, weather, Steam, Pi-hole and Unraid](docs/images/cards.png)

![Three more cards: Uptime Kuma, a custom API with solar and humidity values, and the media player](docs/images/cards-more.jpg)

![Round displays get views of their own: clock, PC sensors, weather, Pi-hole, Uptime Kuma and Unraid](docs/images/cards-round.png)

- **Free and open source** (GPL-3.0-or-later): no account, no subscription, no telemetry, no ads.
- **Private by design:** only the services you set up yourself are contacted, and saved keys are stored encrypted. The one exception is a daily look for a new version on GitHub, which can be turned off ([details](docs/privacy.md#the-update-check)).
- **Runs unattended:** starts with Windows, finds the display, reconnects on its own and can rotate through the contents you pick.
- **In English, German, French and Spanish** (the cards on the display are in English).

## Supported displays

Glimmer is developed on the first display of this table. We do not own the others, so they are **not tested** on the real thing, only with simulated devices. Most of them should work all the same:

- **Works, tested:** runs on the real display every day.
- **Likely, not tested:** the protocol is well known. It is the one of the tested display (UsbPCMonitor), comes from an open-source project that drives these displays, or is documented by the manufacturer ([credits](#credits-and-license)). For Rev. B, C, D and WeAct, tests compare the bytes Glimmer sends with those of that project. Several rows are the same hardware under another name or in another size.
- **Experimental:** built from what other projects found out about the protocol.
- **Uncertain:** the protocol is known too, but there is an open point, named below the table.
- **Round:** every card has a view of its own for these; websites and pictures lose their corners.

If you have one of these displays, a short report whether it works helps a lot: [open an issue](https://github.com/Osiriz/glimmer/issues/new/choose).

| Display                                                                    | Resolution                   | Connection   | Status                        |
| -------------------------------------------------------------------------- | ---------------------------- | ------------ | ----------------------------- |
| Turing Smart Screen 3.5" **Rev. A**                                        | 320×480                      | serial       | **works, tested**             |
| UsbPCMonitor 3.5", 5" and 7"                                               | 320×480, 480×800, 600×1024   | serial       | **likely**, not tested        |
| XuanFang 3.5" (**Rev. B** and "flagship")                                  | 320×480                      | serial       | **likely**, not tested        |
| Turing 2.1" and 2.8" (**Rev. C**)                                          | 480×480                      | serial       | **likely**, not tested; round |
| Turing 5" and 8.8" V1.0 (**Rev. C**)                                       | 480×800, 480×1920            | serial       | **likely**, not tested        |
| Kipye Qiye 3.5" (**Rev. D**)                                               | 320×480                      | serial       | **likely**, not tested        |
| WeAct Studio Display FS V1 3.5"                                            | 320×480                      | serial       | **likely**, not tested        |
| Turing/TURZX 2.1", 2.8", 2.88", 3.4"                                       | 480×480                      | USB (`1cbe`) | **likely**, not tested; round |
| Turing/TURZX 2.8" (400×400) and 4"                                         | 400×400, 720×720             | USB (`1cbe`) | **likely**, not tested        |
| Turing/TURZX 3.5", 3.92", 4.5"                                             | 640×480, 1080×1240, 1024×768 | USB (`1cbe`) | **likely**, not tested        |
| Turing/TURZX 5", 5.2", 6.5", 6.8", 7", 8", 10"                             | 720×1280 to 1200×1920        | USB (`1cbe`) | **likely**, not tested        |
| Turing/TURZX bars: 4.6", 6.2", 8.8" V1.x, 9.2", 11.3", 12.3", 12.4", 14.5" | 320×960 to 720×2560          | USB (`1cbe`) | **likely**, not tested        |
| Lian Li HydroShift II LCD Circle                                           | 480×480                      | USB (`1cbe`) | **likely**, not tested; round |
| Lian Li HydroShift II LCD Square (3.4") and Universal Screen 8.8"          | 480×480, 480×1920            | USB (`1cbe`) | **likely**, not tested        |
| Lian Li HydroShift II OLED Curve, Lancool 207 Digital and Vision 9.2"      | 464×1920 to 1080×2288        | USB (`1cbe`) | **likely**, not tested        |
| BeadaPanel (NXElec) with **firmware 5.00 or later**                        | 480×320 to 1920×480          | USB (`4e58`) | **likely**, not tested        |
| Thermalright Trofeo Vision 6.86" [¹](#trofeo)                              | 1280×480                     | USB (HID)    | experimental, uncertain       |
| Thermaltake 6" LCD Panel Kit (View 600 TG) [²](#hid-text)                  | 1110×540                     | USB (HID)    | experimental                  |
| Cooler Master Core LCD 6" [²](#hid-text)                                   | 960×480                      | USB (HID)    | experimental                  |
| AIGO case screen [²](#hid-text)                                            | 1920×462                     | USB (HID)    | experimental                  |
| Corsair LCD caps: the coolers and water blocks [³](#corsair)               | 480×480                      | USB (HID)    | experimental; round           |

<a id="trofeo"></a>¹ **Trofeo Vision 6.86"** (USB ID `0416:5302`): never tried on the real panel, only with simulated devices. Some units are reported to stay blank with other programs as well, and the cause is not known. A report with the flag button helps, whether it works or not.

<a id="hid-text"></a>² **The three HID text displays** (`264a:2347`, `2516:023a`, and `1d6b:0103` for AIGO): never tried on the real panels, only with simulated devices; the protocol comes from three other projects ([credits](#credits-and-license)). When nothing changes, the Thermaltake and the Cooler Master get their last picture again, and AIGO a heartbeat that keeps it from falling back to its own screen, so a few reports go out every few seconds. AIGO is recognised only where the device names itself "Aigo"; other devices with that generic USB ID are left alone. The Cooler Master is a cooler: close the software of the manufacturer first, only one program can use the display.

<a id="corsair"></a>³ **The LCD caps of Corsair** (`1b1c:0c39`, `0c33`, `0c4e`, `0c43`, `0c42`, `0c55` and `0c57`): the round 480x480 caps of the Elite coolers, the iCUE LINK AIO and XD5, the XC7 water block and the Nautilus. Never tried on the real caps, only with simulated devices; the protocol comes from two other projects ([credits](#credits-and-license)). The backlight cannot be set: brightness and dark mode darken the picture instead. Close **iCUE** first, only one program can use the display. The pump and fan controllers of the H150i and H100i RGB ELITE (`0c37` and `0c40`) have no display and are never touched, like every other device of the maker.

The app finds the display by itself. Some models look the same to the computer: if the picture is wrong or missing, pick yours under **Settings › Display › Model**. The round Rev. C displays often need that: they can report the same name as the 5".

Good to know:

- **LEDs:** the XuanFang 3.5" "flagship" has LEDs on its back. They take the primary color of the app, and **Settings › Display** sets their brightness (0% turns them off). Not tried on the real display. Glimmer controls no other lights.
- **Brightness:** some XuanFang displays (A01, A02) only know off and full brightness. The brightness setting is then locked and says so.
- **Round displays:** every card shows a view made for the circle (see the pictures above; tried with simulated displays only). Websites and the pictures of the gallery lose their corners.
- **Lian Li displays** (`1cbe`): the panels of the coolers, the case and the screens are the same hardware as the Turing/TURZX ones above and share their USB IDs, so a row of this list may name either product. Close **L-Connect** first: only one program can use the display. The HydroShift II panels are coolers. The HydroShift II LCD Square and the Universal Screen 8.8" take smaller pictures, so their quality may drop a little on busy cards.
- **BeadaPanel:** the display tells its size itself, so there is no model to pick. Firmware older than 5.00 does not answer that question; it needs the update of the manufacturer first.
- **Trofeo Vision:** close the software of the manufacturer first, because only one program can use the display. Its backlight cannot be set and is always at full strength; the brightness setting and the dark mode darken the picture instead. Other Thermalright displays share its USB ID: if Glimmer says that it does not recognise the display, pick the model or click **Connect** only if it really is the 6.86". While another display was in use, Glimmer does not take such a device by itself.
- **Thermaltake 6" LCD Panel Kit and Cooler Master Core LCD 6":** the backlight of the Thermaltake can be dimmed (capped like everywhere), the picture of the Cooler Master is darkened instead. When nothing changes, the last picture is sent again, so the display keeps showing Glimmer. The Cooler Master reboots for a few seconds when it is switched on and is not reachable during that.
- **AIGO case screen:** the screen stays on Glimmer while the heartbeat is sent; when Glimmer is closed, it shows its own screen again.
- **Corsair LCD caps:** the caps fall back to their own screen without new pictures, so the last one is sent again every second. The backlight cannot be set; the brightness setting and the dark mode darken the picture instead. Close iCUE first: only one program can use the display.
- **Large displays with a serial port** need several seconds for a completely new picture. After that only the changed parts are sent.

### Does Windows need a driver?

**Serial displays: no.** Windows brings the driver along, and Glimmer installs nothing. The same holds for the displays marked "USB (HID)" in the table, which are HID devices like a keyboard; this was not tried on the real displays.

**USB displays (`1cbe`, `4e58`): only WinUSB**, the generic driver that is part of Windows. Glimmer ships no driver. The display has to be bound to `winusb.sys`; the software of the manufacturer may have done that already. If the app says that the USB display is unavailable, assign it once by hand:

1. Close the control program of the manufacturer; only one program can use the display.
2. Open the **Device Manager**, right-click the display and choose **Update driver**.
3. **Browse my computer for drivers › Let me pick from a list of available drivers on my computer**.
4. Pick **Universal Serial Bus devices**, then **WinUsb Device**, and confirm.
5. Click **Connect** in Glimmer.

If that entry is missing, the free tool [Zadig](https://zadig.akeo.ie/) assigns the same Microsoft driver: choose the display (USB ID `1CBE`, a BeadaPanel `4E58`) and **WinUSB**. Make sure that the right device is selected, because the driver of the chosen device is replaced. The software of the manufacturer may need its own driver again afterwards.

**Linux and Docker** need no driver, but a rule that gives the container access: [docs/docker.md](docs/docker.md#the-display).

### Not supported

| Display                                                                           | Why                                                        |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| WeAct Studio 0.96", Turing/TURZX 1.6", 1.8" and 12.68"                            | too small or too flat for readable content                 |
| Turing/TURZX displays in the "desktop" (second monitor) mode                      | needs the proprietary driver of the manufacturer           |
| AX206 (AIDA64) photo frames, ACEMAGIC S1, Fuldho                                  | other protocols, which Glimmer does not speak              |
| Waveshare and GUITION panels                                                      | need a firmware or a proprietary driver of their own       |
| Displays that are USB mass storage (some Thermalright models, Samsung SPF frames) | would need the storage driver of the system to be replaced |
| Displays that need video (TRYX Panorama, Gigabyte Waterforce X)                   | Glimmer sends single pictures, not video                   |
| ArtInChip bar monitors                                                            | need a key from the software of the manufacturer           |
| Waveshare USB Monitor (`303a:2986`)                                               | needs the card image of the maker for its USB mode         |

Windows is the only system the app is tested on. The Docker variant was tested on one host, an Unraid server.

## Contents to choose from

| Source               | Shows                                                                | Needs                                    |
| -------------------- | -------------------------------------------------------------------- | ---------------------------------------- |
| Clock                | Time, date, calendar week, progress of day and year                  | nothing                                  |
| Webpage              | Any page, laid out at the display's size                             | its address                              |
| Image gallery        | The pictures of a folder                                             | a folder                                 |
| Weather              | Forecast, rain in the next two hours                                 | a place (Open-Meteo)                     |
| LibreHardwareMonitor | CPU, GPU, RAM, drives, network                                       | LibreHardwareMonitor with its web server |
| Media Player         | What Windows is playing (Windows app only)                           | nothing                                  |
| RSS                  | The newest entries of up to eight feeds                              | the feed addresses                       |
| Calendar             | The next events of up to eight calendars                             | ICS addresses or files                   |
| Steam                | Profile, playtime, friends online                                    | your own Web API key                     |
| Discord              | Voice channels, newest message, members online                       | your own bot                             |
| Pi-hole              | Queries, blocked share, top lists                                    | Pi-hole v6 and its password              |
| AdGuard Home         | Queries, blocked share, threats, top lists                           | its address, and its login if it has one |
| Uptime Kuma          | The monitors of a status page and their last checks                  | the address of the status page           |
| Beszel               | A server from your Beszel hub: CPU, RAM, drives, containers and more | the address of the hub and a user        |
| Your own APIs        | Any values of a JSON or XML API, up to 8 sources                     | its address, and its login if it has one |
| Unraid               | CPU, RAM, array, Docker, VMs                                         | a read-only API key                      |
| OpenRouter           | Costs, tokens, models                                                | a management key                         |

How each one is set up: [docs/sources.md](docs/sources.md).

## Install on Windows

Download the [latest release](https://github.com/Osiriz/glimmer/releases/latest):

- **`Glimmer-Setup-X.Y.Z.exe`** installs the app, with a start menu entry.
- **`Glimmer-Portable-X.Y.Z.exe`** runs without an installation and keeps its data next to the exe.

**Allow the download first.** The files are not signed, so Windows may block them until you allow them:

1. Right-click the downloaded file › **Properties**.
2. On the **General** tab, tick **Unblock** at the bottom (next to "This file came from another computer and might be blocked to help protect this computer") and click **OK**.
3. Start the file. If Windows SmartScreen still warns, click **More info › Run anyway**.

There is no **Unblock** box? Then Windows does not block the file and you can start it. To check a download before you allow it, compare the output of `Get-FileHash <file>` in PowerShell with `SHA256SUMS.txt` of the release.

**Sensors of the PC (CPU, GPU, RAM, drives, network):** Glimmer for Windows does not read them itself and therefore needs no administrator rights. It takes them from [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor), a separate program that has to be running with its web server on (**Options › Remote Web Server › Run**). Best let it start with Windows (**Options › Run On Windows Startup**). [Setup](docs/sources.md#librehardwaremonitor-card). Only the Docker variant reads the sensors of its host itself.

**Updates:** the app looks for a new version once a day and shows it in the window and in the tray menu; a click opens the release page. It installs nothing by itself. Install the new version over the old one, or replace the portable exe; settings and keys stay.

**First connection:** click **Connect** and pick the display in the dialog. That is needed once; later starts connect on their own. If the picture is shifted or broken, unplug the USB cable and plug it in again.

![The app window: connection, content source and a live preview of the display](docs/images/app-window.png)

More: [using the app](docs/user-guide.md), [problems and known limitations](docs/troubleshooting.md).

## Run in Docker

Run this on the Linux machine that the display is plugged into. The settings are made on a page in the browser, with a live preview.

```sh
mkdir glimmer && cd glimmer
curl -fLO "https://raw.githubusercontent.com/Osiriz/glimmer/main/server/docker/{compose.yaml,seccomp-chromium.json}"
docker compose up -d     # then open http://<host>:8080/
```

The second file lets Chromium, which draws the cards, run in its own sandbox. The image is about 255 MB to download.

At the first visit the display shows a code, and with it you set the PIN (4 to 8 digits) that opens the page from then on.

> **Use the page only in a network you trust and never forward the port to the internet.** A PIN is short, and over plain `http` it travels unencrypted.

Display device, update, backup, sensors of the host and reverse proxy: [docs/docker.md](docs/docker.md).

## Develop

The app is TypeScript on Electron; the server variant is a Node package in [server/](server/). Both share the content sources in `src/sources/` (one folder each) and the display logic in `src/shared/display/`:

```text
content source ──> card (HTML) ──> picture ──> changed regions ──> driver of the display ──> USB
 src/sources/<name>/                           src/shared/display/  drivers/                  app: Web Serial, WebUSB
                                                                                              server: serialport, usb
```

You need [Node.js](https://nodejs.org/) 22.12 or newer (24 or newer for `server/`). The commands are the same in PowerShell, WSL and Linux:

```
git clone https://github.com/Osiriz/glimmer.git
cd glimmer
npm ci
npm start           # build and run the app
npm run dist        # installer and portable exe in release/ (Windows)
npm run check       # typecheck, lint, formatting, tests with coverage
npm run check:all   # the same for the app and the server
```

CI runs these checks for every pull request. All logic is covered by tests at 100 %; code that only draws on the screen is left out of that number and is checked with pictures and in a real browser instead ([docs/testing.md](docs/testing.md)).

| Start here                                   | For                                             |
| -------------------------------------------- | ----------------------------------------------- |
| [CONTRIBUTING.md](CONTRIBUTING.md)           | How a change gets in                            |
| [docs/onboarding.md](docs/onboarding.md)     | Setup, adding a content source, debugging       |
| [docs/architecture.md](docs/architecture.md) | Processes, modules, data flow                   |
| [docs/rendering.md](docs/rendering.md)       | How a picture gets to the display, the protocol |
| [docs/conventions.md](docs/conventions.md)   | Code style, naming, errors, git                 |
| [docs/decisions.md](docs/decisions.md)       | Why things are the way they are                 |
| [docs/releasing.md](docs/releasing.md)       | Making a version, the Windows package           |
| [CHANGELOG.md](CHANGELOG.md)                 | What changed                                    |

Found a bug or have an idea? Open an [issue](https://github.com/Osiriz/glimmer/issues/new/choose).

Found a vulnerability? Please report it privately: [SECURITY.md](SECURITY.md).

## Credits and license

The display protocols and the colour conversion are ports of [turing-smart-screen-python](https://github.com/mathoudebine/turing-smart-screen-python) by Matthieu Houdebine and its contributors (GPL-3.0). Information about the displays with a plain USB connection comes from the documentation of [TurzxOpenSource](https://github.com/xushouzun/TurzxOpenSource) (MIT) and from [lian-li-linux](https://github.com/sgtaziz/lian-li-linux) by sgtaziz (MIT), which documents the same panels sold by Lian Li; no code was copied. The BeadaPanel driver follows the protocol documents of [NXElec](https://www.nxelec.com); what they leave open comes from [beadapanel-python](https://github.com/unawakened1986/beadapanel-python) (MIT) and [InfoPanel-linux](https://github.com/emaspa/InfoPanel-linux). The protocol facts of the Trofeo Vision come from [turing-smart-screen](https://github.com/usausa/turing-smart-screen) by usausa (MIT) and [thermalright-trcc-linux](https://github.com/Lexonight1/thermalright-trcc-linux) (GPL-3.0-or-later), which states that it reverse-engineered the protocol from the Windows software of the manufacturer; no code was copied. The protocol facts of the three HID text displays come from [thermaltake-6inch-lcd-linux](https://github.com/deniswsrosa/thermaltake-6inch-lcd-linux) by deniswsrosa (MIT), [corelcd-linux](https://github.com/borferkic/corelcd-linux) by borferkic (MIT) and [libre-panel](https://github.com/syntensa/libre-panel) by syntensa (GPL-3.0), which credits [LanScreen](https://github.com/Savathun/LanScreen) (MIT) as its second source for AIGO; no code was copied. The protocol facts of the Corsair LCD caps come from [OpenLinkHub](https://github.com/jurkovic-nikola/OpenLinkHub) by Nikola Jurković (GPL-3.0) and [corsair-elite-display](https://github.com/Dycool/corsair-elite-display) (MIT); no code was copied. Weather data comes from [Open-Meteo](https://open-meteo.com/) (free for non-commercial use) and its place search from [GeoNames](https://www.geonames.org/) (CC BY 4.0).

All product names and trademarks are the property of their respective owners. Glimmer is not affiliated with or endorsed by them.

Glimmer is licensed under the GNU General Public License v3.0 or later, see [LICENSE](LICENSE) and [COPYRIGHT](COPYRIGHT).
