# Changelog

All notable changes of Glimmer, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the
version is the one in `package.json`. An entry is written together with the change. How a release is made:
[docs/releasing.md](docs/releasing.md).

## [Unreleased]

### Changed

- Windows app: disconnecting (and Windows sleep) now turns the display's screen off instead of painting it black; connecting turns it on again.
- Windows app: quitting the app turns the display's screen off too. Before, the last picture stayed on it.
- Updates that change more than a quarter of the display are faster (up to about four times): only the changed regions are sent.
- Windows app: Electron 45.8.2 with the latest fixes of Chromium.

### Removed

- The setting _Full-frame threshold_: the app now always picks the faster way itself.

### Fixed

- Windows app: when the PC went to sleep while the display was still being set up, the interrupted attempt could close the new connection after waking up.
- RSS: a specially crafted feed could freeze the app or the server for many seconds while it was read.
- Discord: the card recovers by itself when Discord accepts a connection but never answers, and when an old session cannot be resumed.

## [0.15.1] - 2026-12-22

The first public version. Earlier versions were not published.

### Added

- **Windows app** for the Turing Smart Screen 3.5" (Revision A). It runs in the tray, can start with Windows, finds the display and reconnects on its own. There is an installer and a portable build that keeps its data next to the EXE.
- **Docker variant** for a Linux host that the display is plugged into, with a configuration page in the browser and a live preview. The page has no login: use it only in a network you trust ([docs/docker.md](docs/docker.md)).
- **Twelve content sources:** Clock, Webpage, Image gallery, Weather, LibreHardwareMonitor, Media Player (Windows app only), RSS, Steam, Discord, Pi-hole, Unraid and OpenRouter ([docs/sources.md](docs/sources.md)).
- **Content Source Switcher** that rotates through the sources you pick. In the Windows app, the Media Player can take the display while something is playing.
- **Look:** portrait and landscape, your own accent colors, the Windows colors or a color cycle, and a dark mode for the display, always on or for a time of day.
- **Update check** in the Windows app: once a day it asks GitHub for the newest version and shows a newer one in the window and in the tray menu. It installs nothing and can be turned off.
- **Four languages:** English, German, French and Spanish. The cards on the display are in English.
- **Private by design:** no account and no telemetry. Saved keys and passwords are stored encrypted, and those for a server of your own are only sent to the address they were typed for ([docs/privacy.md](docs/privacy.md)).

### Known limitations

- Only the 3.5" display in Revision A is supported.
- The Windows packages are not signed, so SmartScreen may warn at the first start.
- More: [docs/troubleshooting.md](docs/troubleshooting.md).
