# Changelog

All notable changes of Glimmer, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the
version is the one in `package.json`. An entry is written together with the change. How a release is made:
[docs/releasing.md](docs/releasing.md).

## [Unreleased]

### Added

- LEDs on the back of the XuanFang 3.5" "flagship", in the app and the Docker variant: they take the primary color of the app (also the color of Windows and of the color cycle), with a brightness of their own in the settings (default 50 %, 0 % turns them off). The setting appears only with such a display. Tested with simulated devices only.

### Changed

- The README and the website call the displays that are known well "likely, not tested" instead of "experimental". The website has a switch for the dark mode, and the shape of the display is picked next to its content.

### Fixed

- Problem report: a user or folder name with an apostrophe (`O'Neil`, `Anna's Photos`) was only partly hidden in paths.
- Own APIs: the part after `#` of an address, which can hold a token, was kept when private parts were removed from an address.
- Media player: a program called `constructor` no longer makes the card fail.
- Discord: picking the card again while a missing token was being read could open a second connection that stayed open.

## [0.26.0] - 2026-12-31

### Added

- **Views for round displays** for every card, in the app and the Docker variant (the media player: Windows only). They are made for the circle, so nothing is cut off; Steam shows the friends who are online. They have been tried with simulated displays only.
- For your own APIs you pick the section a round display shows.
- The display on the website can be switched to a round one.
- The month ring of the calendar on round displays also marks events of the next month, on the days that have passed.

### Changed

- The preview of a connected round display is round, in the app and on the page of the Docker variant.
- While a round display is connected, LibreHardwareMonitor and Beszel show a fixed layout; your choice of cards is kept for other displays.
- The setup code of the Docker variant fits round displays, and the note about them now names what still loses its corners: websites and pictures.
- Waiting, setup and error messages look the same on all cards: a symbol in the colour of the source, larger text and no grey.
- New symbols for Discord, Steam and AdGuard Home.

## [0.25.0] - 2026-12-30

### Added

