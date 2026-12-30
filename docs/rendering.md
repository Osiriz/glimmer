# Rendering

How a picture gets from a content source onto the Turing Smart Screen 3.5" (Rev. A, CH340 USB serial), and what has been
learned about the hardware on the way. Everything is derived from the code in `src/`, its comments and measurements.
Statements that are not backed by code or by a measurement noted in the code are marked
**UNCLEAR**. See [architecture.md](architecture.md) for the module map, [decisions.md](decisions.md) (D4, D5, D6) for the
reasoning and [../AGENTS.md](../AGENTS.md) for the rules.

## 1. The hardware in short

| Property            | Value                                                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Panel               | Turing Smart Screen 3.5", Rev. A, 320x480 portrait (480x320 landscape)                                                               |
| Link                | USB, CH340 serial chip, VID/PID `0x1a86:0x5722`, USB serial number `USB35INCHIPSV2` (`deviceMatcher.ts`)                             |
| Serial settings     | 115200 baud, 8N1, hardware flow control (RTS/CTS) requested, 1 MiB buffer (`openSession` in `serialSession.ts`)                      |
| Direction           | **Write-only** for the 3.5". The panel never answers; there is no acknowledgement, no "frame drawn" signal, no read-back             |
| Pixel format        | RGB565, little endian, 2 bytes per pixel, no alpha                                                                                   |
| Unknown to the host | What the panel currently shows. After a start, a reconnect or a failed transfer the content is undefined                             |
| Brightness          | One byte, **inverted** (0 = brightest, 255 = darkest). The app caps it at 60 % (`BRIGHTNESS_MAX`, D9) to protect the panel from heat |

This page describes the Rev A panel, the only one that was tested. The other displays run through the same pipeline with another driver (D101); none of the values above were measured on them:

