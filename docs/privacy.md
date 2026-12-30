# Security and privacy

What the Windows app protects, what each source sends and where. Security of the Docker variant: [docker.md](docker.md#security). How to report a vulnerability: [SECURITY.md](../SECURITY.md).

- Renderers are sandboxed with context isolation and no Node integration; every HTML page has a strict Content Security Policy.
- Every IPC channel validates its arguments with Zod and checks the sender (window and frame URL). Template pages can only report that they painted.
- Permissions: only Web Serial, and WebUSB for the devices of two display manufacturers and WebHID for four exact USB IDs (`0416:5302`, `264a:2347`, `2516:023a`, `1d6b:0103`), for the main window. The AIGO ID belongs to other devices too; its product name is checked again before anything is sent. The website and template views deny everything; the template view also blocks all network requests and navigation.
- The RSS feed addresses you add are re-validated in the main process (http/https only, no credentials in the address) and checked before they are saved. Feed servers see your IP address and the app's name (`Glimmer`) every 5 minutes,
  and a feed address can carry a private token: addresses are kept in the app settings (not encrypted) and are never logged. Feed content is third-party data: it is stripped of markup in the main process, entities are never expanded beyond the standard ones, and the card writes it as text only.
- The calendar addresses you add are only asked by the main process (http/https only, no credentials in the address), once when you add them, then every 15 minutes while the card is active (sooner after a failure); their servers see your IP address and the app's name. Such an address often opens a whole private calendar, so
  addresses and imported files are stored like passwords: encrypted by the OS, one file per calendar, never shown again and never logged. Imported files never leave your PC. **With a plain `http://` address the events travel unencrypted.** Titles, places and names of calendars are third-party data: the card writes them as text only.
- The Discord bot token is only sent to `discord.com` (REST, in a header, redirects refused) and to Discord's gateway (in the login message), both over TLS. The bot sees what its permissions on your server allow;
  with **View Channels** and **Read Message History** only, a leaked token can read that server but not write to it. Delete the token in the Developer Portal (**Reset Token**) if it leaks. Avatars are only loaded from `cdn.discordapp.com`.
- The OpenRouter management key is only sent to `openrouter.ai` (in a header, redirects refused). A management key can read your usage and credits and manage keys of your account but cannot make model requests; use a read-only key with an expiry date if OpenRouter offers it, and delete it on openrouter.ai if it leaks.
- The Pi-hole password is only sent to the address you entered (`POST /api/auth`, plain http on a LAN is the usual setup; redirects are refused). The session id is kept in memory only and ended when the card is left.
  Use an app password so that the main password never has to be stored; it can be revoked in Pi-hole.
- The AdGuard Home login (optional) is only sent to the address you entered, with every request in an `Authorization` header; redirects are refused. AdGuard Home has no app passwords or read-only users: **the login can change its settings, and with a plain `http://` address it travels unencrypted over your network.** The app only reads.
- Uptime Kuma: only the status page at the address you entered is asked (read-only, no login, redirects are refused). The names of the monitors and their last checks are shown and kept in memory; the addresses of the monitored services, which a status page can contain, are dropped on receipt. Neither they nor the names are ever logged.
- Beszel: only the hub at the address you entered is asked (read-only apart from the login, redirects are refused). The email and the password are stored encrypted and go only to that address; the token the hub gives in return is kept in memory. The names of the servers and containers and all values are shown and kept in memory, never logged. The address and the internal id of the picked server are in the settings.
- Custom API: each content source of your own asks only the address you entered for it (`GET`, redirects are refused), and only that address gets the login of that source. **With a plain `http://` address both travel unencrypted over your network.** The address can hold a key and is stored together with the login, encrypted by the OS, in a file per content source that is deleted with the card, never shown again. What the cards show (their names, the paths of the values, and the values an entry of a list is found by or a text is compared with) is in the app settings, not encrypted; all other values are kept in memory only. Neither the address nor names or values are ever logged. The answer is third-party data: the card writes it as text only and loads nothing from it.
- Custom API, files: **Save as…** writes a readable file that never has a user name, a password, a header value, a token or a value of the API. An address is only in it when you type it for the file, with placeholders for what may be private, but a short key in the path can stay unnoticed: the editor shows the exact text. Names and the values an entry or a text is compared with are in it. A loaded file is checked in full, asks for nothing by itself and is shown as text only; its regular expressions run with a time limit.
- Custom API, **Copy for an AI…**: puts a text with a shortened sample of the API on the clipboard, after you have seen it. Glimmer sends it nowhere; the AI you paste it into gets those values. Likely keys and private addresses are hidden, but not everything private can be recognized.
- The Media Player listens to the media sessions of Windows in a worker thread and needs no network. The native library (prebuilt N-API binaries, MIT) runs with the rights of the app; it only reads what Windows shows on the volume overlay.
  Cover images are checked by their first bytes (JPEG, PNG, GIF, WebP, BMP) and size-limited before they reach the card page.
- The app settings are plain text in `settings.json` in the data folder, with the version before in `settings.json.bak`: what is removed from the settings is still in the backup until the next change. After a file that was damaged or replaced there can also be a `settings.json.broken` or `settings.json.replaced`, which can be deleted. Passwords, keys and logins you enter in their own fields are in none of them; the address of a webpage or an RSS feed is, with a key when it has one.
- Secrets live only in the main process, encrypted by the OS, and are never logged. Logs contain error kinds, HTTP statuses and technical cause codes (such as `ERR_CERT_AUTHORITY_INVALID`), never URLs, tokens, values or names.
- The Unraid address you type is re-validated in the main process (http/https only, no credentials, origin only, fixed `/graphql` path), redirects are refused and the response size and time are limited.
  **With a plain `http://` address the API key travels unencrypted over your network.** Use `https://` with a trusted certificate if the network is not fully yours; a read-only VIEWER key limits the damage of a leaked key.
- The Weather source sends your coordinates, **rounded to 2 decimals (about 1 km)**, and your IP address to `api.open-meteo.com` with every refresh (every 30 minutes), and the **search term you type** (plus your IP address) to
  `geocoding-api.open-meteo.com` whenever you press **Search**. There is no key and no account. The picked place is kept in the app settings on your PC, re-validated in the main process, and neither the search term nor the coordinates are ever logged.
- The LibreHardwareMonitor host and port are re-validated in the main process (host name or IP only, no path or credentials, fixed `/data.json` path), redirects are refused and the response size and time are limited.
  LHM's web server speaks plain `http` only: **a login to another PC travels unencrypted over your network**, and anyone in the network can read the sensor data of a server without login. Prefer `localhost`,
  or put an HTTPS reverse proxy in front of LHM and enter its `https://` address.
- The gallery is limited to the folder you confirmed; UNC paths are refused.
- Dependencies: no runtime dependencies besides `zod` and `@coooookies/windows-smtc-monitor` (Media Player); `npm audit --omit=dev` runs in CI.

## The problem report

The flag button makes a text for a public issue, in both variants. It holds: the versions of Glimmer and of what it runs on, the system, the active content, the display (protocol, size, USB vendor and product ID, what it can do), the display settings, the state and history of the connection, counts of the pictures sent, the USB IDs of devices that were looked at, and the end of the log (200 lines at most).

The names of your cards and sources are not logged. Serial numbers of your devices, host names, addresses, user names and paths are masked in the log as far as Glimmer recognises them; a text that another program or server wrote into an error can still hold one. It goes to the clipboard (or, on the Docker page, into a file); nothing is sent. **Read it before you post it.**

**Create issue on GitHub** opens `github.com/Osiriz/glimmer/issues/new` in your browser. The address carries the variant (Windows app or Docker) and the name of the display (protocol, size, USB IDs), so both reach GitHub when the page opens, before you send anything. The report itself is not in the address.

## The update check

The Windows app and the Docker variant contact only the services you set up as a content source, with **one exception that is on by default**: they ask GitHub whether there is a newer version.

- **When:** about 30 seconds after the start, then once a day; after a check without an answer again after an hour. **Check now** in the settings asks at once.
- **What is sent:** `GET https://api.github.com/repos/Osiriz/glimmer/releases/latest`. GitHub sees your IP address and the app's name (`Glimmer`), not your version, your settings or an identifier.
- **What comes back:** only the version number is used. Nothing is downloaded or installed; the hint opens the release page in your browser when you click it.
- **Turn it off:** settings (gear icon) › **Check for updates automatically**. Then the app only asks when you click **Check now**.

The Docker variant does the same from the container. There, **Check now** asks GitHub at most once a minute, however many browsers ask.
