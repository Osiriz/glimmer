# Glimmer

[![Glimmer (Windows)](https://github.com/Osiriz/glimmer/actions/workflows/glimmer.yml/badge.svg?branch=main)](https://github.com/Osiriz/glimmer/actions/workflows/glimmer.yml?query=branch%3Amain)
[![Glimmer server (Linux, Docker)](https://github.com/Osiriz/glimmer/actions/workflows/glimmer-server.yml/badge.svg?branch=main)](https://github.com/Osiriz/glimmer/actions/workflows/glimmer-server.yml?query=branch%3Amain)
[![CodeQL](https://github.com/Osiriz/glimmer/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/Osiriz/glimmer/actions/workflows/codeql.yml?query=branch%3Amain)
[![Coverage: 100 %](https://img.shields.io/badge/coverage-100%25-brightgreen)](docs/testing.md#3-coverage-policy)

Glimmer turns a **Turing Smart Screen 3.5" (Revision A)** into a small second display that keeps itself up to date: clock, weather, PC sensors, your Steam profile, your home server and more. It runs as a **Windows app** in the tray or as a **Docker container** on a home server.

![The display on a PC case, showing the PC sensors card with CPU, GPU and RAM](docs/images/display-photo.jpg)

![Six of the cards: clock, PC sensors, weather, Steam, Pi-hole and Unraid](docs/images/cards.png)

- **Free and open source** (GPL-3.0-or-later): no account, no subscription, no telemetry, no ads.
- **Private by design:** only the services you set up yourself are contacted, and saved keys are stored encrypted. The one exception is a daily look for a new version on GitHub, which can be turned off ([details](docs/privacy.md#the-update-check)).
- **Runs unattended:** starts with Windows, finds the display, reconnects on its own and can rotate through the contents you pick.
- **In English, German, French and Spanish** (the cards on the display are in English).

## Does it work with my display?

| Display                                                   | Works                                                    |
| --------------------------------------------------------- | -------------------------------------------------------- |
| Turing Smart Screen 3.5" **Rev. A** (USB, 320×480, CH340) | yes, tested                                              |
| UsbPCMonitor 3.5", 5" (480×800) and 7" (600×1024)         | should work (same protocol), not tested on real hardware |
| Turing Smart Screen 5", 8.8" and other sizes, 3.5" Rev. B | no (other protocols)                                     |

Windows is the only system the app is tested on. The Docker variant was tested on one Debian-based host.

## Contents to choose from

| Source               | Shows                                               | Needs                                    |
| -------------------- | --------------------------------------------------- | ---------------------------------------- |
| Clock                | Time, date, calendar week, progress of day and year | nothing                                  |
| Webpage              | Any page, laid out at the display's size            | its address                              |
| Image gallery        | The pictures of a folder                            | a folder                                 |
| Weather              | Forecast, rain in the next two hours                | a place (Open-Meteo)                     |
| LibreHardwareMonitor | CPU, GPU, RAM, drives, network                      | LibreHardwareMonitor with its web server |
| Media Player         | What Windows is playing (Windows app only)          | nothing                                  |
| RSS                  | The newest entries of up to eight feeds             | the feed addresses                       |
| Steam                | Profile, playtime, friends online                   | your own Web API key                     |
| Discord              | Voice channels, newest message, members online      | your own bot                             |
| Pi-hole              | Queries, blocked share, top lists                   | Pi-hole v6 and its password              |
| Unraid               | CPU, RAM, array, Docker, VMs                        | a read-only API key                      |
| OpenRouter           | Costs, tokens, models                               | a management key                         |

How each one is set up: [docs/sources.md](docs/sources.md).

## Install on Windows

Download the [latest release](https://github.com/Osiriz/glimmer/releases/latest):

- **`Glimmer-Setup-X.Y.Z.exe`** installs the app, with a start menu entry.
- **`Glimmer-Portable-X.Y.Z.exe`** runs without an installation and keeps its data next to the exe.

The files are not signed, so Windows SmartScreen may warn at the first start: **More info › Run anyway**. To check a download first, compare the output of `Get-FileHash <file>` in PowerShell with `SHA256SUMS.txt` of the release.

**Updates:** the app looks for a new version once a day and shows it in the window and in the tray menu; a click opens the release page. It installs nothing by itself. Install the new version over the old one, or replace the portable exe; settings and keys stay.

**First connection:** click **Connect** and pick the display in the dialog. That is needed once; later starts connect on their own. If the picture is shifted or broken, unplug the USB cable and plug it in again.

![The app window: connection, content source and a live preview of the display](docs/images/app-window.png)

More: [using the app](docs/user-guide.md), [problems and known limitations](docs/troubleshooting.md).

## Run in Docker

For a Linux host that the display is plugged into. The settings are made on a page in the browser, with a live preview.

```sh
cd server/docker
docker compose up -d --build     # then open http://<host>:8080/
```

> **The page has no login and is open to your whole network.** Use it only in a network you trust and never forward the port to the internet.

Display device, update, backup, sensors of the host and reverse proxy: [docs/docker.md](docs/docker.md).

## Develop

The app is TypeScript on Electron; the server variant is a Node package in [server/](server/). Both share the content sources in `src/sources/` (one folder each) and the display logic in `src/shared/display/`:

```text
content source ──> card (HTML) ──> picture ──> changed regions ──> USB serial ──> display
 src/sources/<name>/                           src/shared/display/  app: Web Serial
                                                                     server: node-serialport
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

The serial protocol and the colour conversion are ports of [turing-smart-screen-python](https://github.com/mathoudebine/turing-smart-screen-python) by Matthieu Houdebine and its contributors (GPL-3.0). Weather data comes from [Open-Meteo](https://open-meteo.com/) (free for non-commercial use) and its place search from [GeoNames](https://www.geonames.org/) (CC BY 4.0).

All product names and trademarks are the property of their respective owners. Glimmer is not affiliated with or endorsed by them.

Glimmer is licensed under the GNU General Public License v3.0 or later, see [LICENSE](LICENSE) and [COPYRIGHT](COPYRIGHT).
