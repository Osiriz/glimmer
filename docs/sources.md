# Content sources

What each source shows, how it is set up and what it asks for. Pick one under **Content source**; the tray menu offers the same choices.
The Docker variant offers all of them except the Media Player, on its configuration page.

## Clock

The default content: the time of this PC with seconds, the date, the calendar week, a seconds bar, the share of the day and of the year that has passed, the UTC time and the Unix time.
Nothing has to be set up and nothing leaves this PC. Two colour sliders (_Primary color_, _Secondary color_) tint the design: the primary color the seconds, their bar and the year progress, the secondary color the day progress;
both also give the two soft glows in the background. Portrait and landscape have their own layout. The display changes once per second (the seconds, their bar and the Unix time).

The former **test pattern** (pixel grid, coordinate labels, colour swatches, a clock) is no longer offered in the dropdown, the tray menu or the switcher. Its code stays: in a dev build
`window.__turing.showTestPattern()` switches to it, and the hardware test (`scripts/cdp-hwtest.mjs`) does that by itself. A saved test pattern starts the clock after the update.

## Webpage

Enter an `http://` or `https://` URL and click **Load**. The page is rendered exactly at the display's size, so a page that adapts to
small screens shows its mobile layout. Its content is captured about once per second and sent to the display; the preview shows the
same picture.

