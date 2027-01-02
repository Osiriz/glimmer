# Using Glimmer

The Windows app in daily use: tray, connection, settings and stored data. What each content source needs is in [sources.md](sources.md), the Docker variant is described in [docker.md](docker.md).

## Tray, autostart and window

- The tray menu offers a shortcut for every content source that is set up, **Show window**, **Start with Windows** (on/off) and **Quit**.
- Closing the window sends it to the tray; the display keeps running. Only **Quit** in the tray menu ends the app.
- **Start with Windows** registers the app as a login item. When it starts at login and the settings are complete, it stays hidden in the tray. On the first run
  (no saved settings) the window opens for setup. Autostart works reliably for packaged builds; in development the app path is passed as an argument.
- Only one instance runs at a time. A second start just focuses the running window, so quit the tray instance before running `npm start` again.

## Connection and reconnect

- Displays that were allowed once are detected automatically. Connecting starts the selected content source.
- **Settings › Display › Model** is only needed when the picture is wrong or missing: some models have the same USB identity. A model that does not fit the connected display is ignored.
- If the USB cable is unplugged or the device re-enumerates, the app notices through the Web Serial `disconnect` event or a failed transfer and reconnects
  with exponential backoff (1 s, 2 s, 4 s, up to 15 s, with jitter). Reconnects use already granted ports only; the chooser dialog appears only when you click **Connect**.
- **Disconnect** and **Quit** turn the display's screen off, **Connect** turns it on again.
- A deliberate disconnect or **Quit** cancels the reconnect. Windows sleep releases the serial session and resume restores it.

## Info buttons

Fields that need an explanation (for example the Steam Web API key, the Unraid API key, or the LibreHardwareMonitor host and login) have an **i** button behind their label. It opens a short text that floats at the button (it takes no room in the form) and says
where to find the value and where it is in the menu of the other program. A click elsewhere or Esc closes it, and only one text is open at a time. Links in these texts (the LibreHardwareMonitor repository, the Steam Web API key page and documentation) open in your browser; the app opens only those few addresses.

## Report a problem

