# Changelog

All notable changes of Glimmer, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the
version is the one in `package.json`. An entry is written together with the change. How a release is made:
[docs/releasing.md](docs/releasing.md).

## [Unreleased]

### Changed

- Docker variant: Node 26 and Chromium 161 (Playwright 1.66.1).
- Configuration page: a tab in the background no longer loads the preview.
- Docker variant: an unchanged webpage on the display costs less CPU time.
- Configuration page: a new user name for LibreHardwareMonitor needs the password as well. Before, it was dropped without a word.

### Fixed

- Image gallery in the Windows app: a file that cannot be read is skipped instead of leaving the display black, and a picture of the folder before no longer appears in a new one.
- Discord: after a longer interruption the card reads the newest message again, also when the one shown was edited or deleted meanwhile.
- Media Player: the time starts again for a new track when the player reports no position.
- LibreHardwareMonitor: network rates of older versions that send only text were far too small.
- Docker variant: a change of the orientation or the brightness while the display is connecting is no longer lost.
- Docker variant: a card opens again when it was closed while it was still loading, and the rotation no longer replaces a source that was just picked by hand.
- Docker variant: stopping the container while Chromium, a webpage or the display is still starting turns the screen off.
- Configuration page: a page that was open while the container started shows the stored secrets and the source on the display, and the preview also arrives on a slow connection.
- Configuration page: the message after saving stays, half-typed feed addresses and places survive a change in another tab, the title of the preview follows the rotation, and the page connects again after an error of a reverse proxy.
- Configuration page: a change in the settings dialog that could not be saved and a password that could not be removed are now reported.
- Configuration page: pressing Enter twice no longer adds a feed twice, an address typed during a check is kept, and a slow answer no longer shows the channels or the error of another Discord server.

### Security

- Docker variant: a password, key or login typed together with a new address was first sent to the old address and then deleted. It now goes only to the new one, also when somebody else changes the address at the same moment.
- Docker variant: the address of Pi-hole, Unraid and LibreHardwareMonitor cannot be changed while the sources are not running, because the secret of the old address could not be deleted then.

## [0.16.0] - 2026-12-23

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