| Driver ([drivers/](../src/shared/display/drivers/)) | Displays                                                             | What differs                                                                                                                                                                                                   |
| --------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lcdRevA.ts`                                        | Turing 3.5", UsbPCMonitor 3.5", 5", 7"                               | the protocol of section 3; the UsbPCMonitor names its size (D100)                                                                                                                                              |
| `lcdRevB.ts`                                        | XuanFang 3.5"                                                        | 10-byte commands, big-endian pixels, 50 ms pause per rectangle, no reset, reverse orientations turned by the host                                                                                              |
| `lcdRevC.ts`                                        | Turing 2.1", 2.8", 5", 8.8" V1.0                                     | blocks of 250 bytes, BGRA pictures, sleeps and wakes up as another USB device                                                                                                                                  |
| `lcdRevD.ts`                                        | Kipye 3.5"                                                           | its own commands, no reset                                                                                                                                                                                     |
| `lcdWeAct.ts`                                       | WeAct 3.5"                                                           | its own commands, no reset                                                                                                                                                                                     |
| `lcdTuringUsb.ts`                                   | the displays with USB vendor `1cbe` (Turing/TURZX and Lian Li, D137) | no serial port: a DES-encrypted header and the whole picture as PNG or JPEG over a bulk endpoint; the picture limit and the clock command of the Lian Li products stand in `usb/turingUsbModels.ts`            |
| `lcdBeadaPanel.ts`                                  | BeadaPanel (USB vendor `4e58`)                                       | no serial port: one endless stream of whole RGB565 pictures, size and backlight over a second pair of endpoints (D134)                                                                                         |
| `lcdTrofeo.ts`                                      | Trofeo Vision 6.86" (USB `0416:5302`, HID)                           | greets the panel carefully, whole pictures as JPEG in blocks of 512 bytes, darkened pixels, the last picture repeated (D136)                                                                                   |
| `lcdTextPanel.ts`                                   | Thermaltake 6", Cooler Master Core LCD 6", AIGO Xingcanchen (HID)    | one text protocol (`usb/textPanels.ts` holds the differences as data), JPEG in 1000-byte slices, the Thermaltake dims by command, the others darken the pixels; AIGO keeps a heartbeat (D139)                  |
| `lcdCorsair.ts`                                     | Corsair LCD caps, seven USB IDs (`1b1c`, D140)                       | no greeting and no answer: a JPEG in 1016-byte slices, one output report (`02`) each, darkened pixels, the last picture repeated every second, round; what it shares with the text panels is in `jpegPanel.ts` |

A driver says in `capabilities` what its panel can do (dimming, reset, pixel format, partial pictures, the cost of a rectangle). `frameConverter.ts` makes the pixels in the format it asks for, `pixelDiff.ts` counts with its costs.

### Diagonals and pixels per inch

The app only works with pixels; the diagonal is known for the website and for calculations. It stands in the code as `inches`, beside the picture of the
display: `TURING_USB_MODELS` (all `1cbe` displays), `BEADA_MODELS`, `TEXT_PANELS`, `TROFEO_INCHES` and `CORSAIR_INCHES`, all in `src/shared/display/usb/`.

Pixels per inch = √(width² + height²) / inches. On a **round** display the diagonal is the diameter, so it is width / inches there.

| Display                                                 | Inches | Picture  | Pixels per inch | Note                |
| ------------------------------------------------------- | ------ | -------- | --------------- | ------------------- |
| Turing Smart Screen 3.5" and the other 320x480 displays | 3.5    | 320x480  | 165             |                     |
| BeadaPanel 3                                            | 3.5    | 480x320  | 165             |                     |
| BeadaPanel 4                                            | 4.3    | 800x480  | 217             |                     |
| BeadaPanel 5, 5C, 5P                                    | 5      | 800x480  | 187             |                     |
| BeadaPanel 5S                                           | 5      | 854x480  | 196             |                     |
| BeadaPanel 6, 6P                                        | 6.8    | 1280x480 | 201             |                     |
| Thermalright Trofeo Vision                              | 6.86   | 1280x480 | 199             |                     |
| Thermaltake 6" LCD Panel Kit                            | 6      | 1110x540 | 206             |                     |
| Cooler Master Core LCD 6"                               | 6      | 960x480  | 179             |                     |
| AIGO case screen                                        | 9.2    | 1920x462 | 215             | probable, see below |
| Corsair LCD caps, all seven                             | 2.1    | 480x480  | 229             | round               |

The diagonals are the ones the makers and shops name, rounded, so the density is only good to a few percent. For AIGO no source names one: other displays
with 1920x462 have 9.16" to 9.2" (Jonsbo DS916, Ocypus Sigma ES916, the darkFlash V92 of AIGO), and whether ours is the V92 is not known; its USB ID says
nothing, because it belongs to the Linux Foundation. BeadaPanel has more models than these, and a display does not say which one it is.

## 2. Pipeline overview

```
content source ──> scene canvas (offscreen, 320x480 or 480x320, opaque)
  test pattern       │   getImageData (RGBA)
  website            ▼
  gallery image   Rgb565Buffer.convert ──> RGB565 frame (whole frame, only when the scene changed)
  template card      │
                     ▼
              SendLoop.submit  (only the newest frame is kept)
                     │
                     ▼   inside the transfer: transferFrame()
              PixelDiff.update ──> "full" frame or "region" rectangles
                     │
                     ▼
              driver.displayPilImage  (Rev A: 6-byte header + chunked pixels, each write drained)
                     │
                     ▼
              Web Serial writer ──> CH340 ──> panel