The flag button in the top bar copies a **problem report** to the clipboard. A small panel says that it worked and offers **Create issue on GitHub**, which opens the issue form in your browser; paste the report there with Ctrl+V. The issue is public, so read the report before you send it. Without a GitHub account you can paste it wherever you ask for help. The app sends the report nowhere itself; what it holds and what opening the form sends is in [privacy.md](privacy.md#the-problem-report).
In the Docker variant on a plain `http://` address a browser may refuse to copy; the page then saves the report as a file, which you attach to the issue. The version is also shown at the bottom of the settings dialog.

## Round displays

On a round display every card shows a view made for the circle; you do not have to set anything, and the preview is round as well. Websites and the pictures of the image gallery lose their corners.

- **LibreHardwareMonitor and Beszel** have a fixed layout there, so the choice and order of their cards is locked while a round display is connected. What you saved stays for other displays. For LibreHardwareMonitor, choosing only the CPU or only the GPU card shows that one alone.
- **Your own APIs** show one section, which you pick under **Section on the round display** (offered while a round display is connected and the source has more than one section). A very full section is written smaller, and what has no room is counted.
- **Steam** shows the friends who are online, not your own profile.

## Display settings

- **Language:** the first entry of the settings dialog: _System language_ (default, the language of Windows), _English_, _Deutsch_, _Français_ or _Español_. Any other system language shows English. The window reloads when you change it. The cards on the display are English for now. The Windows installer follows the language of Windows as well. Details: [docs/i18n.md](i18n.md).
- **Check for updates automatically** (default on): the app asks GitHub once a day for the newest version ([what is sent](privacy.md#the-update-check)). A newer one appears as a button in the top bar and at the top of the tray menu; both open the release page in the browser. Nothing is installed by itself. **Check now** is next to the version at the bottom of the dialog.
- **Brightness:** default 15 %, hard limit **60 %** (overheating protection).
- **LED brightness:** only with a display that has LEDs on its back (XuanFang 3.5" "flagship"): they take the primary color of the app; default 50 %, 0 % turns them off. The Docker page has it too.
- **Orientation:** Portrait, Landscape and both flipped variants. The preview follows the active orientation.
- **Settings dialog** (gear icon, top right). At the top, separated by a line from the technical options:
  - _Content Source Switcher_ (default off): rotates through the content sources you pick. _Switch every_ offers 1 minute (default), 2, 5 and 10 minutes. Drag sources from the list of all content sources into the
    _Rotation_ box and reorder them there (or press a source to add it, Alt + arrow keys to reorder, Delete or × to remove); the display follows that order and wraps around.
    Sources that are not set up yet are skipped, and with fewer than two usable sources nothing rotates. Nothing is switched while no display is connected or while the dialog or the editor of the Custom API is open. The interval counts from the moment the
    new content is on the display (the frame transfer can take a while), and a manual switch restarts the countdown. Steam, OpenRouter and the weather keep their last answer while another source is shown, so rotating never
    asks their services more often than the normal permanent mode (OpenRouter 5 minutes, Steam 2 minutes, weather 30 minutes, RSS feeds 5 minutes, calendars 15 minutes). Discord keeps its live connection open for 10 minutes after the card was left, so coming back
    shows the card at once and costs no new login. Every content source of your own keeps its last answer and its graphs and asks no more often than its interval. Unraid, Pi-hole, AdGuard Home, Uptime Kuma, Beszel and LibreHardwareMonitor ask your own machines and simply start again (Pi-hole logs in again, which is cheap). The Media Player keeps listening to Windows for 10 minutes after the card was left, which keeps the running time of the track right.
  - _Reduce image retention_ (below the brightness; the Docker page has it too; only with a connected display): bright areas that stay in the same place for a long time can leave a faint shadow, which usually fades by itself. The button fills the whole display with white and black in turn for one minute, which may speed that up. It shows a countdown and ends the run early when it is clicked again; then the content comes back.
  - _App colors_: two sliders (primary and secondary color) recolor the window. _Use Windows colors_ takes the accent color of Windows instead (the sliders are locked and show the colors in use; unticking brings your own colors back, and the window follows a change in the Windows settings at once). Only the hue of the accent is used, the secondary color is derived from it; a grey accent has no hue, so the default colors are used. _Restore default colors_ switches the option off and resets both sliders.
  - _Color cycle_ (the switch above the sliders; the Docker page has it too): the primary color moves one step along the slider every second, so a round through all 256 colors takes 256 seconds, and the secondary color is always the complementary one. The sliders are locked and show the colors in use, and the cards that use the app colors follow along (so the display is redrawn all the time). It replaces the Windows colors; unticking it or _Restore default colors_ brings your own colors back.
  - _Dark mode_ (own section below _Colors_; the Docker page has it too): while it is active, every picture on the display is turned into shades of grey and bright areas are dimmed a little (white becomes about 78 %), against burn-in of the panel and to make the display less conspicuous at night. Switch it on and set _From_ and _Until_ (local time of the PC; on Docker the time zone of the server): 00:00 to 00:00 means all day, an end before the start runs past midnight (22:00 to 06:00). It applies to all content sources and cannot be overridden in their settings. The preview in the app shows it only approximately.
  - The Clock, LibreHardwareMonitor, RSS, Calendar, Uptime Kuma, Beszel and Custom API forms have a _Use the app color(s)_ checkbox (on by default): the card follows the app colors; untick it to choose its own color (the last own color comes back).
- All settings are saved at once and restored on the next start.

## Settings and stored data

| What                           | Where                                                                                                                                                                          |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| App settings                   | `userData/settings.json` (validated on load, per-field fallbacks); `settings.json.bak` is the version before and is used when the file is missing or damaged                   |
| Steam API key                  | `userData/steam-key.bin` (OS-encrypted via Electron `safeStorage`; DPAPI on Windows)                                                                                           |
| Addresses of saved credentials | `userData/pihole-origin.txt`, `adguardhome-origin.txt`, `unraid-origin.txt`, `lhm-origin.txt`: the address each one may be sent to (plain text)                                |
| OpenRouter management key      | `userData/openrouter-key.bin` (same protection)                                                                                                                                |
| OpenRouter monthly budget      | In the app settings, not a secret; the key is never stored with it                                                                                                             |
| Unraid API key                 | `userData/unraid-key.bin` (same protection)                                                                                                                                    |
| Unraid server address          | In the app settings, not a secret; the key is never stored with it                                                                                                             |
| Weather place                  | In the app settings (name, region/country, coordinates, time zone), not a secret                                                                                               |
| Weather forecast               | Only in memory (last good answer), never written to disk                                                                                                                       |
| LibreHardwareMonitor login     | `userData/lhm-login.bin` (same protection; only if you enter one)                                                                                                              |
| LibreHardwareMonitor settings  | In the app settings (host, port, colour, theme, cards, loaded once), not a secret                                                                                              |
| RSS feed addresses and colours | In the app settings (up to 8 addresses, colour, theme, page change), not encrypted; the feed content only in memory                                                            |
| Calendar addresses and files   | `userData/calendar-<id>.bin`, one per calendar (same protection); deleted when you remove the calendar                                                                         |
| Calendar names and colours     | In the app settings (id, kind and name of up to 8 calendars, colour, theme); the events only in memory                                                                         |
| Discord bot token              | `userData/discord-token.bin` (same protection)                                                                                                                                 |
| Discord server and channel     | In the app settings (the two IDs only), not a secret; members and messages only in memory                                                                                      |
| Pi-hole password               | `userData/pihole-password.bin` (same protection)                                                                                                                               |
| Pi-hole address                | In the app settings, not a secret; the password is never stored with it                                                                                                        |
| AdGuard Home login             | `userData/adguardhome-login.bin` (same protection; only if you enter one)                                                                                                      |
| AdGuard Home address           | In the app settings, not a secret; the login is never stored with it                                                                                                           |
| Uptime Kuma address, colours   | In the app settings, not a secret; the names and checks of the monitors only in memory                                                                                         |
| Beszel login                   | `userData/beszel-login.bin` (same protection); `beszel-origin.txt` next to it names the hub it belongs to                                                                      |
| Beszel address, server, cards  | In the app settings, not a secret; the login is never stored with it, the values only in memory                                                                                |
| Own APIs: address and login    | `userData/customapi-connection.bin` and `customapi-<id>.bin` (same protection), one record per API                                                                             |
| Own APIs: contents, colours    | In the app settings (names, paths of the values, the texts that entries are found by or compared with, and how they are shown), not encrypted; all other values only in memory |
| Language                       | `userData/startup.json` (`language`, with the software-rendering choice, the update check and whether older settings were taken over)                                          |
| Trusted gallery folder         | `userData/gallery.json`                                                                                                                                                        |
| Log file                       | `%APPDATA%\Glimmer\logs\Glimmer.log`, rotates at 5 MB to `<file>.1`                                                                                                            |

The portable build keeps all of this (including the log, as `GlimmerData\logs\Glimmer.log`) in a `GlimmerData` folder next to the EXE instead of `%APPDATA%\Glimmer`; see [the portable version](#the-portable-version).

If OS encryption is unavailable, secrets are **not** stored at all (no plain-text fallback). Use **Remove saved key / token / login** to delete them.

## The portable version

The portable EXE stores its data (settings, saved keys, gallery folder, logs, website logins) in `GlimmerData` next to the EXE, not in `%APPDATA%\Glimmer`. If the EXE's folder is not writable, the normal data folder is used. Earlier data is not moved automatically: copy the contents of `%APPDATA%\Glimmer` into `GlimmerData` while the app is closed (saved keys only work for the same Windows account; otherwise enter them again). Autostart registers the portable EXE itself.
