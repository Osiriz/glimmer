/** Shared renderer constants. */

// Turing Smart Screen rev A runs at 115200 baud. CH340 chips can go higher,
// but the display firmware (like the Python original) is tuned for 115200.
// Tested 230400: small region updates work, but the initial full-frame sync
// corrupted — the panel's UART receiver overflows on sustained full-frame
// transfers. Keep 115200 for a reliable initial sync.
export const BAUDRATE = 115200;

/** How long to wait after the computer woke up before connecting (ms): the display starts anew and needs about the
 *  time of a reboot after a RESET. */
export const RESUME_SETTLE_MS = 5000;
