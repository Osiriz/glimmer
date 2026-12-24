# Troubleshooting and known limitations

Problems of the Docker variant are in [docker.md](docker.md).

## Troubleshooting

| Symptom                                                                           | Fix                                                                                                                                                                        |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Port dropdown says no granted Turing port                                         | Click **Connect** once and choose the display in the dialog                                                                                                                |
| The badge says the port is unavailable                                            | Another program holds the port (the Python project, a serial monitor): close it. The app tries again by itself                                                             |
| The badge says the display does not respond                                       | Unplug the display briefly and plug it in again. The app tries again by itself                                                                                             |
| "The webpage could not be loaded" below the address                               | Check the address and the network. The app tries again after 15 s, later every 5 min at most; **Load** tries at once                                                       |
| `npm start` seems to do nothing                                                   | An instance is still running in the tray; use **Quit** in the tray menu first                                                                                              |
| Display shows a shifted or broken image                                           | Unplug and replug the USB cable; the app reconnects automatically. If it repeats, run `scripts/cdp-hwtest.mjs` ([testing.md](testing.md))                                  |
| Webpage or card mode shows black after the PC woke up                             | The app re-primes capture after display changes and on resume; if it persists, click **Sync**                                                                              |
| Steam card says "SteamID not found" or shows no games                             | Check the SteamID64 and make sure the profile (and game details) are public                                                                                                |
| Unraid card says the key is invalid                                               | Create a key with the VIEWER role on the server and save it again; polling resumes after a valid key is saved                                                              |
| Unraid card cannot reach the server                                               | Check the address and port, that the server is up and that an `https://` certificate is trusted by Windows                                                                 |
| Weather card shows "No connection" or does not load                               | Check the internet connection (the card needs `api.open-meteo.com`)                                                                                                        |
| Weather search finds nothing or fails                                             | Use at least 2 characters and try the English or local spelling; the search needs `geocoding-api.open-meteo.com` and an internet connection                                |
| LHM card keeps saying "Waiting for LibreHardwareMonitor API..."                   | Start LibreHardwareMonitor, turn on Options › Remote Web Server › Run and check host and port (default `localhost`, `8085`); for another PC allow the port in its firewall |
| LHM card says "Login required" or "Login rejected"                                | Enter the user name and password set under Options › Remote Web Server › Authentication in LHM and click **Load**                                                          |
| RSS: "Add" says the address is not a feed                                         | Use the address of the feed itself (often `feed`, `rss` or `atom.xml`), not of the web page; a browser should show XML or offer to subscribe                               |
| RSS card shows fewer entries than a feed has                                      | Expected: only the 9 newest entries of all feeds are shown, 3 per page                                                                                                     |
| Discord card says "Intents not enabled"                                           | Turn on Presence Intent and Server Members Intent (and Message Content Intent with a channel) on the Bot page of the Developer Portal, then click **Load**                 |
| Developer Portal: "Private applications cannot have a default authorization link" | Installation tab › Install Link › **None**; invite the bot with the OAuth2 URL Generator                                                                                   |
| Discord card says "Bot is not on this server"                                     | Invite the bot again (OAuth2 › URL Generator, scope **bot**) and click **Reload**, or pick another server                                                                  |
| Discord card shows no newest message                                              | Give the bot **View Channels** and **Read Message History** in that channel and turn on Message Content Intent; or pick another channel                                    |
| OpenRouter card says "Management key needed"                                      | A normal API key cannot read usage statistics; create a management key under Settings › Management Keys and save it again                                                  |
| OpenRouter card says "Key rejected"                                               | The key was deleted, expired or mistyped; paste it again and click **Load**                                                                                                |
| Pi-hole card says "Password rejected"                                             | Enter the web interface password or an app password and click **Load**; with two-factor login an app password is needed                                                    |
| Pi-hole card says "Too many sessions"                                             | Pi-hole v6 limits open sessions; close old ones under Settings › Web interface / API (Active sessions) or wait, the card tries again after a minute                        |
| Pi-hole card cannot reach the server                                              | Check the address (Pi-hole v6 needed: the old `admin/api.php` is not supported) and that the Pi-hole answers from this PC                                                  |
| Media Player card says "Nothing playing" although music plays                     | The app does not report to the Windows media controls (check whether the volume overlay shows the track); a paused track of another app is not shown while one plays       |
| Media Player shows the wrong running time after the app started                   | Expected for a track that was already playing: it is right again after the next pause, seek or track                                                                       |
| LHM card says "Unexpected answer"                                                 | Something else answers on that port; check the port in LHM's Remote Web Server options                                                                                     |
| Large changes feel slow                                                           | Expected: a full frame takes about 2 s. Small changes are sent as regions and take a fraction of that                                                                      |

