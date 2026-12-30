# Glimmer in Docker

The Docker variant runs Glimmer without Windows and without a window: a small Node server in a container drives the display, renders the
content sources in a headless Chromium, and has a configuration page in the browser. It is made for a home server that the display is
plugged into. The Windows app is not affected by it and is described in the [README](../README.md).

The reasoning behind the choices is in [decisions.md](decisions.md) (D62 and the ones after it).
This page is the how-to.

> **Status.** Tested with a real display on one host, an Unraid server, with Docker Compose. **Not** tested yet: a seven-day run, a run behind a real reverse proxy,
> and any other host.

## What you need

- A Linux host with Docker and Docker Compose 2.24 or newer (the compose file loads a `.env` that may be missing).
- The display (the Turing 3.5" USB screen) plugged into the host. The host's `cdc_acm` driver makes it `/dev/ttyACM0`.
- Nothing else. The image brings its own Chromium and fonts.

## Start

Run this on the Linux machine that the display is plugged into. It makes a folder of its own:

```sh
mkdir glimmer && cd glimmer
curl -fLO "https://raw.githubusercontent.com/Osiriz/glimmer/main/server/docker/{compose.yaml,seccomp-chromium.json}"
docker compose up -d
```

The second file is a security profile for Docker: it lets Chromium, which draws the cards, run in its own sandbox. It has to lie next to
`compose.yaml`.

Then open `http://<host>:8080/` in a browser. The display shows a code of six digits: enter it on the page and choose a [PIN](#the-pin). After
that, pick a content source, fill in its form and press **Load**.

> **Use the page only in a network you trust and never forward the port to the internet.** Set `GLIMMER_PORTS=127.0.0.1:8080:8080` when only
> the host itself should reach it. More under [Security](#security).

> **Run it from that folder.** When a folder has no compose file, Docker Compose searches the parent folders and uses the first
> `docker-compose.yml` or `compose.yaml` it finds, which can belong to something else entirely.

Every setting has a default. To change one, put a file `.env` next to `compose.yaml`; the example lists them all:

```sh
curl -fL -o .env https://raw.githubusercontent.com/Osiriz/glimmer/main/server/docker/.env.example
```

`.env` holds what is about the **host and the container** only. Everything that is a setting of the app (the content, colours,
brightness, orientation, the Content Source Switcher, the language of the page) is chosen on the page and kept in the volume. Set these
in `.env` before the first start (see the comments in [.env.example](../server/docker/.env.example)):

| Setting          | Why                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TZ`             | Without it the clock shows UTC (the times of the dark mode and the days and times of the calendar are UTC, too).                                  |
| `LANG`           | The language of the server's own texts (errors of a source, dates on the cards), e.g. `de_DE.UTF-8`; default English.                             |
| `MEDIA_DIR`      | The host folder with the pictures of the image gallery (read-only at `/media/pictures`); default: an empty volume.                                |
| `GLIMMER_IMAGE`  | The image to run, e.g. a fixed version `ghcr.io/osiriz/glimmer:X.Y.Z`; default: the newest one.                                                   |
| `DISPLAY_DEVICE` | The device on the host. With more than one `ttyACM` device use `/dev/serial/by-id/...`.                                                           |
| `DEVICE_GID`     | Only when the display is not plugged in at the start: its group on the host (`stat -c %g /dev/ttyACM0`). Otherwise the container finds it itself. |
| `GLIMMER_PORTS`  | `127.0.0.1:8080:8080` opens the page only to the host (for a reverse proxy); the default opens it to the LAN.                                     |
| `BIND_ADDRESS`   | Only with `network_mode: host`, which ignores `GLIMMER_PORTS`: `127.0.0.1` opens the page only to the host.                                       |
| `GLIMMER_MEMORY` | The most memory the container may use; default `2g`.                                                                                              |

The container stays stopped when the display is unplugged at its start (Docker cannot map a missing device). Plug it in and run
`docker compose up -d` again. See "The display" below for a variant that does not need this.

## The configuration page

The page looks and works like the Windows app: the same style sheet, the same controls and the same texts (it is built from the app's own
files, see D72). Everything is set on the page; no file has to be edited. The language of the page is a choice of the browser (settings
dialog, _Language_; default: the browser's language) and is not a setting of the container.

- **Preview** of what the display shows, updated live, the state and speed of the connection, and a chart of the last transfers. **Highlight
  changed regions** marks what was sent.
- **Content source:** one form per source (clock, webpage, image gallery, Steam, OpenRouter, Unraid, weather,
  LibreHardwareMonitor, RSS, Calendar, Discord, Pi-hole, AdGuard Home, Uptime Kuma, Beszel, Custom API). **Load** checks the entries, saves the settings, stores typed secrets and puts the
  source on the display. If the source cannot start, the page says why and keeps the settings, so you can fix and apply again. The
  Media Player is not offered: it needs the media sessions of Windows.
- **Settings dialog** (the gear): language of the page, Content Source Switcher (rotate several sources), orientation, brightness (capped
  at 60 %) and the two colours of the app, which the sources follow unless they have their own.
- **Update check** (in the settings dialog, on by default): the container asks GitHub once a day for the newest version
  ([what is sent](privacy.md#the-update-check)). A newer one appears in the top bar with a link to the release page; nothing is installed
  by itself. An image that was built without a version only checks on request.
- **Problem report** (the flag in the top bar): copies a text with the version, the system, the state and the end of the log, and offers to
  create the issue on GitHub ([what it holds](privacy.md#the-problem-report)). Where the browser allows no copying (possible on a plain
  `http://` address), the page saves the report as a file, which you attach to the issue.
- **Set up page** (webpage source): log in or close a cookie banner on the page that is on the display, see [sources.md](sources.md#webpage).

Two browsers show the same state; a change in one reaches the other without a reload.

### Where the settings and secrets live

All state is in the volume mounted at `/data`:

| File                                                | Content                                                                     |
| --------------------------------------------------- | --------------------------------------------------------------------------- |
| `settings.json`, `settings.json.bak`                | The settings. Written atomically; the `.bak` is the previous version.       |
| `secret.key`                                        | The key of the secret encryption (created at the first start, mode 0600).   |
| `page-pin.bin`                                      | The hash of the PIN, encrypted. Deleting it resets the [PIN](#the-pin).     |
| one `*.bin` file per stored secret and per calendar | The secrets, encrypted with AES-256-GCM.                                    |
| `browser/`                                          | The browser profile of the webpage source (logins and cookies of the page). |
| `startup.json`                                      | Whether the server looks for updates.                                       |

`settings.json` can still be edited by hand while the container is stopped. A field the server cannot use falls back to its default on
its own; an own content source it cannot read stays in the file and is named on the page, where it can be deleted; a file that cannot be read at all is replaced by the `.bak`, and then by the defaults. The server always starts.
A damaged file is kept as `settings.json.broken` when the next change replaces it. To start anew, delete `settings.json` and `settings.json.bak`.

### Secrets: the page, variables or files

A key, token or password can be entered on the page. It is stored encrypted and **never shown again**: the page only says that one is
saved and offers to delete it. The API has no way to read a secret back.

A secret can also come from the environment, which is how a container is usually configured:

- `STEAM_API_KEY`, `OPENROUTER_API_KEY`, `UNRAID_API_KEY`, `DISCORD_BOT_TOKEN`, `PIHOLE_PASSWORD`, and `LHM_LOGIN` and `ADGUARDHOME_LOGIN` (each as `user:password`), and `BESZEL_LOGIN` (as `email:password`);
- `CUSTOMAPI_CONNECTION`, the address and the login of the **first** own content source as JSON (the forms are in [.env.example](../server/docker/.env.example)); the source itself is set up on the page, and the first one you set up takes this address. The other sources get theirs on the page only;
- or the same name plus `_FILE` with the path of a file, for Docker secrets (`STEAM_API_KEY_FILE=/run/secrets/steam_key`).

What the environment gives **replaces the stored value at every start**; leave the variables out to manage the secrets on the page.

The encryption protects backups and copies of the volume against casual reading. It does not protect against someone who holds the
volume **and** `secret.key`. To keep them apart, give the key as a Docker secret with `SECRET_KEY_FILE=/run/secrets/glimmer_key` (64
hexadecimal characters, for example from `openssl rand -hex 32`).

### What goes in `.env` and what in `compose.override.yaml`

`compose.yaml` is the same for every host and is not edited. What differs per host is set in two places that are not part of the image:

- `.env` (from [.env.example](../server/docker/.env.example)): values such as the display device, its group, the port and `MEDIA_DIR`.
- `compose.override.yaml` next to it: mounts only the host has, each read-only: drives for the Drives card (`/hostfs/<name>`), network
  adapters (`/hostnet/<name>`), further picture folders (`/media/<name>`) and `gpus: all`. Copy
  [compose.override.example.yaml](../server/docker/compose.override.example.yaml) and keep what you need; Compose merges it by itself.
  In the page, type the mounted path (for example `/media/pictures`) into the field of the source.

## The PIN

The page opens only with a PIN of 4 to 8 digits. There is one PIN for everybody, and it cannot be switched off.

- **Setting it up:** as long as there is no PIN, also after an update from a version without one, the display goes on with its content.
  Once somebody opens the page, it shows a code instead. Enter the code on the page, choose the number of digits and enter the PIN twice. The
  code is valid for 10 minutes; after five wrong entries there is a new one. Only someone who sees the display can set the PIN.
- **The display stays dark?** The code is also in the log: `docker compose logs glimmer`.
- **Staying signed in:** until 12 hours after you last opened the page or changed something, until you press **Sign out**, or until the container
  restarts. When the sign-in ends while the page is open, the login window covers it; what you typed into a form stays.
- **Changing it:** settings (gear icon) › **Change PIN**, with the current one. All other browsers are signed out.
- **Forgot it:** delete its file and restart. The settings and all keys stay, and the next visit shows a new code.

  ```sh
  docker compose exec glimmer rm /data/page-pin.bin
  docker compose restart glimmer
  ```

- **Wrong PINs:** after five, nobody can sign in for 30 seconds, and the wait doubles with every further one up to 15 minutes. A restart of the
  container ends the wait, but also signs everybody out.

Six digits are the default for a reason. Trying out all PINs takes about 50 days on average with four digits and about 14 years with
six, but only for a PIN that cannot be guessed: number sequences and years of birth are tried first.

## Update, backup, restore

Update:

```sh
docker compose pull
docker compose up -d
```

When the [changelog](../CHANGELOG.md) says that `compose.yaml` changed, download both files of [Start](#start) again. Your own settings are in `.env` and
`compose.override.yaml` and stay.

The volume is kept, so settings and secrets survive. A setting that an older file lacks gets its default.

Backup: stop the container so that no write is in flight, copy the volume, start it again.

```sh
docker compose stop
docker run --rm -v glimmer_glimmer-data:/data -v "$PWD":/backup debian:bookworm-slim \
  tar czf /backup/glimmer-data.tar.gz -C /data .
docker compose start
```

Restore into an empty volume with the reverse (`tar xzf ... -C /data`), then `docker compose up -d`. Files must belong to uid 10001
(`chown -R 10001:10001 /data` inside a throwaway container if they do not). Keep `secret.key` separate from the archive if you want the
encryption to mean something (see above). The volume name depends on the project name; `docker volume ls` shows it.

## The display

**Variant A (default).** `compose.yaml` maps one host device to `/dev/ttyACM0` with `devices:`. A reset or a replug of the display comes
back as `ttyACM0` on the tested host and the container follows. Two limits: Docker refuses to start the container while the display is
unplugged, and a display that comes back under another name (`ttyACM1`) needs a container restart; the page and the log say so.

**Variant B (search).** With `DISPLAY_PATH=auto` the server looks for the display itself. The container then starts without the display and
follows a renamed device. Some displays work **only** this way:

- the ones without a serial port (USB vendors `1cbe` and `4e58` and the HID displays `0416:5302`, `264a:2347`, `2516:023a`, `1d6b:0103` and the seven Corsair caps `1b1c:0c39`, `1b1c:0c33`, `1b1c:0c4e`, `1b1c:0c43`, `1b1c:0c42`, `1b1c:0c55`, `1b1c:0c57`, see the table in the [README](../README.md#supported-displays));
- Turing 2.1", 2.8", 5" and 8.8" V1.0: they sleep as one USB device and wake up as another.

Replace `devices:` with cgroup rules and a mount of `/dev` in `compose.override.yaml` (the lines are in the example file):

```yaml
services:
  glimmer:
    devices: !reset []
    device_cgroup_rules:
      - "c 166:* rmw" # serial displays (ttyACM)
      - "c 189:* rmw" # USB displays (/dev/bus/usb)
    environment:
      DISPLAY_PATH: auto
    volumes:
      - /dev:/dev
```

Only these two kinds of devices can be opened, but every device node of the host is **visible** in the container. That is why it is not
the default. Rule 189 covers every USB device the group of the container may write to; leave it out for a display with a serial port.

**USB displays need a udev rule on the host.** Linux needs no driver for them, but only root may write to a USB device. Save this as
`/etc/udev/rules.d/70-glimmer.rules`; any group except root will do (`dialout` exists on Debian):

```
SUBSYSTEM=="usb", ATTR{idVendor}=="1cbe", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="4e58", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="0416", ATTR{idProduct}=="5302", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="264a", ATTR{idProduct}=="2347", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="2516", ATTR{idProduct}=="023a", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="1d6b", ATTR{idProduct}=="0103", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="1b1c", ATTR{idProduct}=="0c39", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="1b1c", ATTR{idProduct}=="0c33", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="1b1c", ATTR{idProduct}=="0c4e", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="1b1c", ATTR{idProduct}=="0c43", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="1b1c", ATTR{idProduct}=="0c42", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="1b1c", ATTR{idProduct}=="0c55", MODE="0660", GROUP="dialout"
SUBSYSTEM=="usb", ATTR{idVendor}=="1b1c", ATTR{idProduct}=="0c57", MODE="0660", GROUP="dialout"
```

Then run `sudo udevadm control --reload-rules && sudo udevadm trigger` or replug the display. The search among serial devices was tested
with a real display; the USB displays and the ones that wake up as another device were tested with simulated devices only.

The HID displays are HID devices. The server detaches the HID driver of the host from them while it shows a picture and gives it back when it
closes the device. The rule of the Trofeo Vision names vendor and product, because other devices share the vendor ID; if another display was in
use, the server does not take this one by itself; change the display model or restart the container to use it. The rule of AIGO names the ID
`1d6b:0103`, which belongs to the USB gadget driver of Linux and may sit on other small boards too: the server takes such a device only where
its product name contains "Aigo", and leaves the rest alone. The rules of the Corsair caps name their product IDs, because the maker sells
other devices too; close iCUE first, only one program can use the display. The HID displays were tested with simulated devices only.

The kernel driver that the manufacturer of the BeadaPanel offers turns it into a monitor and keeps the device for itself. Glimmer cannot use the
display while that driver is loaded.

**A display that does not respond.** A panel that another program left in the middle of a picture ignores every command, even a reset.
Software cannot repair it: unplug the display briefly. The page says so.

**Simulated display.** `DISPLAY_PATH=simulated:3.5` needs no hardware and writes the picture to `/data/simulated.png`. It is what the tests
and a first look at the page use.

## Sensors of the host (LibreHardwareMonitor card)

The LibreHardwareMonitor source can show the host's own sensors instead of those of a Windows PC.

- CPU, memory and GPU of AMD and Intel are read from `/proc` and `sysfs`; an **NVIDIA** GPU needs the NVIDIA Container Toolkit
  (`gpus: all` in the compose file), which provides `nvidia-smi`.
- **Drives:** mount each drive read-only under `/hostfs/<name>`; `<name>` is the label on the card. Without a mount the card shows none.
  The host's root is never mounted.
- **Network:** in the default bridge network the container sees only its own adapter, so the Network card stays empty (the log says why).
  There are two ways to show the host's adapters:
  - **Mount the adapter read-only** (no host network needed): add `- /sys/class/net/eth0:/hostnet/eth0:ro` under `volumes:` for each adapter to
    show (`eth0` is the name on the host, see `ip link`). The card then shows the download and upload speed, the traffic since boot and, where
    the adapter reports a link speed, the utilization. The container gets read access to that one adapter's counters and nothing else of the
    host's network. `/api/diagnostics` lists the mounted adapters under `hostnet` (a value `null` means the file is not there). If the adapter disappears and comes back (a bridge that is rebuilt), restart the container.
  - Or use `network_mode: host` together with `HOST_NETWORK=true` and without `ports:` (the page then listens on `PORT` of the host). Mind
    the security note below.

In the bridge network, `.local` names usually do not resolve inside the container (no mDNS). Type the **IP address** or a DNS name of an
Unraid, Pi-hole, AdGuard Home, Uptime Kuma, Beszel or LibreHardwareMonitor machine. For the LibreHardwareMonitor source, "localhost" (or `127.0.0.1`) is not a network address
but means the host's own sensors, read directly; any other address connects to a LibreHardwareMonitor on that machine, with its port and login.
For Unraid, Pi-hole, AdGuard Home, Uptime Kuma and Beszel, "localhost" is the container itself. The Custom API refuses it.

## Behind a reverse proxy

Set these in `.env`:

| Setting         | Meaning                                                                                                                                                                                                        |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ALLOWED_HOSTS` | The names the page answers to besides `localhost` and IP addresses, e.g. `glimmer.example.org`.                                                                                                                |
| `PUBLIC_URL`    | The public address, e.g. `https://glimmer.example.org`. It is accepted as the origin of changes.                                                                                                               |
| `BASE_PATH`     | A path prefix such as `/glimmer`, when the proxy leaves it on the path. A proxy that cuts it needs nothing.                                                                                                    |
| `TRUST_PROXY`   | `true` to believe `X-Forwarded-Host` and `-Proto` of the proxy. The `Host` it sends must be known too: `localhost`, an IP address or a name in `ALLOWED_HOSTS` (also a Docker service name such as `glimmer`). |

The page uses a stream of server-sent events, so the proxy must not buffer it. An Nginx location that matches the above (**not tested
against a real Nginx yet**):

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;          # server-sent events (/api/events)
    proxy_read_timeout 1h;
}
```

The page asks for its [PIN](#the-pin) behind a proxy, too. A login of the proxy (basic auth, an identity-aware proxy) is an additional protection; you
then sign in twice. Open the page with HTTPS, so that the PIN travels encrypted.

## Security

**The page is protected by a [PIN](#the-pin).** Without it, the server answers with the login window and nothing else: no settings, no picture of the
display, no report. Whoever knows the PIN can change everything, put a website on the display and set keys. The PIN keeps other people
in your network out; it is not made for the internet. `GLIMMER_PORTS=127.0.0.1:8080:8080` plus a proxy with HTTPS and a login of its own is
the safe way to open the page further. Docker publishes ports by its own firewall rules, which **bypass `ufw` and similar host firewalls**:
a mapping `8080:8080` is open to the whole network whatever the host firewall says, so use `127.0.0.1:8080:8080` unless you want that.

The HTTP API under `/api/` is internal: it exists for the configuration page, and its requests and answers can change with any version.
The settings themselves are described above and in [sources.md](sources.md).

**What the PIN cannot do:**

- Over plain `http` the PIN and the cookie of the sign-in travel unencrypted. Someone who can read the traffic of your network can use them.
- The wait after wrong PINs counts for everybody, because Docker often shows the server only one address for all visitors. Someone in your network can
  therefore keep you from signing in for as long as they go on entering wrong PINs. Browsers that are signed in go on working, and the log
  has a warning about every wait.
- A browser sends the cookie to every service on the same host name, whatever its port. A service there that you do not trust could use it.
- Only a hash of the PIN is stored, encrypted like the other secrets. With the default `secret.key` in the same volume, someone who copies the whole volume
  can still try out a PIN this short. Keep the key outside with `SECRET_KEY_FILE`.

What the server does besides:

- Without a sign-in it answers only the login window, its script and styles, and `/healthz` (whether the server runs, nothing else). Other requests are
  refused before their body is read.

- It answers only requests whose `Host` is `localhost`, an IP address or a name in `ALLOWED_HOSTS` (a defence against DNS rebinding).
- A request that changes anything must be JSON, must come from the page's own origin (or `PUBLIC_URL`) and must not be marked
  cross-site by the browser. No CORS headers are sent, so another web page cannot call the API.
- The page is served with a strict Content-Security-Policy: its own script and styles only, no inline code.
- The reads of the API (`/api/state`, `/api/events`, `/api/diagnostics`, `/api/report`) answer GET only and refuse a request the browser marks as
  coming from another site. Browsers send that mark only over HTTPS and to `localhost`; over plain HTTP, every answer still carries
  `Cross-Origin-Resource-Policy: same-origin`, which keeps another site from embedding it.
- Secrets can be written and deleted, never read. They never appear in logs or error messages.
- A secret belongs to its address: when the address of Pi-hole, AdGuard Home, Beszel, Unraid or LibreHardwareMonitor (host, port or scheme) changes, the stored
  password, key or login of that source is deleted and has to be typed again. Otherwise anyone who can use the page could point the address
  at their own machine and let the server log in there. A secret saved while the address is still empty stays. A secret given by the environment
  (`PIHOLE_PASSWORD` and so on) is written again at every start for whatever address is saved then, so with such a setup everybody who knows the PIN can use it.
  While the content sources are not running, such an address cannot be changed, because the old secret could not be deleted.
- A request body is at most 64 KiB, that of an imported calendar file at most 5 MiB, one file at a time; the brightness is capped at 60 % no matter what is sent.
- The server and Chromium run as an unprivileged user (10001) without any capability. Only the start is root, for a moment: it reads the group of
  the display and changes to that user ([entrypoint.sh](../server/docker/entrypoint.sh)). The file system is read-only, and all capabilities are dropped except
  `SYS_CHROOT` (Chromium's sandbox needs it), `SETUID` and `SETGID` (the change of the user) and `KILL` (to stop the server). `no-new-privileges` is on, and
  the seccomp profile adds only what Chromium's sandbox needs.

- Setting up the webpage: one browser at a time, only while the webpage is on the display, only clicks, scrolling, text and a fixed list of
  keys. It ends 5 minutes after the last input and 30 seconds after the page was closed. What is entered is never logged.

**The login of a webpage is not protected from other users of the page.** Whoever knows the PIN can use **Set up page**
too and act on the webpage with the login that is saved there. Log in only with an account that may do no more than show the page. Over
plain `http` a password you type there travels unencrypted from your browser to the server; use a reverse proxy with HTTPS for that.

**What the page shows to everyone who is signed in.** `/api/state` returns the settings, including the addresses of the webpage source and
the RSS feeds. Keep no token in such an address (`?token=...`) unless only you know the PIN. Secrets are not part of it.
Your own content sources are part of it (names, paths, and the values that entries are found by or compared with); their addresses and logins are not.
The addresses and files of the calendars count as secrets: the page shows only their names (which come from the calendar or its file), but the picture of the display shows the events.
`/api/report` returns the end of the log, which holds no secrets, addresses or names.

**Accepted risks.** The webpage source and the addresses of Unraid, Pi-hole, AdGuard Home, Uptime Kuma, Beszel and LibreHardwareMonitor make the server fetch any address a
user of the page types, so anyone who knows the PIN can make the server connect to your LAN; the answers of the feed and calendar check
("unreachable", "not a feed") also tell which addresses and ports there answer. They can also keep its live-update places
(16) occupied, so that further pages get "Too many pages are open". A name that resolves to an internal
address is not caught. The Custom API goes further: whoever can use the page can put **every value of an answer** on a card and read it there, from any
address the container reaches, and can replace the address with one that does something when it is opened. It refuses loopback and link-local addresses, and the
stored address and login cannot be read back. The webpage source refuses loopback and link-local addresses, but not the server's own LAN address, and allows LAN addresses on
purpose, so that a dashboard on the home server can be shown. A page that reaches the server itself by a detour (a redirect, a WebSocket,
a frame) is no longer captured, and the log says so; what that page loaded before it was caught has been loaded, though. With `network_mode: host`, the host's loopback services are reachable and
the preview would show them; do not combine host networking with a PIN that you share.

For a server with a private certificate authority, give the container the CA with `NODE_EXTRA_CA_CERTS` (mount the file; Node does not
use the system store). Not tested.

## Other hosts

Only Unraid is tested; the rest are notes.

- **Unraid (the server OS):** works with the Compose file of this project. There is no container template for it yet. Containers there
  usually run as user `99` and group `100`; this image does not (it runs as uid 10001).
- **Synology:** the `cdc_acm` kernel module can be missing (`lsmod | grep cdc_acm`), then there is no `/dev/ttyACM0`.
- **Raspberry Pi and other ARM hosts:** there is an image for arm64, tested only by the CI with a simulated display.

## Build it yourself

From a clone of the repository, in `server/docker/`:

```sh
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

With `-f`, Docker Compose does not read `compose.override.yaml` by itself: add `-f compose.override.yaml` when you have one.

## Resources

Measured on a small x86 server with four cores, with the clock open and one capture per second: about
**158 MiB** of memory and **4.5 %** of one CPU core. The image takes about 630 MB on the disk (255 MB to download, amd64), most of it Chromium and Node. Other
sources, especially the webpage source with its own browser, will use more. Chromium does not use the container's
`/dev/shm`: it keeps its shared memory in anonymous memory (memfd), so `shm_size` makes no difference (checked with 512 MB and 1 MB). What
limits it is `GLIMMER_MEMORY`. Memory and CPU over a longer run are **not measured yet**.

## When something does not work

| The page says                                                                                             | Do this                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Forgot the PIN                                                                                            | [Reset it](#the-pin).                                                                                                                                                                                                                                    |
| No setup code on the display                                                                              | It is in the log, too: `docker compose logs glimmer`. The log also says why the display is dark.                                                                                                                                                         |
| The PIN could not be saved                                                                                | The data folder or the key file (`SECRET_KEY_FILE`) cannot be used; the log names the reason.                                                                                                                                                            |
| The display is not there                                                                                  | Cable, `ls -l /dev/ttyACM*` on the host, `DISPLAY_DEVICE` in `.env`. Restart the container after a rename. A display without a serial port, or one that sleeps, needs `DISPLAY_PATH=auto` ("The display" above).                                         |
| Another program is using the display port                                                                 | Only one program can use the display. `sudo fuser -v /dev/ttyACM*` on the host shows which one holds it; stop that one.                                                                                                                                  |
| The display does not respond                                                                              | Unplug it briefly.                                                                                                                                                                                                                                       |
| The configured path is not a serial device                                                                | `DISPLAY_PATH` points at something else; use `/dev/ttyACM0` or `auto`.                                                                                                                                                                                   |
| The content sources are not running on the server                                                         | Chromium could not start. Read the log (`docker compose logs glimmer`); check `cap_add` and the seccomp profile.                                                                                                                                         |
| A request is refused (host)                                                                               | The name in the address bar is not allowed: add it to `ALLOWED_HOSTS` (or use the IP address).                                                                                                                                                           |
| Saved, but the source could not start: ...                                                                | The reason follows; fix the entry or the service and press **Load** again.                                                                                                                                                                               |
| The container may not open the display                                                                    | The container takes the group of the display when it starts. Restart it with the display plugged in, or set `DEVICE_GID` in `.env` to what `stat -c %g /dev/ttyACM0` says on the host. A USB display needs the udev rule of [The display](#the-display). |
| The container keeps restarting and the log says "The data folder (DATA_DIR) cannot be created or written" | The folder mounted there must belong to uid 10001: `chown -R 10001:10001 <folder>`.                                                                                                                                                                      |
| The server refused the change because it does not know the address of the page                            | Behind a reverse proxy, set `PUBLIC_URL` to the address in the browser.                                                                                                                                                                                  |
| The log says "The key file of the secrets was missing and a new one was created"                          | The stored keys and passwords cannot be read any more, for example after a restore without `secret.key`. Put the old `secret.key` back and restart, or enter the secrets again on the page.                                                              |
| The log says "Chromium ended unexpectedly"                                                                | The server stops with exit code 1 and `restart: unless-stopped` starts it again. If it happens often, Chromium is probably short of memory: raise `GLIMMER_MEMORY`.                                                                                      |
| The server answered with an error                                                                         | Read the log (`docker compose logs glimmer`): it names the request and the cause. The same cause is logged once per hour.                                                                                                                                |
| The container is "unhealthy"                                                                              | `docker inspect --format '{{json .State.Health.Log}}' <container>` shows the reason of the last checks.                                                                                                                                                  |

The log is on stdout (`docker compose logs -f glimmer`); `LOG_LEVEL` is `error`, `warn`, `notice`, `info` (default) or `debug`;
`notice` shows the warnings and when an outage ended. The sensors the server can read are listed at
`/api/diagnostics` (a JSON download).