To log in or close a cookie banner, click **Set up page**. The page opens in a window where it is laid out at the display's size, exactly
as on the display, and you can use it as usual. The window is at most as large as your screen and you can make it smaller: it then
scrolls the page like a picture in a frame (the page itself scrolls as usual, too). Close the window when you are done; the display then loads the page again with your login, scrolled to where you left it (also after a restart; another address starts at the top). Logins that open a popup ("Sign in
with ...") are not supported, and what a page keeps only until its tab is closed does not carry over.

In the Docker variant **Set up page** puts the webpage on the display and shows it as a picture in the configuration page: click, scroll and type in it. It is the page on the display, so everybody who sees the display sees what you do. Choose from a
selection list with the arrow keys, as the opened list is not visible. Logins that open a popup are not supported here either. Read
[what this means for the login](docker.md#security) first.

- The page uses its own session partition (`persist:turing-screen-website`), so logins survive restarts. All permissions (camera, serial, devices, ...) are denied there.
- Navigation and redirects are limited to http/https; URLs with embedded credentials are rejected.

## Image gallery

Click **Choose folder…** and pick a folder. JPG, PNG, GIF, BMP and WebP files are shown in natural sort order. Choose the interval (10–120 s in steps of 10 s, default 30 s).
**Fill the screen (crop overflowing edges)** switches between `cover` and `contain` (letterboxed).

The main process lists the folder and reads single images as data URLs, restricted to the folder you confirmed (path-prefix check after resolving symlinks; images up to 50 MB).
The next image is preloaded to avoid a black frame while switching. A file that cannot be read is skipped.

## Steam profile card

Shows name, avatar, online status or current game, level with XP progress, playtime of the last 2 weeks, number of games, **friends online** (current game first)
and the most played game with its cover.

**Setup:** enter your SteamID64 (17 digits) and your own Web API key (get one at `steamcommunity.com/dev/apikey`; for private use any domain such as `localhost` works), then click **Load**.
A **Connected** badge next to **Sync** shows that the card contains real Steam data (it stays off on errors such as an invalid key).

- Uses the **official Steam Web API** only: no login, no unofficial protocol. The key is personal (API terms forbid sharing it), so it is never bundled; every user enters their own.
- The profile must be public to show game data. Achievements are not shown (Steam returns them only when "Game details" is public).
- Friend names and avatars are displayed only; they are neither stored nor logged.
- Polling (only while this source is active): one request every 2 minutes for your status and all friends (up to 100 profiles per call), plus level/XP, games and friend list every
  10 minutes. Images are fetched once and cached; unchanged cards are not re-rendered or re-sent. On errors the service backs off (30 s up to 10 min); an invalid key stops polling.

## OpenRouter usage card

Shows what you spent on OpenRouter this month: the **cost** (with the share of an optional **monthly budget** and a bar), the **requests**, the **tokens** (input and output, as a split bar), the **spend of the last seven days** (bar chart, the peak marked) and the four **models** with the highest spend this month. In landscape the footer shows your **credit balance** and the budget.
The months and days are UTC, like OpenRouter's statistics. A **Stale** badge shows when the last refresh failed.

**A management key is required.** OpenRouter only gives usage statistics to a _management key_; a normal API key is refused (the card then says "Management key needed"). A management key cannot make model requests, so it cannot spend credits.
Create one under [Settings › Management Keys](https://openrouter.ai/settings/management-keys); choose a read-only access level and an expiry date if the page offers them.

**Setup:** pick **OpenRouter**, paste the key, optionally enter a monthly budget in US dollars (for example `25` or `24.50`; the card has no percentage without one) and click **Load**. **Remove saved key** deletes the key.

- The key is stored encrypted (like the other secrets) and only sent to `openrouter.ai`; redirects are refused.
- Three small requests every 5 minutes (two statistics queries and the balance), at least 60 s apart even after waking from standby. Errors back off from 30 s to 10 min, a 429 from 5 to 30 min; after two failures the last values stay visible, marked as stale. A rejected key stops the requests until you save a key again.
- OpenRouter's API has no latency figure, so the card shows no latency.
- Tried by hand with a real management key (2026-12-11), see [D39](decisions.md).

## Unraid server card

Shows a live dashboard of an [Unraid](https://unraid.net) server: hostname, OS version and an **array health badge** (array OK, parity check with progress, needs attention, stopped), **CPU** load with temperature and thread count,
**RAM**, **array** capacity with the average disk temperature, the **first cache pool**, **Docker** and **VM** counts (running / total) and the **uptime**. Sections the server does not report (for example no VMs or no cache pool)
show a placeholder instead of a wrong number.

**Official API.** The card uses the official Unraid GraphQL API (`POST <server>/graphql`, header `x-api-key`), one query per poll. An API key with the **VIEWER** role is enough (read-only). The API is built into Unraid from
version 7.2; earlier versions need the Unraid API plugin, so check your version.

**Setup:** create a key in a terminal on the Unraid server:

```bash
unraid-api apikey --create --name "turing-screen" --roles VIEWER
```

Enter the **server address** (for example `tower.local`, `192.168.1.10` or `https://tower.example.lan`) and the API key in the app, then click **Load**. Without a scheme `http://` is assumed.
The app keeps only the origin (scheme, host, port) of the address and always appends the fixed `/graphql` path itself; addresses with a user name or password are rejected.

- The key is stored encrypted and never sent back to the renderer. The address is a normal setting (`settings.json`).
- **Network scope: built for a server in your LAN**, reached over `http://` or over `https://` with a certificate your system trusts. There is **no bypass for self-signed certificates**: a server that uses one is not reachable
  (not implemented; a possible future opt-in). A server behind a VPN or a reverse proxy works as long as its origin is reachable and the certificate is valid. The app never exposes anything itself.
- Redirects are refused (the key must not follow a redirect to another host), a request times out after 8 s and the response is capped at 256 KiB. Private addresses are not blocked: a host you type is the point of this source.
- Polling (only while this source is active): one request every 10 seconds. Errors back off exponentially from 10 s up to 2 minutes; after 3 failed polls the last values stay visible, marked as stale. An invalid key
  (HTTP 401/403 or an authentication error from the API) stops polling and shows a status card until you save a working key.
- The card is built to change rarely: values are rounded, and the uptime is sent as the boot time and counted inside the card (updated every 30 s), so only visible changes cost serial bandwidth. The card uses no animations.
- The card needs no network and no web fonts: icons are inline SVG and fonts fall back to system fonts (Instrument Sans, Red Hat Mono and Wix Madefor Display are used only if they are installed).
- The CPU temperature comes from the server's temperature sensors: only sensors of type CPU in degrees Celsius within 0-120 °C count, and the highest is shown. The summary value of the API is not used because it mixes
  fan speeds and voltages into its Celsius figures. If no CPU sensor is readable the temperature shows a placeholder.
- A large display also shows the temperature of every data disk and up to four further cache pools. They come with the same request.

## Weather card

Shows a weather forecast for a place you choose: the **current temperature** with the condition, **feels like**, a **gust badge** (only when gusts are above 40 km/h) and the **sunrise**; **five hourly slots** (up to eight on a large display; every 3 hours, with
temperature and rain probability); a **rain radar** for the next 2 hours (8 bars of 15 minutes, with the maximum amount in mm or the time until which it stays dry); the **next 3 days** (today and two more, up to seven days on a large display, with low / high and rain
probability) and the **sunset**. The background gradient follows the weather (10 skies, a night variant for clear weather), and the panels are white and semi-transparent by day and black by night so the text stays readable.

**Data source.** The card uses the free [Open-Meteo](https://open-meteo.com/) forecast API (`GET https://api.open-meteo.com/v1/forecast`) and its geocoding API (`GET https://geocoding-api.open-meteo.com/v1/search`) for the place search.
Both need **no account and no API key**, so there is nothing to store or encrypt.

**Setup:** type the name of your town into **Location** (at least 2 characters, for example `London`) and click **Search** or press Enter, pick your place in the **Result** dropdown (up to 10 matches, with region and country),
then click **Load**. The time zone and the coordinates come from the result. The place is saved, so the card starts again with the app. A **Connected** badge next to **Sync** shows that the card contains fresh forecast data (it stays off on errors and while the data is outdated).

- Units are fixed: degrees Celsius, km/h, mm, 24 h clock and English weekday names.
- The header shows the **name of the place** you picked and a **Live** badge; after two failed refreshes the badge reads **Stale** (in the warning colour).
- Polling (only while this source is active): one request every **30 minutes** (48 requests per day; the free limit is 10,000 per day). Errors back off from 1 to 15 minutes, a 429 from 5 to 30 minutes. The last good answer is kept
  in memory only; after two failed refreshes it stays visible, marked as outdated. A failure before the first success shows a status card. After the PC wakes from standby the card refreshes after a few seconds.
- The card view is recomputed inside the card every 60 seconds from the data it already has (the hourly slots and the radar move on without a new request). Values are rounded, so the card changes only when something visible changes.
- The card needs no network and no web fonts: icons are inline SVG and fonts are system fonts.
- Weather codes (WMO) are grouped into 9 conditions (clear, partly cloudy, overcast, fog, drizzle, rain, freezing, snow, thunderstorm); unknown codes count as overcast.
- **Terms and attribution:** the free Open-Meteo API is meant for non-commercial use and asks for attribution. Weather data by [Open-Meteo.com](https://open-meteo.com/) (Open-Meteo states that it typically provides its data
  under CC BY 4.0). Please check Open-Meteo's current terms before relying on it, in particular if you distribute the app or use it commercially.

## LibreHardwareMonitor card

Shows the sensors of a Windows PC as read by [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) (LHM): a **CPU** card (core count, temperature, load, average clock and package power),
a **GPU** card (short model name, temperature, load, used / total VRAM), a **RAM** card (load, used / total, the warmest memory module if it reports a temperature) a **Drives** card with one row per drive
(model name, temperature, used share, used / total) and a **Network** card (utilization and download / upload speed of the adapter that moved the most data). Values a PC does not report show a placeholder. A new installation shows CPU, GPU and RAM; the Cards field in the settings picks up to four of the five cards. With four cards the screen looks as described here; with fewer cards each one is taller and shows more (see below).

**Data source.** LHM is a separate program that you install and start yourself; the app only reads its built-in web server (`GET http://<host>:<port>/data.json`, the sensor tree the LHM web page also uses), one request per poll.
Nothing is installed, no driver is needed by the app, and no administrator rights are needed by the app (LHM itself usually needs them to read all sensors).

**Setup:**

1. Install and start LibreHardwareMonitor, then turn on **Options › Remote Web Server › Run** (default port 8085). LHM has to run whenever the card is shown, so best turn on **Options › Run On Windows Startup** as well.
2. Optional: under **Options › Remote Web Server › Authentication** turn on a user name and password.
3. In the app pick **LibreHardwareMonitor**, keep **Host / IP** `localhost` and **Port** `8085` (or enter the PC that runs LHM), enter the login if you set one, and click **Load**.

**HTTPS through a reverse proxy (optional).** LHM's web server itself speaks plain `http` only and serves `data.json` at its root. If you put a reverse proxy with HTTPS in front of it, enter the address with the scheme,
for example `https://lhm.example.lan`, and the proxy's port (usually `443`). The proxy must pass the root path through (an own host name or port, not a sub-path like `/lhm/`) and needs a certificate Windows trusts;
self-signed certificates are not accepted, and redirects (for example from `http` to `https`) are refused, so enter the `https://` address directly. Without a scheme `http://` is used, as before.

The source appears in the tray menu and the Content Source Switcher only after it has been loaded once.

- **Theme and colour:** **Theme** switches between Dark and Light. The **Primary color** slider picks one of 256 hues around the colour wheel; it sets the card's accent (CPU, GPU, RAM, network and drives use
  related shades of it). The **Secondary color** slider (256 hues) tints the soft background gradient, like the glows of the Clock, and colors the vector icons, the temperatures and the sublines (a toned-down variant with the lightness they had before). The swatches next to the sliders show the result. **Use app colors** (on by default) takes both colors from the app colors and locks the sliders; untick it to pick your own. Changing any of them restyles the card at once without a new request.
- **Cards:** the **Cards** field lists the cards on the screen, in order (top to bottom; in landscape the first half is on the left). Drag a card from the box below into it (up to four), drag to reorder (Alt + arrow keys on the keyboard),
  drag one back down or press Delete to remove it; at least one card stays. Changes apply at once without a new request. CPU, GPU and RAM, in that order, is the default for a new installation.
- **More detail with more room:** every card adapts to its height. With three cards the CPU also shows the load of every thread as small bars and the GPU a second bar for the video memory; with two cards both also show small figures
  (CPU: clock, peak clock, power; GPU: power, core and memory clock; RAM: free memory and module count; Network: download and upload speed and the traffic since the adapter came up); with one card the GPU also lists the other graphics adapters, the Network card the other adapters that moved data, and the drive list shows more drives wherever there is room.
  The RAM card adds the virtual memory (RAM plus page file) as a second bar. LHM does not report the memory frequency, so it cannot be shown. Large displays use the room of a card for bigger figures.
- **History graphs** (off by default): load and temperature of the last 2.5 minutes. With one or two cards every card but the drives has one. With three or four cards the display has to be large enough: three cards from about 7" on, four on long and wide displays. On smaller ones only a tall card has a graph.
- **Waiting for LHM:** at login the app may start before LHM or its web server. Then the card shows **"Waiting for LibreHardwareMonitor API..."** and keeps trying: every 3 s for 2 minutes, then every 15 s,
  without giving up. The card switches to the numbers as soon as the web server answers. During a short outage the last numbers stay visible, marked **Stale** after 3 failed polls in a row; after 30 s without an answer the waiting card returns.
- **Login:** the user name and password are stored encrypted (like the API keys of the other sources) and never sent back to the renderer. A rejected or missing login stops polling and shows a status card until you save a working one.
  **Remove saved login** deletes it. Over plain `http` the form warns when the host is not this PC.
- Polling (only while this source is active): one request every **2 seconds**. A request times out after 3 s, the answer is capped at 4 MiB and redirects are refused. An answer that does not look like LHM data
  ("Unexpected answer", for example a wrong port) is retried with a delay growing from 5 s to 1 minute. After the PC wakes from standby the card refreshes after 2 s.
- Older LHM versions send values as text in the language of the PC (`50,5 °C`, `18,5 GB`); newer ones send raw numbers. Both are read; temperatures in °F are converted to °C.
- With several graphics adapters the one with the most video memory is shown (usually the graphics card rather than the graphics built into the CPU). Drives are listed in LHM's order under their model name (LHM reports no drive letters).
- **Drives that do not fit are hidden:** all drives are rendered, and rows that would not fit completely into the space left (portrait or landscape) are hidden from the first one that does not fit. Typically two drives fit with four cards, more with fewer cards.
- The card is built to change rarely: values are rounded (whole degrees, percent and watts, the clock to 10 MHz, sizes to 0.1 GB) so only visible changes cost serial bandwidth. It uses no animations, no network and no web fonts.

## RSS feeds card

Shows the newest entries of a list of RSS 2.0, RSS 1.0 or Atom feeds, merged and sorted by date (newest first). Every entry has the name of its feed and its date, a **title** and a **short text** (the feed's summary or the beginning of its content, without markup).
The card shows the **9 newest entries in 3 pages of 3 cards** of equal height (a large display shows up to 10 per page, side by side where it is wide, each as high as its text); the pages turn on their own every **30, 60 or 100 seconds** (the **Switch pages** dropdown) and a line at the bottom reads "Page 2 of 3". Entries that fit on
one page have no page line. A short title leaves more room for the text (up to four lines or more, a long title takes up to three), and whatever does not fit is cut with an ellipsis.

**Setup:** pick **RSS Feeds**, paste the address of a feed into **Feed URL**, click **Add** (or Enter) and repeat for every feed (up to 8), then click **Load**. An address is only accepted after it was **checked**: it has to be a
http(s) address without a login in it, the server has to answer, and the answer has to be a readable feed. Otherwise the form says why (not an address, server not reachable, server refused, answer far too large, not a feed). A feed
without entries is accepted. Adding or removing a feed while the card is shown applies at once; the remove button (×) is behind every row of the list. The feed addresses are kept in the app settings on this PC (they can contain a private token, so treat them like a password
if yours do), are never logged, and the source appears in the tray menu and the Content Source Switcher as soon as one feed is saved.

- **Theme and colour:** the same controls as the LibreHardwareMonitor card: **Theme** (Dark/Light), the **Primary color** and the **Secondary color** slider with 256 hues each (RSS orange and cyan by default) and **Use app colors** (on by default); changing any of them restyles the card at once without a new request. **Switch pages** works the same way.
- Polling (only while this source is active): **every feed is asked once every 5 minutes**, each on its own timer. A request times out after 10 s, the answer is capped at 2 MiB and redirects are followed (no login is sent along).
  The first card appears when every feed answered or failed once, so a start paints the screen once; after that a refresh that changes the list is shown at once. A failing feed keeps its last entries; the retry waits 30 s, doubling up to 5 minutes
  (after HTTP 429 15 minutes). When every feed keeps failing the badge says **Stale**; a card without any entry shows "No connection", "Feeds are not responding" or the like. Rotating with the Content Source Switcher does not ask a feed again
  within its 5 minutes.
- Entries without a date are listed after the dated ones; a date in the future counts as now. Feeds in ISO-8859-1 and other encodings that the XML declaration names are read correctly. The card uses no network (the main process reads the feeds), no images and no web fonts.

## Calendar card

Shows the next events of up to 8 calendars together, the soonest first, up to 12 months ahead. The next event is shown large, the ones after it as rows with their day, time, place and (with several calendars) the name of their calendar. Whole-day events that began before today (holidays, a trip) come after those of today and tomorrow.
A small display shows the first few events, a large one up to 30; rows that do not fit are left out. The card never changes pages.

**Setup:** pick **Calendar** and add calendars in either of two ways, mixed as you like, then click **Load**:

- **An address:** paste the ICS address of a calendar and click **Add**. `https://`, `http://` and `webcal://` work. It is asked again every 15 minutes. Where to find it, for example: Google Calendar › settings of the calendar › _Secret address in iCal format_; Nextcloud › share the calendar by link › copy the subscription link; Outlook on the web › Settings › Calendar › Shared calendars › publish › ICS link.
- **A file:** click **Import file** and pick an `.ics` file of up to 2 MB, for example the waste collection calendar of your town. The file is **copied**: the original may be moved or deleted, but a new version of it (the next year) has to be imported again, and the old one removed.

A calendar is checked before it is added: the server has to answer, and the answer or file has to be a calendar. Otherwise the form says why. Adding and removing applies at once, also on the display.

**The addresses and files are treated like passwords.** The secret address of a calendar opens the whole calendar. They are stored encrypted, are never shown again and never logged; the list shows only a name and the kind. To change an address, remove the calendar and add it again.

- **What is shown:** single and repeating events (daily, weekly, monthly, yearly, with exceptions and moved or cancelled dates), events of whole or several days. A whole-day event, such as a waste collection, stays until midnight. An event that has begun stays until its end. Times are those of the time zone of this PC (Docker: of the container, set `TZ`).
- **Theme and colour:** the same controls as the RSS card.
- **Polling** (only while this card is active): every address on its own timer, once every 15 minutes, at most 8 MiB, with a time limit of 15 s; redirects are followed. Files are not asked for. The first card appears when every calendar was read or failed once. A failing calendar keeps its events and is retried after 30 s, doubling up to 15 minutes (one hour after HTTP 429). The badge changes its dot when a calendar may be out of date. Rotating with the Content Source Switcher asks nobody again within the 15 minutes.
- **Not supported:** calendars behind a login (CalDAV, an address with a user name in it), reminders and tasks. A series that repeats hourly or more often shows only its first date, and a change to "this and all following events" applies only to the one date it names if the calendar program writes it that way (most write a new series instead).

## Discord server card

Shows one Discord server live, in Discord's colours: its name and icon with the number of members online, the **active voice channels** with the avatars of the people in them (muted or deafened ones are marked, a red
**LIVE** for someone streaming), the **newest message of a channel** you pick (author, avatar, text, age) and the **members online**: avatar, status dot (online, idle, do not disturb), what they are doing ("Playing Valorant",
"Spotify: song", a custom status or "In a voice channel") and for how long. Members who do something come first, then by status and name. In portrait the activity is above the list, in landscape beside it; rows that do not fit are left out.

Discord gives **no friends list** to apps (only to its own client), so the card shows the members of a server instead, read by **your own bot**. That is Discord's official way; no user token or unofficial client is used.

**Setup** (once, about five minutes; you need the **Manage Server** permission on the server):

1. Open the [Developer Portal](https://discord.com/developers/applications), **New Application**, then on the **Bot** page press **Reset Token** and copy the token. Treat it like a password.
2. On the same page turn on **Presence Intent** and **Server Members Intent**, and **Message Content Intent** if the card should show a channel's newest message. A bot in fewer than 100 servers needs no verification for these.
3. Invite the bot: on the **Installation** page set **Install Link** to **None** (a private bot cannot have one; otherwise the portal refuses to save), then the **OAuth2** page, **URL Generator**, scope **bot**, permissions **View Channels** and **Read Message History**; open the generated address and pick your server.
4. In the app pick **Discord**, paste the token and click **Load**. The **Server** dropdown lists the servers the bot is in (the only one is picked by itself); pick a channel under **Latest message from** or leave **No channel**, then click **Load** again. **Reload** reads the lists again after the bot joined another server.

- **Live, no polling:** the main process keeps one connection to Discord's gateway (a WebSocket) while the card is shown, and Discord pushes every change. The card is redrawn at most every 3 seconds and only when something visible changed.
  REST is used once per connection (gateway address), once per start for the newest message (again when it is deleted or Discord starts a new session) and for the dropdowns. A dropped connection is resumed; after 30 seconds without a connection the badge says **Stale**.
- **Discord allows 1000 logins (identifies) a day.** Leaving the card keeps the connection open for 10 minutes, so the Content Source Switcher costs nothing; after that it closes. When the daily budget is used up the card waits for Discord's reset.
- Errors are shown on the card: no token, token rejected, intents not turned on, bot not on the server, no connection, Discord asks to wait. A rejected token or missing intents are tried again every 10 minutes or when you click **Load**.
- Member names, activities and messages are shown only; they are kept in memory, never stored or logged. Avatars come from Discord's CDN once and are cached. Messages are shown as plain text: mentions become `@name`, custom emoji `:name:`, attachments and stickers a short note.

## Media Player card

Shows what Windows reports as playing, through the **System Media Transport Controls** (SMTC): the same data as the volume overlay and the lock screen. Spotify, browsers (YouTube, Netflix, ...), the Windows Media Player, VLC and
any other app that uses the Windows media controls work. The card is the mockup's: the blurred cover as the ambient background, a pill with the state (**Now Playing**, **Paused**, **Stopped**), the app and the time at the top,
the cover, title, artist and an album pill in the middle, and a progress bar with the elapsed, the remaining and the total time at the bottom. Landscape puts the cover and the text side by side.

**Setup:** none. Pick **Media Player**; nothing is entered, nothing is stored and nothing leaves this PC. **Reload** starts the card again.

**Show while media is playing** (off by default; the info button explains it): whenever media starts playing, the display switches to this card, whatever it showed before and also while the Content Source Switcher rotates (the rotation stands
still meanwhile). As soon as the media stops, the display goes back to what it showed before and the rotation counts again. A source you pick yourself during the playback stays until the next playback. While the option is on, the app
listens to the Windows media controls all the time, also when another source is shown.

- **Live, no polling:** Windows tells the app about every change (track, play/pause, seek). The running time is counted by the card once per second and the display is only redrawn when something visible changed.
- If several apps play, the one Windows treats as current wins; a paused track stays on the card until its app closes it. Without a track the card says **Nothing playing**.
- The state pill, the app name and the time replace the mockup's "LOSSLESS" tag and the fixed clock (Windows gives no audio quality). Without a track length (live streams, many browser players) the progress bar is left out.
- Windows reports the position of a track **without saying when it was valid**. The app takes the moment the report arrived. The running time is therefore exact for everything that happens while the app listens (and for 10 minutes after
  the card was left), but a track that was already playing when the app started shows the position of the player's last report until it reports again (a seek, a pause, the next track).
- Titles, artists and albums are shown only; they are kept in memory, never stored or logged.

## Pi-hole card

Shows the statistics of your own Pi-hole (v6) in Pi-hole's colours: a header with the blocking status (**Active**, **Disabled** or **Disabled · n min**) and the upstream DNS answer time with the cache share, four tiles
(**Total Queries** with clients and queries per second, **Queries Blocked**, **Percentage Blocked** with the number of unique domains, **Domains on Lists** with the age of the gravity list), a graph of the queries over time
(total and blocked, the **peak** marked and named) and the top 3 (up to 10 on a large display) of the **most blocked domains**, the **most permitted domains** and the **most active clients** (a client that suddenly asks very often stands out). Portrait: tiles 2×2, lists in two columns with the clients below; landscape: four tiles and three lists.

All numbers are Pi-hole's own **rolling 24 hours** (not "since midnight").

**Setup:**

1. In the app pick **Pi-hole**, enter the address (for example `http://192.168.1.53`; the `/admin` part is not needed) and your web interface **password**. Better: create an **app password** in Pi-hole under Settings › Web interface / API (Configure app password) and use that.
2. Click **Load**. The password is stored encrypted (like the other secrets); **Remove saved password** deletes it.

- **Polling every 30 seconds.** The app logs in once (`POST /api/auth`), keeps the session while it asks, logs in again when Pi-hole ended it and logs out (`DELETE /api/auth`) when the card is left. Pi-hole v6 allows only a limited number of sessions
  (more get HTTP 429), so the app never opens one per poll.
- Errors are shown on the card: no password, password rejected, no connection, too many sessions (tried again after a minute), Pi-hole not answering. A rejected password stops polling until you save a new one. After 3 failed polls the badge says **Stale**.
- Domain and client names are shown only; they are kept in memory, never stored or logged. The card uses no network and no web fonts.

## AdGuard Home card

Shows the statistics of your own AdGuard Home in the colours of its dark theme: a header with the state of the protection (**Protected**, **Paused · n min**, **Protection off** or **DNS stopped**) and the average time to answer a query, the four figures of AdGuard Home's own dashboard
(**DNS queries**, **Blocked by filters**, **Threats**, **Adult websites**, each with its share of all queries), a graph of the queries over time (all and blocked, the peak marked and named) and three lists: the **top blocked** domains, the **top queried** domains and the **top clients**.
The size of the display decides how many rows of a list are shown (up to 30). Long bar displays also show the **top upstreams** with their response times. The card only displays: it cannot switch the protection.

The figures cover the **last 24 hours**. If AdGuard Home keeps less, or is older than v0.107.72, they cover the whole period it keeps; the card names the period.

**Setup:**

1. Pick **AdGuard Home** and enter the address of its web interface, for example `192.168.1.2` or `http://192.168.1.2:3000`.
2. If the web interface asks for a login, enter its **username** and **password**. Leave both fields blank otherwise.
3. Click **Load**. The login is stored encrypted (like the other secrets); **Remove saved login** deletes it.

- **Polling every 30 seconds**, read-only: the statistics first, then whether they are switched on, the state of the protection and the names of the clients. If one of the last three fails, the card is shown without it.
- **AdGuard Home has no app passwords or API keys**, so the card needs the login of the web interface, which may change everything there.
- **A refused login stops polling** until you save a new one: AdGuard Home blocks a device after five failed logins (15 minutes by default).
- Errors are shown on the card: login needed, login refused, no connection, untrusted certificate, AdGuard Home not responding, statistics switched off. After 3 failed polls the header says **Stale**.
- **Threats** and **Adult websites** stay at 0 while the browsing security and parental control services are off in AdGuard Home.
- Domain and client names are shown only; they are kept in memory, never stored or logged.

## Uptime Kuma card

Shows the monitors of a status page of your own Uptime Kuma in the look of the LibreHardwareMonitor, RSS and Calendar cards: how many monitors are up, the uptime of the last 24 hours and the mean response time as tiles, and below them the monitors with their latest checks.
Monitors with a problem come first and say what is wrong and for how long. In the strip of a monitor every cell is one check: its height is the response time, a failed check fills the whole cell in red. The size of the display decides how many monitors and checks are shown. With only a few monitors each one gets a larger panel; when not all fit, the last line says how many are missing and how many of them have a problem.

**Setup:** the card needs a status page with the monitors you want to see. In Uptime Kuma:

1. Open **Status Pages** and click **New Status Page**.
2. Enter a name and a slug, for example `home`, and click **Next**.
3. Click **Add Group**, then pick every monitor for the display under **Add a monitor**.
4. Click **Save**.
5. Copy the address of the page from the browser, for example `http://192.168.1.10:3001/status/home`.

Then pick **Uptime Kuma** in Glimmer, paste the address and click **Load**. An address without `/status/…` means the page `default`. The same steps are behind the **i** next to the field.

- **No login and no API key.** A status page is public: anyone who can reach your Uptime Kuma can open it. Glimmer reads the data behind the page, not the page itself, so its theme and its own CSS do not matter.
- **Theme and colour:** the same controls as the RSS card. Problems keep their red and yellow whatever colour you pick, and are always written out as well.
- **Polling** (only while this card is active): the checks every 30 seconds, the names and the order of the monitors every 5 minutes, read-only, redirects are refused. Uptime Kuma itself keeps these answers for 1 and 5 minutes, so a failure appears up to about 90 seconds after Uptime Kuma has noticed it, and a monitor added to or taken off the page after about a minute.
- **Tiles:** "Monitors up" takes the colour of the most serious problem. "Uptime 24 h" is the mean of all monitors and turns yellow below 99 % and red below 90 %; the line below it names the lowest one. The bar of "Response" compares the mean with the slowest monitor, which the line below it names.
- **"No check":** the latest check of the monitor is much older than usual (three times its interval, at least 6 minutes). It is paused, or Uptime Kuma no longer checks it. The card does not call such a monitor up. A new monitor with a long interval is shown like this until its second check, and one whose interval was raised a lot for its next few checks.
- Errors are shown on the card: status page not found, no monitors yet, no connection, untrusted certificate, Uptime Kuma not responding. After 3 failed polls the header says that the card is outdated.
- Tested with Uptime Kuma 1.23, 2.5 and a beta of 3.0. The data behind the status page is not a documented API, so a later version may change it.

## Beszel card

Shows one server of your own [Beszel](https://www.beszel.dev) hub in the look of the LibreHardwareMonitor card. Up to four cards share the display: CPU, RAM, Drives, Containers, Network, GPU, Temperatures and Systems. **Systems** lists all servers the user may see, the other cards show the picked one.
You choose the cards and their order. With fewer cards, or on a larger display, each one is taller and shows more, for example the load of the cores, graphs of the last hour, the health of the drives or more containers.

**Setup:** Glimmer signs in like a user of Beszel. You enter the login once; it never has to be renewed by hand. Your own login works, but a separate user that can only read is better:

1. In Beszel, open the PocketBase admin panel (`http://<your hub>/_/`) and the collection **users**.
2. Add a record with an email, a password and the role **readonly**.
3. Open the collection **systems** and select this user in the **users** field of every server it may see. (With `SHARE_ALL_SYSTEMS=true` on the hub every user sees all servers.)
4. In Glimmer pick **Beszel**, enter the address, for example `192.168.1.10:8090`, the email and the password, and click **Load**.
5. Pick the server. With more than one, click **Load** again.

More about users is in the [Beszel guide](https://www.beszel.dev/guide/user-accounts).

- **Login:** the email and the password are stored encrypted and go only to the hub you entered. For another hub (host, port or scheme) you enter them again. Beszel hands out a token that ends after some days; Glimmer signs in again on its own when that happens, and after a restart of the PC or of the hub.
- **What does not work:** users with a second factor or who sign in only through another provider (OAuth), a hub under a path of a reverse proxy, and self-signed `https://` certificates (use plain http on the LAN).
- **Values:** Beszel measures once a minute, so the card changes once a minute. While the card is active, Glimmer asks for the list of the servers every 20 seconds and reads the values only when there are new ones. It never changes anything in Beszel; redirects are refused.
- **Graphs:** _Show graphs of the last hour_ turns them on or off. They come from the hub, so they are complete right after the start.
- **Theme and colours:** the same controls as the LibreHardwareMonitor card.
- **Header:** the badge says when the server is down, when its monitoring is paused in Beszel and when the values are outdated.
- Errors are shown on the card: login rejected, password login not possible, server not found or not shared, no connection, untrusted certificate, Beszel not responding. Glimmer keeps trying, except after a rejected email or password: then it waits until you save the login or load the card again.
- **Containers:** problems come first, then the busiest containers, so a problem is visible even when not all of them fit.
  - _Crashed_: Docker restarts the container again and again.
  - _Unhealthy_: the container runs, but its own health check fails.
  - _Not reported_: the agent of Beszel no longer reports the container. The agents up to 0.21.2 only report containers that run, so this is what a container looks like that crashed and stayed down, and also one you stopped or removed yourself. It appears after about two minutes. The hub clears such containers once an hour; then, 10 to 70 minutes after the last report, it is gone from the card too.
  - _Stopped_, and _Crashed_ for a container that stayed down, need an agent that reports stopped containers. The development version of Beszel has the setting `DOCKER_STOPPED_CONTAINERS=true` for its agent; it was not in a release when this was written, and it has not been tested with Glimmer.
  - To be warned about an outage for as long as it lasts, use the Uptime Kuma card.
- Tested with Beszel 0.17.0 and 0.21.2. The names in its answers are not promised to stay, so a later version may change them. What an older hub does not have (for example containers or drive health) is left out.

## Custom API card

On a round display the card shows one section, picked under **Section on the round display**, as large as the circle allows ([round displays](user-guide.md#round-displays)).

Shows any values of a JSON or XML API as content sources you set up yourself, in the look of the LibreHardwareMonitor, RSS and Uptime Kuma cards. For everything that has an API but no source of its own: a solar inverter, a backup job, a sensor, your own script.

**Setup:** click **Set up your own content source…** above the list of content sources. Everything you save there is a content source of its own: it stands under **Your APIs** in the list with the name you give it, can be shown, rotated and picked in the tray menu like any other, and has an address, a login, an interval and colours of its own. **Edit content source…** changes the selected one, its name included, or deletes it with its address and login.

After going back to an older version of Glimmer, a content source may use something that version does not know. It then stays saved, is named below the button and works again after the update; until then it can only be deleted.

1. Enter the address that answers with JSON or XML, for example `http://192.168.1.10/api/status`, pick the login if the API wants one, and click **Load sample**.
2. The values of the answer appear on the left with their type. Click **+** next to a value or a list to put it into the open section. Of a long list the editor works with the first 100 entries and says how many it has in all; the display takes every one of them.
3. Give the content source a name (it is also its heading on the display), name the sections and values if you like, and pick how each one is shown. Every line shows the current value.
4. Click **Save and show**. The picture on the right is the display itself.

- **Login:** none, user name and password (Basic Auth), or a token in a header, for example `X-API-Key`. For `Authorization` the word `Bearer ` belongs to the token. For a token in the address write `{token}` where it belongs, for example `https://api.example.com/data?key={token}` or `https://api.example.com/bot{token}/status`, and enter the token in its own field: it is hidden there, and Glimmer only puts it in when it asks. An address with a key in it works as well; the editor offers to move the key. The address and the login are stored together, encrypted, and never shown again; to change one, enter both ("Unchanged" stands for the stored login).
- **Types** are recognized from the sample and can be changed. A number is a figure, a bar (also made of blocks, or bent to a ring), a graph (also with its area filled) or a history of bars; yes/no is a dot (green for yes, red for yes, or only on/off); a text can get a dot that is green for one certain text (several spaces count as one); a time is shown as the time that has passed, the time of day or the date; a list is a table, tiles, columns or one number. The type stays as you set it: a value that no longer fits it is shown as "—". A whole number with more digits than a number holds exactly (an id, for example) is listed as a text, with all its digits.
- **Sections:** a content source has up to four of them, side by side or below each other.
- **Lists** share a section with single values and other lists. Their options ask the same three questions for every API; what they offer comes only from the attributes of the entries in your sample and their types.
  - **Show as:** a table (a row per entry), tiles (a tile per entry), columns side by side (a column per entry) or one number (with any look a single number has).
  - **Columns** show the first attribute that is a number, for example the rain of each day; the other attributes are not drawn. They start at 0 unless you type where they are empty, or a value is negative, and with the unit % they end at 100 at least. The numbers stand above the columns when there is room for all of them, else there is an axis. Of the names below them, only as many are written as have room.
  - **Which entries?** Up to 5 conditions, each an attribute with a comparison that suits its type, for example above a number, equal to a text, yes, in the next 2 hours, or without a value. An entry has to meet all of them. The entries stay in the order of the answer or are sorted by any attribute.
  - **What to show per entry?** The attribute that names the entry and up to 6 more, each with the options a single value has. The first ones have priority: when there is no room, the last ones are left out first, and the editor names them.
  - **Which number?** The number of entries, or the largest, smallest, average or sum of an attribute, of the entries that meet the conditions.
  - Unless you type its ends, a bar in a table or a tile goes from 0 (or the smallest value, if it is negative) to the largest value of the list (to at least 100 for a plain number with the unit %). The bar of **one number** follows all entries, also those the conditions leave out: up to their number for a count, up to their sum for a sum, else up to the largest value (again at least 100 with the unit %).
  - Texts with a unit are sorted, compared and calculated by their number only: "2 TB" comes before "500 GB".
  - **Show this list again** adds a second view of the same list to the section, for example as a table and as a number. **Undo** takes it away again.
  - Besides real lists, two other forms count as one: an object with several objects built alike (`{"bitcoin": {…}, "ether": {…}}`, the name is the `key`), and lists of the same length side by side (`{"time": […], "rain": […]}`).
  - A list that is empty in the sample has no attributes to choose yet.
  - Conditions that go by the time ("in the future", "in the next … hours") are checked at least every 30 seconds, also when the API is asked less often.
  - In XML the sample does not always tell whether an element is one entry or holds the entries. Where both are possible, pick it under **An entry is**.
- **XML** is read like JSON: an element with only text is that text, attributes are named `@name`, the text of an element that also has attributes or children is `#text`, and elements with the same name are a list. A list with a single element looks like an object, so its row can be added as a list as well, and the card keeps working when there are two or more later. A list element with nothing in it, or only attributes (`<jobs total="0"/>`), is an empty list ("No entries").
- **Texts** can be cut down with a regular expression (**Extract with RegEx**, as in JavaScript), also the texts and the name of the entries in a list. `Phase (\w+)` turns "Phase Rinse, 12 min" into "Rinse". With groups in parentheses only their contents are shown, separated by a space, else the whole match; only the first match counts. For any case write `(?i:…)`, for letters with accents `\p{L}`. The dot and its green text go by the extracted part; conditions and the order of a list still go by the whole text. Without a match the card shows "—". Only the first 5,000 characters are searched, and an expression that takes longer than 0.1 s for a text finds nothing on the display, and once all expressions of a refresh took 0.5 s together, the remaining ones find nothing either.
- **Coloured dots:** a text can be shown as a dot in a colour you pick (**Colored dot**), also in a table. List the texts and give each a colour, for example "critical" red and "high" orange; all other texts share one colour. The editor suggests the texts of the sample. With a regular expression, its result is compared, so `\[NEW\] \[(\w+)\]` turns "[NEW] [CRITICAL] Some title" into a red dot. The whole text has to match, in upper or lower case. The dot stands alone or beside its text.
- **Numbers** can have a unit, a factor (0.001 turns W into kW), fixed decimals and limits for a warning. Bytes and durations are written by themselves, for example "45.0 GB" and "5 d 4 h"; pick the unit the API counts in (bytes, kilobytes, megabytes or gigabytes, also per second; 1 KB = 1024 B). If the API uses a certain number for "not known", for example -1, enter it under **Unknown when**: the card then shows "—", and conditions and calculations leave it out. A bar goes from 0 to 100, or from the number where it is empty to the one where it is full; the editor says when the value (in a list: every value) lies outside. These two numbers do not set the colour: that is what the limits for a warning are for. The same goes for the ends of a graph: an end you type is exactly the end of its axis (values beyond it are drawn at the edge), the other one is picked to fit the values. For amounts of data all limits are in the picked unit, for durations in seconds; their labels say so.
- **Options that contradict each other** are marked, with the reason below the value, and cannot be saved: a bar or an axis whose end is not above its start, a critical limit that is reached before the warning, a factor of 0, a dot without the text for green, and a regular expression that is not valid. For a colored dot at least one text is needed, and each text may be there only once.
- **Slow regular expressions:** with every sample Glimmer tries the expressions of the content source, 100 ms each. One that takes longer finds nothing on the display either, and the editor says so. An expression of a loaded file, or an edited version of a slow one, is only used in the editor after **Load sample** has tried it.
- **A single value inside a list** is found by a name where the API gives one ("the one with `name` = Cellar"), so the card shows the right entry when the order changes. The options of the value offer other names or the fixed position.
- **Layout:** by default Glimmer decides how large a value is, how wide a section and how many columns there are. You can ask for something else: a value **Large** or **Small** (in its options; not for lists, rings and yes/no dots), a section over the **Full width**, and one or two **Columns** for all sections. These are wishes: one that would push a value off the display, or most of the entries of a list, is not carried out, and the editor says so. The same card can look different on another display.
- **Without a name:** clear the name of a value, and only the value is shown.
- **Rings** hold their number, so they need no line of their own for it. All rings of a section stand side by side where the first one is. Like a bar, a ring goes from 0 to 100 unless you type its ends.
- **Graphs** cover the last 120 requests, one hour at the default interval. The history is only in memory: it starts empty and has a gap for the time another source was on the display; points older than the graph are left out. **Graph (area)** starts at 0 like the bars of a history, a line may start higher. A graph you add starts with the last answer.
- **History (bars)** shows the same time as a graph, divided into up to 50 bars. A bar stands for several requests: it is as high as their average and has the colour of the worst warning among them. Bars start at 0 unless you type where the axis starts, or a value is negative.
  - A yes/no and a text with a dot can have a **History** too, as a strip below the value. The worst state in the time of a cell wins, so a short outage stays visible; for on/off, "on" wins.
  - A frame without a filling means that the API answered but the value was missing. A gap with only a thin line means that nothing was asked or no answer came. Gaps are normal while the content source switcher shows other sources, because only the source on the display asks its API.
  - Inside a list there is no history and no ring: a number becomes a plain bar, a state a dot.
- **What does not fit** on the display is left out, and the card says how many values are missing ("+4"). The editor says so while you set it up. A list shows at most 40 entries, also on a large display.
- **Pass it on as a file:** **Save as…** saves the content source as it is in the editor, **Load file…** loads one. Both are described for people who write such a file themselves in [source-format.md](source-format.md).
  - The file has the sections, the interval, the layout, the kind of the login and, if you like, notes on how to set it up. It never has a user name, a password, a token, values of the API or colours. Names and comparison values (for example the room a value is found by) are in it: check them before you share it.
  - Your saved address is never shown, so enter it once more if it should be in the file. Values after the `?`, parts that look like a key and addresses in a home network are replaced by placeholders such as `{city}`. You can show or hide each part, and see the exact text that goes into the file.
  - Loading replaces the sections, the interval, the layout and the notes; **Undo** brings them back. A name you typed and an address with its login stay. Nothing is asked before you press **Load sample**, and nothing is saved before **Save and show**. Fill in the placeholders first. The editor names the server your key or login goes to: check it when the file is from someone else.
  - A file from a newer version is loaded as far as possible, and the editor lists what was left out.
- **Let an AI build it:** load a sample and click **Copy for an AI…** next to **Load sample**. The text describes the format and has a short copy of the sample, which goes to the provider of the AI you paste it into: read it first and delete what should stay private. Save the answer of the AI as a `.json` file and load it.
- **Removed by mistake?** **Undo** brings the last removed value or section back.
- **Limits:** 8 content sources of your own; per source one address and 4 sections; 8 values or lists per section. While the editor is open, the rotation and the priority of the Media Player wait. Closing it with unsaved changes asks first.
- **Polling** (only while this card is active): every 2 seconds to 60 minutes, 30 seconds by default. Pick 2 or 5 seconds only for a device of your own: many public APIs block an address that asks so often. Read-only (`GET`), 10 s and 2 MiB at most, and at most 500,000 values in lists side by side. Some devices do something when an address is opened; do not enter such an address.
- **Retries:** without an answer (unreachable) the API is asked again after 10 seconds, then less often, up to every 60 seconds (or your interval, if that is longer). An API that did answer, with an error or something unusable, is asked no more often than your interval. After "too many requests" (429) the wait is at least 60 seconds, and as long as the `Retry-After` header asks, up to 24 hours. A sample loaded with the stored address ends the wait.
- **Redirects** are never followed, and the address they lead to is neither shown nor logged: enter that address yourself. The card says "The address redirects".
- **A refused login ends the polling,** because some servers lock an address out after a few attempts. It goes on when the address and the login are saved again, or when a sample with the stored login was loaded (the editor does that once when it opens). Without a login there is nothing to lock out: after 401 ("Login needed") or 403 ("Access denied") the card keeps asking.
- **Errors are shown on the card:** login refused or needed, access denied, nothing at the address, unreachable, untrusted certificate, the address redirects, too many requests, an error of the API (with its HTTP status), a web page instead of data, too large, not readable, and values not found. After 3 failed requests the header says that the card is outdated.
- **Values not found:** an answer with none of the values you picked, for example an error message sent with status 200, counts as a failure. The old values stay for the first two of them, then the card says so. If the whole answer is the list, its entries need at least one of the picked attributes. An empty list and `null` count as found; an answer with some of the values is shown as it is, the missing ones as "—".
- **Not possible:** several addresses in one content source, `POST`, GraphQL, OAuth, self-signed certificates, formulas with several values.

All cards are local HTML pages (`src/sources/<name>/card/`) shown in an isolated view without network access; the main process fetches the data and hands it over. More templates can be added the same way.