```

| Step           | Module                                                                                                                        | What it does                                                                                                                                                                                                                                                             |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scene          | [scene.ts](../src/renderer/scene.ts), [sceneCore.ts](../src/renderer/sceneCore.ts)                                            | Owns the offscreen canvas, the test background, `captureFrame`, `transferFrame`, `renderDiff`                                                                                                                                                                            |
| Render loop    | [loop.ts](../src/renderer/loop.ts)                                                                                            | Draw tick once per second, then `renderDiff()`                                                                                                                                                                                                                           |
| Conversion     | [rgb565.ts](../src/shared/display/rgb565.ts)                                                                                  | RGBA to RGB565 little endian into one reusable `Uint16Array` (no per-frame allocation)                                                                                                                                                                                   |
| Diff           | [pixelDiff.ts](../src/shared/display/pixelDiff.ts)                                                                            | Compares the desired frame with the believed device content, emits dirty regions or one full frame                                                                                                                                                                       |
| Frame dropping | [sendLoop.ts](../src/shared/display/sendLoop.ts)                                                                              | Serialises transfers, keeps only the newest pending frame, retries transient errors                                                                                                                                                                                      |
| Transfer chart | [transferHistory.ts](../src/shared/display/transferHistory.ts), [transferChart.ts](../src/renderer/controls/transferChart.ts) | `transferFrame` records every transfer (kind, rectangles, bytes with 6-byte headers, write time, failed attempts too); the chart under the preview and the Speed column of the telemetry shows their throughput. Measured on the host side only: the panel never answers |
| Protocol       | [lcdRevA.ts](../src/shared/display/drivers/lcdRevA.ts)                                                                        | Rev-A commands, transaction queue, chunking, drained writes                                                                                                                                                                                                              |
| Session        | [connection.ts](../src/renderer/connection.ts), [initSequence.ts](../src/shared/display/initSequence.ts)                      | Port open/close, init order, reset, reconnect                                                                                                                                                                                                                            |

The preview in the app window is the same scene canvas, so what the user sees is pixel-identical to what is sent (the preview
only scales by an integer divisor, never by a fraction; `resizePreview` in `scene.ts`).

## 3. Serial protocol (Rev A)

A 1:1 port of `library/lcd/lcd_comm_rev_a.py` (D6). Every command starts with the same **6-byte header**, packed from the
rectangle corners and a command code (`header`):

```
byte 0   x  >> 2
byte 1   ((x & 3) << 6) + (y >> 4)
byte 2   ((y & 15) << 4) + (ex >> 6)
byte 3   ((ex & 63) << 2) + (ey >> 8)
byte 4   ey & 255
byte 5   command code
```

`x`, `y` are the top-left corner, `ex`, `ey` the **inclusive** bottom-right corner (10-bit coordinates: the largest value is
479, so everything fits). Pure commands (screen on/off, brightness, reset, clear) pass zeros for the rectangle and use `x` as the
argument where one is needed (brightness).

| Code | Command           | Payload / notes                                                                                                                                                      |
| ---- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 101  | `RESET`           | Reboots the panel; the USB device drops and re-enumerates (section 8)                                                                                                |
| 102  | `CLEAR`           | Clears the panel. Only honoured in portrait (panel quirk), so `clear()` forces portrait, clears, then restores the previous orientation. Not used by the running app |
| 108  | `SCREEN_OFF`      | Header only. Sent before the port closes (section 8)                                                                                                                 |
| 109  | `SCREEN_ON`       | Header only                                                                                                                                                          |
| 110  | `SET_BRIGHTNESS`  | `x` carries `round(255 - level / 100 * 255)`                                                                                                                         |
| 121  | `SET_ORIENTATION` | **16 bytes**: the header, then `orientation + 100`, width (big endian, 2 bytes), height (big endian, 2 bytes), rest zero                                             |
| 197  | `DISPLAY_BITMAP`  | Header with the target rectangle, followed by exactly `w * h * 2` bytes of RGB565 little endian, row by row                                                          |

Orientation codes: 0 portrait, 1 reverse portrait, 2 landscape, 3 reverse landscape. Width and height in the orientation
command are the size of the panel for the portrait pair (320/480 for the 3.5") and the swapped size for the landscape pair
(480/320). The size comes from `LcdCommRevA.initSize()` and `state.displaySize` (D49); the rest of this page describes the 3.5".

### Bitmap transfer

`displayPilImage(rgb565, x, y, w, h)`:

1. Validates the rectangle (non-negative origin, positive size, inside the current display size) and the payload length
   (`w * h * 2`); anything else throws before a byte is written.
2. Copies the payload (`slice()`), because the caller's conversion buffer is reused for the next frame while this async
   transfer is still running. Without the copy one transfer could mix pixels of two frames.
3. Inside **one transaction** of the queue: writes the header (unpaced), then the pixels in chunks of `display width x 8` bytes
   (2560 bytes in portrait, 3840 in landscape). There is no wait afterwards (section 5). In **drain
   mode** (on for every session, D26) every write, commands included, is drained before the next one, so each becomes its own USB
   transfer (section 5, "Drained writes").

The queue (`PanelTransactions.run`) is strictly serial: a brightness command can never end up in the middle of a bitmap, and the next
transfer never starts before the previous one has been transmitted. A failed transaction does not poison the queue;
the error goes to the caller only.

Small commands (screen on, brightness, orientation, reset) are paced: after the write the code waits their own line time
(`bytes x 10 / 115200`, about 0.5 ms for 6 bytes) because cheap panels drop back-to-back commands.

## 4. What gets sent: PixelDiff

At 115200 baud the link is the bottleneck by two orders of magnitude (section 5), so the app never sends more than it must.
The producer hands over the **complete desired frame** every tick; `PixelDiff` finds what differs from the believed device content.

1. **Compare** the new frame with the device buffer. For even widths two pixels are compared per 32-bit word. For every row only the
   leftmost and rightmost changed column is remembered (two reusable `Int16Array` buffers, reset per call).
2. **Merge** vertically adjacent changed rows into bands. A band is one rectangle spanning the union of the column ranges of
   its rows. This is deliberately coarse: a changed pixel at the far left in one row and one at the far right in the next row
   give one full-width band of two rows. It keeps the number of 6-byte headers and of transactions small.
   **Tiles** (`merge: "tiles"`, the app's default since D26): changed 8x8 tiles are grouped into runs per
   tile row, identical runs are joined vertically and every rectangle is cut to its changed rows. Changes far apart in the
   same rows then stay separate rectangles (about 4x fewer bytes for a typical card update). More than `MAX_TILE_REGIONS`
   (64) rectangles fall back to bands. Verified on a panel with `scripts/cdp-hwtest.mjs`.
3. **Align** every rectangle to 8 pixels: `x` is rounded down and the right edge up to the next multiple of 8 (clamped to the
   frame). The alignment is extra pixels of the real frame, never padding, so it is always correct. It was added as a
   _hypothesis_ against the row shifts seen on the panel; whether it is what fixes them is **UNCLEAR** (the code comment says the
   UI must verify it). It costs a few bytes at most.
4. **Choose** the transfer. A full frame (one `DISPLAY_BITMAP` for the whole display) is sent when any of these holds:
   - it is the first update (`firstUpdate`: the panel may hold leftovers of a previous run, so blank is never assumed),
   - the summed wire cost of all regions (`w x h x 2 + 6` per region) is at least that of one full frame (a heavily fragmented
     change).

   Otherwise the regions are sent as separate bitmap commands. The share of the changed area plays no role:
   the time depends on the bytes only (section 5, D87).

5. **Commit.** The diff moves its device buffer to the new frame **when `update()` is called**, not when the bytes arrived.

Consequences of step 5, which the rest of the design depends on:

- `update()` is only ever called from `transferFrame`, i.e. inside the `SendLoop` transfer. Frames that `SendLoop` drops never reach
  the diff, so the baseline can not drift away from what was actually sent. Frame dropping and diffing therefore compose safely.
- A failed transfer leaves the device buffer ahead of the panel. A retry of the same frame would find "no difference" and send
  nothing, leaving the failed rectangles stale. `transferFrame` therefore calls `invalidate()` on every error, which forces the
  next update to be a full frame.
- A fresh baseline (`resetPixelDiff`) is created after connect, after an orientation change and when a website is (re)loaded,
  and always means one full frame.
- `synchronize(frame)` can seed the baseline with a frame that is known to be on the panel. The running app does not call it
  (only tests do); the first frame after a connect is always a full frame.

### Typical sizes

| Case                          | Bytes on the wire | Time at the line rate |
| ----------------------------- | ----------------- | --------------------- |
| Full portrait frame (320x480) | 307,200 + 6       | 26.7 s                |
| A 5 KiB region                | 5,120 + 6         | 0.44 s                |
| A 6-byte command              | 6                 | 0.5 ms                |

The time is `bytes x 10 bits / 115200`. This is a **theoretical** figure; see the next section for what the hardware really does.

## 5. Timing and flow control

### Drained writes: the cause of the shifted images (D26)

`port.write()` resolves once the data is in Web Serial's buffer; Chromium then hands the bytes to the OS in transfers of any size,
merging and splitting our writes depending on timing. The panel is USB-native (a full frame paints in about **2.3 s**, about 130 KB/s,
far above what 115200 baud would allow) and its firmware evidently handles every USB transfer on its own: with merged writes about
25 to 40 % of full frames came out shifted, at random positions, often by a single pixel, independent of content and of any wait
(hardware test, 2026-12-06). Drain mode closes the writer after every write, which resolves once the data has been transmitted, and
takes a new one, so each command, header and chunk is its own transfer. With it,
0 of 15 full frames were shifted. The transport supplies `drain()` (`openSession` in `serialSession.ts`).

### The panel takes 160 KB/s, however the bytes are split (D87)

Measured on a Rev A panel (2026-12-22, pyserial on Windows, every write flushed): a full frame takes 1920 ms with chunks of 320 bytes
as well as of 30,720 bytes, and 32 rectangles take as long as one of the same total size. The time of an update is `bytes / 160,000` seconds;
a header or one more write costs nothing measurable. So only fewer bytes make an update faster, not other chunks.

### No wait after a transfer (D26)

`port.write()` in Web Serial resolves when the data has been accepted into the port's buffer (1 MiB here), not when it has
left the wire, and the panel sends nothing back. The app used to compensate with a wait after every bitmap: the line time
(`bytes x 10 x 1000 / 115200`), capped by the setting "Max. wait after transfer" (default 6 s), later scaled by the share of a full
frame. Drain mode makes that wait redundant: each write already resolves only after it has been transmitted, and the transaction
queue starts the next transfer only afterwards. The hardware test confirmed it: without any wait, 12 full frames, 3 tile updates
and 3 stress sequences (30 updates each) were all correct (2026-12-06). The wait, its setting and the alternative wait models were
therefore removed; saved settings of older versions still carry the value, which is ignored on load and dropped by the next save.

Before D26 a full frame occupied the pipeline for the 6 s cap and a region of 11.5 KB for 1 s; now a full frame takes about 1.9 to
2.3 s and the same region a few hundredths of a second. The 27 s figure (still quoted in D4 and in comments in `pixelDiff.ts`) is
the theoretical wire time and never applied to this USB-native panel. Some comments in `pixelDiff.ts` describe older states
(full frames "not paced").

### Baud rate

115200 is fixed (D5, `constants.ts`). **230400 was tested**: small region updates worked, but the initial full-frame sync came
out corrupted. The explanation recorded in the code is a UART receiver overflow of the panel on sustained full-frame transfers
(the panel's firmware is tuned for 115200). Hardware flow control is requested when opening the port
(`rtscts`); if the driver refuses it, the port is opened without it and a warning is logged. Whether
the CH340 driver on Windows really honours RTS/CTS toward this panel is **UNCLEAR**.

### Corruption seen when frames were not paced

An earlier variant sent full frames back to back without the settle wait. That produced pixel corruption in website mode
(comment in `pixelDiff.ts`), which was explained as a flooded UART buffer and led to the settle wait, the full-frame threshold
and the wire-cost check. The D26 test points at merged USB transfers instead; with drained writes the settle wait is gone, the
wire-cost check stays because it saves transfer time, and the threshold was removed (D87).

## 6. Frame production and when a frame is sent

The draw tick runs **once per second** (`startAnimation` in `loop.ts`) and is decoupled from sending, so the preview never
freezes while a transfer is running. Per source:

| Source                             | How the scene is filled                                                                                          | When a frame is submitted                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Test pattern                       | Static background (grid, rulers, swatches) built once, plus a clock redrawn each second on a restored background | Every tick; the diff reduces it to the clock region                 |
| Gallery                            | Image drawn with contain or cover scaling (`fitImage`); next image is preloaded                                  | Every tick; unchanged image means "no difference", nothing is sent  |
| Website                            | Main process captures the page, the renderer paints it into the scene                                            | Only when the capture reports a change (dirty flag)                 |
| Steam, OpenRouter, Unraid, Weather | The template view paints a card, then reports `rendered`; the renderer captures it                               | On `rendered` only; there is no capture polling for templates (D14) |

The template views (every card, D53) and the website (D54) render offscreen: a `BrowserWindow` with `offscreen: true` that is
never shown, exactly as large as the display in the current orientation, at a device scale factor of 1
([offscreenWindow.ts](../src/main/offscreenWindow.ts)). Its capture is therefore the display's own pixels, whatever the size of
the preview box (half the 7") and the scaling of the monitor, and the preview is always the scene canvas with that frame. No
native view is shown over the preview box. A website is set up (login, cookie banner) in a separate, visible window where the
page lays out at the display's size and the window scrolls it when it is smaller (**Set up page**, D55); after it is closed the
display page loads again with the cookies of the setup.

### Capturing a page (website and cards)

1. `capturePage()` of the offscreen window in the main process ([frameCapture.ts](../src/main/frameCapture.ts)). The page's
   surface may not exist right after a navigation (`UnknownVizError`), so the call is retried every 250 ms for up to 4 s. A
   capture of another size than the window (the moment after a turn or after another display was connected) is not used;
   the capturer waits for the new size. The size is compared, not the shape: the 5" and the 7" in portrait differ in shape
   by less than 1.5 %.
2. The image already has the display's size (scale factor 1, the default of offscreen rendering since Electron 42) and is
   used as it is; an image at most 2 pixels off per side (rounding of the window size) is scaled to the window's content
   size.
3. The raw bitmap is **BGRA on Windows** (electron#12625). It is compared byte for byte with the previous capture in the main
   process; an unchanged page returns `{ changed: false }` and transfers nothing over IPC.
4. The renderer swaps R and B into an RGBA `ImageData`, draws it through a scratch canvas and scales it into the scene
   (`drawImage` to the frame size), marks the frame dirty and sends it right after the capture (`sendChangedFrame`, D96); a frame that
   cannot go out yet stays marked and the next tick sends it. An aspect ratio mismatch is logged once
   because it would distort the picture.

The offscreen windows do not depend on the main window: it is hidden for real when it goes to the tray (`trayWindow.ts`), in
every mode, and a minimised window changes nothing (D54 removed the "ghost" window of D11 and the window wake of D47). Background
throttling is switched off for the main window (the canvas modes and the send loop) and for the offscreen pages. Windows display
changes, sleep and exclusive-fullscreen games can freeze the compositor; the app then invalidates all pages and re-captures
(`display:changed`). The diff baseline stays: Windows reports such a change at every start of the app, and the panel still shows
what was sent. Only the Sync button sends the whole frame again.

### Hold-off after a screen switch

After switching to a view-based screen the page needs time to paint. Until then no frame goes to the device; otherwise the panel
would briefly show black or only the background colour, and every such flash can cost a full-frame transfer.

- **Card:** `holdForCard` waits for the first card the page reports as painted (`cardPainted`). That signal can be a moment ahead of
  the picture a capture gets, so the hold ends `CARD_SETTLE_MS` (150 ms) later with a new capture, and one more capture a second later
  checks it (an unchanged one costs nothing). A source that has nothing to show after `CARD_WAIT_MS` (5 s) replaces the old picture anyway. Another mode ends the
  wait (`endCardHold`).
- **Webpage:** it does not say when it is finished, so `holdDeviceFrames` waits a fixed `VIEW_SETTLE_MS` (1000 ms).

When a hold ends by time, a fresh capture is taken and sent, but only if the scene already holds a captured frame. A view mode with no captured frame yet never sends its black placeholder (`viewFrameDrawn`, checked in `renderDiff`).

### Round displays (D142)

The driver says `capabilities.round`; the card page gets it over its bridge (`onRound`), never from the size, since square displays of 480x480 exist. `fitToDisplay` then sets `data-round` on the root element and scales by the 480 pixels the round views are drawn for. A change of the shape alone is passed on as a resize, so the page draws itself again. The frames that are sent stay square; the panel cuts the corners.

### Orientation

`applyOrientation` sends `SET_ORIENTATION` and recreates the scene and the diff baseline at the new size, so the first frame after
a flip is a full frame. A view mode keeps its captured frame when only the direction flips at the same size (portrait to reverse
portrait), because resizing the canvas would clear it and an unchanged page is not captured again. The panel only honours
`CLEAR` in portrait; the app does not use `CLEAR`.

## 7. Transfer errors and the send loop

`SendLoop` guarantees: at most one transfer at a time, a queue depth of at most one, newest frame wins.

- **Transient error** (anything except the cases below): the same frame is retried after exponential backoff (1 s, 2 s, 4 s), at
  most 3 times in a row, unless a newer frame has arrived meanwhile (the newer one replaces it). The failed transfer has
  invalidated the diff, so the retry is a full frame.
- **Fatal error** (`NetworkError`, `InvalidStateError`, i.e. USB gone or port closed): the loop stops and reports through
  `onFatalError`, which starts the reconnect flow. Retries exhausted count as fatal.
- `flush()` / `isBusy` let other code wait for an idle pipe (disconnect, source switcher, which waits up to 120 s).

## 8. Session lifecycle

**Open** (`openSession`): open at 115200 with a 1 MiB buffer and hardware flow control, take the writer, **drain the readable
side** (the protocol is write-only, but an unread Web Serial stream can stall the port), create the driver (`createSerialDriver`) and the `SendLoop`.

**Init sequence** (`runInitSequence`, paced because cheap panels drop back-to-back commands):

```
[optional: RESET -> close session -> wait 5 s -> wait for the port to reappear (up to 10 s) -> reopen]
SCREEN_ON ─ 150 ms ─ SET_BRIGHTNESS ─ 150 ms ─ SET_ORIENTATION ─ 200 ms ─ SET_ORIENTATION ─ 200 ms
```

The orientation is sent **twice** because some panels need it again after the power-on ramp. Then the baseline is reset and the
first (full) frame goes out.

**Reset.** `RESET` reboots the panel and drops the USB link; the `SerialPort` that sent it is dead afterwards, so everything after
a reset must run on a freshly opened session. The reset is sent only for an **automatic reconnect after an unplanned loss**
(the panel may hold garbage) and **at most once per loss episode**, otherwise the reset itself would trigger the next reconnect
(D8). A manual connect never resets. The order is: reset, close, wait 5 s, reopen.

**Loss and reconnect.** A `disconnect` event or a fatal send error tears the session down and schedules a reconnect with
exponential backoff and jitter (1 s up to 15 s, plus or minus 20 %). Only ports that were granted before are used; the Web Serial
chooser needs a user gesture and appears only on a manual connect (D8). The USB `disconnect` listener is attached only after a
successful init, so the reset's own USB drop never reaches the loss handler. Windows suspend closes the session cleanly; nothing connects
by itself until 5 s after the resume, then the app reconnects (D94).

**Disconnect.** The running transfer finishes, `SCREEN_OFF` goes out, and after 50 ms reader, writer and port are released
(a locked port would make `close()` throw). `SCREEN_ON` of the next init sequence turns the screen on again. The server does the same on stop.

## 9. Colour conversion

`Rgb565Buffer.convert` packs `(r >> 3) << 11 | (g >> 2) << 5 | b >> 3` per pixel and stores it little endian (the platform
byte order of the `Uint16Array`; all supported targets are little endian). Alpha is ignored, so the scene must be opaque:
every source paints a black base first. The low bits are simply dropped (no dithering), so smooth gradients can band on the panel.
The result is checked **byte for byte** by `rgb565.golden.test.ts`, which compares
against a recorded fixture (`src/shared/display/fixtures/rgb565-golden.json`: all 256 values per channel, edge colours and
seeded noise with random alpha). `scripts/gen-rgb565-golden.py` regenerates the fixture.

### Dark mode (D74)

While the dark mode is active (settings `darkModeEnabled`, `darkModeFrom`, `darkModeTo`, local time), the frame for the panel is darkened **once, right
before the RGB565 conversion**, so no source and no card knows about it: `captureFrame` (sceneCore.ts) runs `darkenPixels`
(`shared/display/darkMode.ts`) over the `ImageData` it has just read; the server does the same per picture in `DisplayEngine`
(`darkenedCopy`, the picture of the source is kept). Every pixel becomes a grey (weights 54/183/19 of 256, the brightness the eye sees);
up to 128 it is unchanged, above that the rest is compressed so that white ends at 200 (about 78 %). The scene canvas and the cards stay in colour.
The loop (once a second) sends the frame again when the mode starts or ends, also for a view mode whose page did not change; the diff then finds
every pixel changed and sends a full frame. The preview canvas of the app gets a CSS filter (`grayscale` and `brightness`) that only
approximates the grey; the preview of the server page is the darkened picture itself.

### Against image retention (D97)

While `sceneState.retentionRunning` is set, `renderDiff` sends nothing and only marks the frame. `controls/imageRetention.ts` hands full
white and full black frames to the same `SendLoop` instead, the next one only when the last is through (about 2 s each, so 25 to 30 in
the minute). They go through the pixel diff, so its baseline stays right and the content afterwards needs no reset.
The minute itself is `RetentionRun` in `shared/display/imageRetention.ts`, used by both variants. On the server `DisplayEngine` keeps the newest picture meanwhile and sends it at the end.

## 10. Findings at a glance

1. **The link is the bottleneck, not the CPU.** The panel takes about 160 KB/s (D87), a full frame of 307 KB
   about two seconds; converting and comparing a frame in JavaScript takes milliseconds. Hence diff, regions and frame dropping.
2. **There is no feedback from the panel.** The host must keep its own model of the screen (`PixelDiff`) and must invalidate it
   on any doubt (failed transfer, new session, orientation change).
3. **Each write must be its own USB transfer.** Merged writes shift the picture at random (25 to 40 % of full frames); drain mode
   fixes it (D26). Waits, pacing and content do not matter for this.
4. **The panel is USB-native:** a full frame paints in about 2.3 s, so the baud rate does not limit it and the theoretical 27 s
   never applied.
5. **230400 baud broke the initial full-frame sync** in an earlier test (explained as receiver overflow at the time). Since that
   test used merged writes, the explanation is **UNCLEAR**; 115200 stays.
6. **Back-to-back full frames corrupted pixels** before D26 (most likely the same merged transfers as in item 3). Large
   changes are still not "free", which is why the full-frame decision also looks at wire cost.
7. **Commands need gaps.** Orientation is sent twice, init commands are spaced by 150 to 200 ms.
8. **`CLEAR` only works in portrait**; `RESET` kills the USB session and needs a 5 s wait plus a reopen; brightness is inverted.
9. **8-pixel alignment of regions** is an unproven countermeasure against row shifts (the optional `unaligned` hardware test step
   can settle it now that the real cause is known).
10. **`capturePage()` of a native view needs a composited window** (the reason for the ghost window of D11 and the wake of D47). Since D53 and D54 nothing is captured from a native view; the cards and the website render offscreen and need no window on screen.
11. **A capture right after a resize can still have the old size**: scaling it to the new size would stretch the picture. `frameCapture.ts` compares the size of the capture with the window's content size (2 pixels of rounding allowed; not the shape, which is almost the same for the 5" and the 7" in portrait), never returns a mismatch and retries until the page has rendered at the new size.

## 11. Rules for changes

- Do not raise `BAUDRATE` without a test on a real panel (D5).
- Keep drain mode on (D26); it is what makes a wait after a transfer unnecessary. Changes to the transport (chunk size, buffer size, writer handling) need a run of
  `scripts/cdp-hwtest.mjs` with repetitions on a real panel.
- Any code path that can fail after `PixelDiff.update()` must call `invalidate()` (as `transferFrame` does).
- Never write to the serial port bypassing the `LcdCommRevA` transaction queue; a command inside a bitmap corrupts the frame.
- After protocol and conversion changes run `drivers.golden.test.ts` and `rgb565.golden.test.ts` (D6).
- Keep the brightness cap (D9).
- Pure decisions belong in DOM-free modules (`sceneCore.ts`, `pixelDiff.ts`, `sendLoop.ts`, `initSequence.ts`); new logic modules
  are covered at 100 % by default; only thin wiring may be excluded in [vitest.config.mts](../vitest.config.mts) ([testing.md](testing.md)).