- **Corsair LCD caps** (`1b1c:0c39`, `0c33`, `0c4e`, `0c43`, `0c42`, `0c55`, `0c57`): the round 480x480 caps of the Elite coolers, the iCUE LINK AIO and XD5, the XC7 water block and the Nautilus, in the app and the Docker variant. They are **experimental**: tested with simulated devices only. The backlight cannot be set; brightness and dark mode darken the picture, and when nothing changes the last picture is sent again every second, because the caps fall back to their own screen. Close iCUE first: only one program can use the display. The pump and fan controllers of the H150i and H100i RGB ELITE and every other device of the maker are never touched. In the Docker variant the caps need `DISPLAY_PATH=auto` and a udev rule ([docs/docker.md](docs/docker.md#the-display)).
- **Thermaltake 6" LCD Panel Kit** (`264a:2347`), **Cooler Master Core LCD 6"** (`2516:023a`) and **AIGO case screen** (`1d6b:0103`, only where the device names itself "Aigo"), all three in the app and the Docker variant. They are **experimental**: tested with simulated devices only. The three share one protocol; when nothing changes, the Thermaltake and the Cooler Master get their last picture again and AIGO a heartbeat. The Thermaltake dims its backlight (capped like everywhere), the Cooler Master darkens the picture; close the software of the manufacturer before using the Cooler Master. A device with AIGO's generic USB ID that does not name itself "Aigo" is never touched. In the Docker variant they need `DISPLAY_PATH=auto` and a udev rule ([docs/docker.md](docs/docker.md#the-display)).
- **Thermalright Trofeo Vision 6.86"** (USB `0416:5302`), in the app and the Docker variant. It is **experimental and uncertain**: tested with simulated devices only, and some units are reported to stay blank with other programs. Its backlight cannot be set, so brightness and dark mode darken the picture. Close the software of the manufacturer first. In the Docker variant it needs `DISPLAY_PATH=auto` and a udev rule ([docs/docker.md](docs/docker.md#the-display)).
- After copying the problem report, a panel offers **Create issue on GitHub**: it opens the issue form, filled with the variant and the display, in the app and the Docker variant. The issue is public; read the report before you send it.
- **Lian Li displays** behind the same USB IDs as the Turing/TURZX ones (`1cbe`), in the app and the Docker variant. They are **experimental**: tested with simulated devices only. Newly supported: the HydroShift II LCD Square (3.4") and the Universal Screen 8.8". The app uses the picture limits of the HydroShift II LCD Square, the OLED Curve and the Universal Screen 8.8", sets the clock of the Square and the 8.8" screen, and shows a note for the coolers and case screens (close L-Connect or similar software, also while the display cannot be opened) and for the round panels (the corners of a card are cut off) — in the app and on the page of the Docker variant.

### Changed

- The problem report names the display, the settings, the connection, the pictures and the devices that were seen, and holds a longer log with serial numbers, addresses and paths masked.
- The issue form asks for the report first and for when a problem started.
- The README and the website say how likely each display is to work: tested, likely or uncertain, and which ones are round.
- The report and the display list name the USB displays of the `1cbe` family no longer as Turing alone: they are sold by Turing/TURZX and by Lian Li under different names.

### Fixed

- Square and other low upright displays (less than 480 pixels high, for example 400x400): cards are no longer cut off at the bottom. Optional parts make room instead, text keeps its size: the weather card has no rain preview, Unraid no line below the storage, Steam no "Most played", the media player a smaller cover, two sensor cards with graphs no video or virtual memory bar (the figures stand beside the percentage), and of four sensor cards the first three in your order are shown.

## [0.24.0] - 2026-12-29

### Added

- **BeadaPanel** displays of NXElec with firmware 5.00 or later, in the app and the Docker variant. They are **experimental**: tested with simulated devices only. In the Docker variant they need `DISPLAY_PATH=auto` and a udev rule ([docs/docker.md](docs/docker.md#the-display)).

## [0.23.0] - 2026-12-29

### Added

- Docker variant: a ready-made image for amd64 and arm64, `ghcr.io/osiriz/glimmer`. Nothing has to be cloned or built any more ([how to start it](https://github.com/Osiriz/glimmer/blob/main/docs/docker.md#start)).

### Changed

- Docker variant: the container finds the group of the display itself, so `DEVICE_GID` is no longer needed on Unraid and other hosts. It needs the `compose.yaml` of this version, which allows it to change its user at the start.
- Docker variant: the image is about a third smaller (630 instead of 930 MB on the disk), with the same pictures on the display.

## [0.22.0] - 2026-12-29

### Added

- **Beszel** as a content source: a server from your own Beszel hub with up to four cards in the order you like (CPU, RAM, drives, containers, network, GPU, temperatures, all systems) and graphs of the last hour. You enter address, email and password once; the login renews itself. In the Docker variant `BESZEL_LOGIN` can hold the login.
- Your own content sources: numbers can be shown as **History (bars)**, with the average and the worst warning of several requests per bar. Yes/no values and texts with a status dot can show their history as a strip, in which a short outage stays visible.
- Your own content sources: a number can be shown as **Graph (area)**, as a **Segmented bar** or as a **Ring**. Several rings stand side by side.
- Your own content sources: the entries of a list can be shown as **Columns** side by side, for example a value per day.
- Your own content sources: a text can be shown as a **Colored dot**, also in tables. You pick which text gets which colour, for example "critical" red and "high" orange, also for a part taken out with a regular expression.
- Your own content sources: the layout can be adjusted. A value can be **Large** or **Small**, a section can take the **Full width**, and the sections can stand in one or two **Columns**. When the display has no room for it, the editor says so and the automatic layout stays.
- Your own content sources: a login **Token in the address** for APIs that want their key there. The address has `{token}` in its place, and the token has a hidden field of its own. When you paste an address with a key, the editor offers to move it. In the Docker variant `CUSTOMAPI_CONNECTION` knows it too.
- Your own content sources: **Save as…** and **Load file…** in the editor pass a content source on as a file, with notes on how to set it up. A file never has login details; its address is optional, with placeholders for what may be private. A file from a newer version is loaded as far as possible, and the editor lists what was left out. The format is described in [docs/source-format.md](docs/source-format.md).
- Your own content sources: **Copy for an AI…** puts the format, the size of your display and a short sample of your API on the clipboard, so that any AI app can write such a file for you.

### Changed

- LibreHardwareMonitor: with three cards on a small upright display, the list of the drives gets the room the other cards do not need and can show one more drive.
- Your own content sources: **Show this list again** says that the list is now in the section twice, scrolls to the copy and can be undone.
- Your own content sources: the button that deletes a content source is red, and **Load sample** has an icon.
- App: the settings are now in the file `settings.json` in the data folder, with a backup of the version before, as in the Docker variant. Your settings are taken over at the first start; passwords and keys stay where they are. An older version that you start again shows the settings from before the update.
- App: an API of your own and its address are now saved together in one step.
- Your own content sources: one that a newer version of Glimmer saved is no longer lost when you go back to an older version (from this one on). It stays saved, is named below **Set up your own content source…** and can be deleted there.

### Fixed

- Your own content sources: the value of a condition is no longer lost when you pick another comparison after typing it.
- Your own content sources: a renamed value that you take off in the list on the left is named by its new name in the message.
- App: a setting that could not be saved is tried again with the next change, and the settings dialog says so until it worked.
- Docker: the button that deletes your own content source could be missing right after the source was saved for the first time.
- Docker: when `settings.json` was damaged and the next save failed as well, the good backup could be lost, and with it all settings.
- Docker: a `settings.json` that another program holds for a moment no longer counts as damaged. When it cannot be read at the start, its settings are kept with the first change instead of being replaced.
- Docker: when `settings.json` is missing, its backup is used. To start anew, delete both. A damaged file is kept as `settings.json.broken`.

## [0.21.0] - 2026-12-28

### Changed

- All content sources with a card: the app and the configuration page now show the same form. The configuration page also warns when a password or key would be sent unencrypted and ignores spaces around a pasted key; the app shows errors below the fields and saves what you typed when you press **Load**.
- Discord: a saved server or channel that is missing from the list stays selected as "Saved server" or "Saved channel" instead of being dropped in the app, and the configuration page also picks the server by itself when the bot is in only one. The app reads the list when its form is opened. Picking no server takes the card off the display.

### Fixed

- App: the content on the display could stop updating when you switched to another content source while a saved password or key was being removed.
- App: settings you had just changed could be lost when the app was ended abruptly. They are now on the disk about a second after the change.
- App: a content source without any content (a calendar card without calendars, for example) left the display black and said nothing. It now says what is missing and starts with the first calendar, feed or server you pick.
- App: switching away from a content source and quickly back while it was still starting could leave it selected but not running.
- App: the Content Source Switcher no longer stops at a source that cannot be started, with the old picture frozen on the display. It skips the source, as the Docker variant does, and the source before stays.
- App: a card whose password or key was just being saved could take the display back from a content source picked meanwhile.
- App: a brightness picked while the display was being reset after a lost connection was shown in the window but not sent to the display.
- App: a brightness picked while no display is connected is now saved.
- App: the log says when a webpage is answered with an error such as 404.
- Docker: the log names the fields of `settings.json` that are not valid and says when a picture has to be sent to the display again.
- Docker: the Content Source Switcher counts the time of a source from the moment its picture is on the display, so a slow transfer no longer shortens it.
- Docker: when the images of the gallery can no longer be read, a switch tries 10 of them instead of the whole folder.

### Security

- App: its pages are no longer loaded from `file://` but from an address of their own that only hands out the pages of the app, and packaged builds no longer give `file://` pages extra privileges. Your settings are taken over at the first start. If you go back to 0.20.0 or older, you find the settings as they were before the update.

## [0.20.0] - 2026-12-27

### Added

- **Your own content sources.** **Set up your own content source…** above the list of content sources makes one from any JSON or XML API. With its name it stands under **Your APIs** in the list, in the Content Source Switcher and in the tray menu, and **Edit content source…** changes or deletes it. Up to 8 of them, each with an address, a login, an interval and colours of its own, in the app and the Docker variant ([docs/sources.md](docs/sources.md#custom-api-card)).
- Custom API: **lists can do much more.** A list is now added with **+** like any value and shares its section with others. It is shown as a table, as tiles or as one number (count, largest, smallest, average, sum), with any attributes of its entries, conditions for which entries are shown, and an order. Objects with entries built alike and lists side by side count as lists too ([docs/sources.md](docs/sources.md#custom-api-card)).
- Custom API: a **regular expression** can take a part out of a text, also in lists and for the name of an entry.
- Custom API: a number that stands for "not known", such as `-1`, can be shown as "—".
- Custom API: intervals of 2 and 5 seconds, and numbers that the API gives in kilobytes, megabytes or gigabytes, also per second; their limits are typed in the same unit.

### Changed

- The texts of the app and of the configuration page were revised in all four languages: more natural wording, and the same terms everywhere.
- The entry **Custom API** is gone from the list: what you had set up is now one content source under **Your APIs**, with its colours, address and place in the rotation. Its heading is its name. The up to four cards inside it are now called sections. In the Docker variant `CUSTOMAPI_CONNECTION` belongs to this first content source.
- Custom API: saved list cards and counts are converted to the new lists and look as before. **Going back to 0.19.0 afterwards loses your own content sources.**
- Custom API: an API that answers, also with an error, is asked no more often than the chosen interval, and the `Retry-After` of "too many requests" is kept. A redirect, a missing login (401/403 without one) and the status of an error now have texts of their own, and 401/403 without a login no longer ends the requests.
- Custom API: an end you type for the axis of a graph is now exactly its end.
- Custom API, editor: it says so when a login would go over plain `http://` and when `1.000` is read as 1. Saving no longer waits for a sample that is still loading, and a number has its unit, factor and decimals again when its format is changed and changed back.

### Fixed

- Custom API: the sections use their room better. Short lists stand side by side instead of leaving entries out, sections get their height by what they can show, a first value is written larger where there is room, a yes or no stands beside its name, and larger text is used more often. When not everything fits, the division that leaves out the least is taken.
- Custom API: attributes of a list without room are now told on the card ("+1 column"); they were left out without a word.
- Custom API: the bar of a percentage in a list ends at 100 unless you type an end. The largest value filled it completely, also with 61%.
- Custom API: the tail of letters such as "g" was cut off in large values.
- Custom API: a table is only as wide as its own entries need. A short value no longer stands at the far edge of the card, away from its name; tables with bars keep the full width.
- Custom API: an answer without any of the picked values, such as an error message sent with status 200, was shown as "Live". It is now a failure with the card "Values not found".
- Custom API, editor: a number that cannot be used, such as `8x`, lost its mark when something else was changed, and the old number was saved. It now stays marked and is not saved over.
- Custom API, editor: after saving, another section was open when an empty one before it was dropped; taking the value off a list can be undone; and sections that are saved but cannot be shown no longer count as unsaved.
- Custom API, XML: a list with no or only one element no longer says "No list in the answer" or cannot be added as a list.
- Custom API: a graph no longer draws a vertical line for points from before an outage, and a graph added to a section shows a value at once.
- Custom API: a status dot stayed red when the expected text had several spaces, values such as `0x1F` or `5E3 W` were read as wrong numbers, long ids lost digits, and a damaged stored login said that the address points to Glimmer itself.
- Custom API, editor: wrong input is told where it is typed. A number that cannot be used gets a text and not only a red border, a condition without a value says that it has no effect, hours of 0 or less are refused, and bars of a list and graphs whose values all lie beyond a typed end say so. A list whose texts have different units, such as `900 MB` and `2 GB`, gets a hint when they are shown as numbers, and so do limits that count in another unit after the format was changed. Addresses such as `http//host` or `192.168.1`, which led to another device, are refused, and saving tells when sections without values were left out.
- Custom API, editor: the message after removing a value named it as it was called before a change of its name.
- Custom API, editor: the keyboard focus was lost when a value was moved to the first or last place.
- Custom API, editor: a limit, unit or other option typed just before another look was picked was lost without a word. The hint about `1.000` now also stands below conditions, and the info about a bar for one number of a list says what it really goes by.
- Custom API: a small answer with one long list beside many empty ones could end the app or the server for lack of memory. It is now refused as too large.
- Custom API: after "too many requests" with a long `Retry-After`, old values stayed "Live" for up to hours. They are now marked as outdated at once, and conditions that go by the time are still checked.
- Custom API: an empty list in place of an object, or empty lists beside a number, said "Values not found" instead of "No entries". A bar of an attribute without room is no longer drawn.
- Custom API: sorting long lists by a text and planning cards with several lists take a fraction of the time.
- Custom API: a very large setup of 0.19.0 could be dropped when it was converted.
- Custom API, editor: of a list with more than 100 entries it counted only the first 100 and did not say so. It now names the true length and says which counts are of the sample alone.
- Docker variant, Custom API: when a new address could not be saved, the new sections were saved all the same.

## [0.19.0] - 2026-12-25

### Added

- Docker variant: the configuration page is protected by a **PIN** of 4 to 8 digits. **After the update the page asks you to set it up**: open it, enter the code that the display shows (it is also in the log of the container) and choose a PIN. Settings and keys stay, and the display goes on as before. The PIN can be changed in the settings; a forgotten one is reset by deleting a file ([docs/docker.md](docs/docker.md#the-pin)).
- New content source **Custom API**, in the app and the Docker variant: any values of a JSON or XML API on up to four cards. An editor loads a sample, lists its values with their types and lets you pick, name and arrange them as figures, bars, graphs, dots, texts, times or lists ([docs/sources.md](docs/sources.md#custom-api-card)).

### Changed

- Docker variant: `/healthz` answers with the status only, no longer with the version, the uptime and the state of the display. Programs that read `/api/` need a session now.

### Fixed

- Windows app: the shortcuts on the desktop and in the start menu have their icon again. It was missing since 0.18.0.
- Windows app: showing a card or a webpage again that had not changed left the preview black until something on it changed.
- The Windows app no longer takes answers of the content sources from Chromium's cache, which could show old values as current, and no longer keeps cookies for them.

## [0.18.0] - 2026-12-25

### Added

- New content source **Calendar**, in the app and the Docker variant: the next events of up to eight calendars together, from ICS addresses (Google Calendar, Nextcloud, Outlook and others) and imported ICS files such as the waste collection calendar of your town. Repeating events, whole days and time zones are understood. The addresses and files are stored encrypted ([docs/sources.md](docs/sources.md#calendar-card)).
- New content source **Uptime Kuma**, in the app and the Docker variant: the monitors of a status page with their state, uptime, response time and latest checks, problems first. No login or API key is needed; the steps to create the status page are behind the "i" of the address field ([docs/sources.md](docs/sources.md#uptime-kuma-card)).
- New content source **AdGuard Home**, in the app and the Docker variant: DNS queries, what the filters blocked, threats, adult websites, the queries over time, the top lists and whether protection is on. It needs the address of your AdGuard Home, and a login only if yours has one ([docs/sources.md](docs/sources.md#adguard-home-card)).
- Many more displays, in the app and the Docker variant: UsbPCMonitor 5" and 7", XuanFang 3.5" (Rev. B), Turing 2.1", 2.8", 5" and 8.8" with a serial port (Rev. C), Kipye 3.5" (Rev. D), WeAct 3.5" and the Turing/TURZX displays with a plain USB connection from 2.1" to 14.5". All of them are **experimental**: they were tested with simulated devices only. The README lists every model, the ones that are not supported, and when Windows needs its own WinUSB driver.
- Settings: the display model, for displays that cannot be told apart. By default it is detected.
- The brightness setting is locked, with the reason, when the display cannot be dimmed.
- The cards, the preview and the window fit square, tall and wide displays.
- Docker variant: the page shows the last transfers to the display as a chart, can highlight the changed regions in the preview, and names the speed and the connection, like the Windows app.
- Docker variant: the webpage can be set up from the configuration page (**Set up page**): log in, close a cookie banner and scroll, as in the Windows app. The page has no login, so everybody who reaches it can do that too; read [the security notes](docs/docker.md#security).
- Docker variant: the update check of the Windows app. It is **on by default** and asks GitHub once a day; the settings turn it off.
- Docker variant: a problem report, copied or saved as a file.
- Docker variant: `DISPLAY_PATH=auto` also finds displays without a serial port and wakes up displays that sleep.

### Changed

- The cards use the room of large displays (from 7" on) for more content: history graphs with three or four sensor cards, more days and hours in the weather, longer lists for RSS, Discord, Steam, Pi-hole and OpenRouter, and the temperature of every disk for Unraid. Cards side by side line up: titles, figures, bars and graphs start at the same height. The 3.5" looks as before.
- The connection area asks for the display instead of a COM port.

### Fixed

- Docker variant: another orientation or display model no longer cuts off the picture that is being sent. The display could take the next commands for pixels.
- A Rev. B display, which has the same USB IDs but another protocol, is no longer taken for a Rev. A display.
- Docker variant: a webpage that cannot be loaded, for example because the network is not up yet when the container starts, is tried again by itself, and the page says so. Before, the clock stayed on the display until somebody pressed **Load**.

## [0.17.0] - 2026-12-24

### Added

- Settings, in the app and on the configuration page of the Docker variant: a button against image retention. The display alternates between white and black for one minute, with a countdown, and then shows the content again.
- The log file names the version at every start of the app, says when an outage ended and gives the technical cause of a failed request.
- Webpage: a page that cannot be loaded, for example because the network is not up yet after the login, is tried again by itself, and the window says so.
- The connection badge tells apart a port that is in use and a display that does not respond, and shows when the app connects again by itself.
- Unraid and Pi-hole: the card says when the certificate of the server is not trusted.
- Docker variant: `LOG_LEVEL=notice`, a message for a missing permission on the display, and the reason of a failed health check in `docker inspect`.

### Changed

- The problem report counts repeated lines, so that the first cause of a long outage stays in it, and also reads the older log file.
- Docker variant: Node 26 and Chromium 161 (Playwright 1.66.1).
- Configuration page: a tab in the background no longer loads the preview.
- Docker variant: an unchanged webpage on the display costs less CPU time.
- Configuration page: a new user name for LibreHardwareMonitor needs the password as well. Before, it was dropped without a word.
- The portable exe starts in about 2 instead of 5 seconds (the first start takes longer). The download is about 48 MB larger.
- A card appears on the display as soon as it is ready, about one second earlier. While a source is still waiting for its first data, the display keeps the old picture for up to 5 seconds instead of showing an empty card.
- Image gallery: large photos need far less memory and computing time.

### Fixed

- RSS: the pages turn again while the colour cycle runs, and the colour cycle no longer saves the settings all the time.
- The clock no longer skips a second now and then.
- The display no longer gets its first picture twice when the app starts.
- Image gallery: no black picture before the first image, and turning the display or a new connection keeps the shown image.
- The log of a long connection problem no longer grows with every attempt.
- A stored key that cannot be read, a failed request on the server and many other failures were not logged at all.
- A page or card that crashes repeatedly is loaded again instead of staying frozen, and a single failed frame no longer stops the display.
- If the app cannot start, it says so and exits instead of running on without a window.
- A start-up file that cannot be read for a moment no longer resets other choices, such as a disabled update check.
- Weather: a failed place search is explained in the language of the app.
- The image gallery says when a folder is empty or none of its images can be read, and the settings dialog says when a change could not be saved.
- Docker variant: the container restarts when Chromium dies. Before, the display kept its old picture and the health check stayed fine.
- Docker variant: the rotation goes on after a source that cannot be started instead of trying the same one again and again.
- Configuration page: an error of the server is no longer shown as a refused request.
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

- File paths, which contain the Windows user name, are masked in every line of the log file.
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