Logs: `%APPDATA%\Glimmer\logs\Glimmer.log` (portable build: `GlimmerData\logs\Glimmer.log` next to the EXE). It names the version at every start, says when an outage began and ended, and gives a technical cause such as `ERR_NAME_NOT_RESOLVED`.

## Known limitations

- Tested with one panel only: Turing 3.5" Rev. A (320×480 portrait / 480×320 landscape). The UsbPCMonitor 5" and 7" use the same protocol and should work, but were not tested on real hardware. Rev. B panels share the USB VID/PID (`0x1a86:0x5722`) but use another protocol; they are recognised by their serial number and refused.
- Windows is the only tested platform for the app; the installer is unsigned. The Docker variant was tested on one Debian-based host only, and it has no Media Player (it needs the media sessions of Windows).
- Web Serial needs one user gesture for the first connection.
- The Unraid source is built for a server in the LAN. Self-signed certificates are not accepted and remote access beyond a reachable, validly certified origin is not implemented (a possible future opt-in).
  It needs the Unraid GraphQL API (built in from Unraid 7.2, earlier versions need the Unraid API plugin).
- The Weather source needs an internet connection and uses the free Open-Meteo API (non-commercial use, check its terms). The forecast is only as exact as the coordinates (rounded to about 1 km).
  The search shows at most 10 results and has no search-as-you-type; places that share a name are told apart by region and country only. Units, language and the 24 h clock are fixed.
- The RSS source reads RSS 2.0, RSS 1.0 and Atom only (no JSON Feed), shows plain text without images, and sorts by the dates the feeds give (a feed with wrong dates sorts wrongly). Feeds behind a login or a paywall are not supported.
- The Discord source needs your own bot on the server (you need Manage Server to invite it) and shows one server at a time; Discord gives apps no friends list and no direct messages. Members of servers with more than
  250 members are listed once Discord sent their names (a moment after the start). Voice channels show at most 3 channels with 6 avatars each, the people list at most 10 rows. Messages in threads and forum posts are not shown.
- The Media Player source needs Windows 10 version 1809 or newer and an app that reports to the Windows media controls (not every player does). It shows one session at a time, has no controls (no play/pause from the display),
  and the cover is whatever the player hands to Windows (some give none, some a very small one).
- The OpenRouter source needs a management key and shows the figures OpenRouter's statistics API gives (UTC months and days, the four models with the highest spend, no latency); a budget is only what you enter.
- The Pi-hole source needs Pi-hole v6 (its REST API), the web interface password or an app password, and a reachable address; self-signed `https://` certificates are not accepted (use plain http on the LAN). It shows the rolling
  last 24 hours only, the top 3 of each list and no controls (it cannot enable or disable blocking). If the app is closed while the card is shown, the session ends by itself after Pi-hole's timeout (30 minutes).
- The LibreHardwareMonitor source needs LHM running with its web server on; it reads only what LHM reports (sensor names differ between hardware and LHM versions, so some values can stay empty).
  The web server has no `https` of its own (only through a reverse proxy at the root path, with a trusted certificate), drives have no letters, and only the drives that fit on the card are shown. Units are fixed (°C, GHz, W, GB).
