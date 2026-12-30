#!/bin/sh
# Starts Glimmer as the user 10001, in the group the display has on this host (D132). Docker sets the groups of a
# container before it runs, and the group differs: 20 on Debian and Ubuntu, 16 on Unraid. So the container starts as
# root, looks at the display and gives root up before the server starts. DEVICE_GID (group_add) still counts.
set -eu

# Started as another user (`user:` in the compose file): there is nothing to give up and no group to add.
if [ "$(id -u)" -ne 0 ]; then exec "$@"; fi

display="${DISPLAY_PATH:-/dev/ttyACM0}"
if [ "$display" = auto ]; then
  display="$(echo /dev/ttyACM*)"
  # The displays without a serial port.
  for usb in /sys/bus/usb/devices/*; do
    # 0416 makes many other devices: the HID display needs vendor and product.
    case "$(cat "$usb/idVendor" 2>/dev/null):$(cat "$usb/idProduct" 2>/dev/null)" in
      1cbe:* | 4e58:* | 0416:5302 | 264a:2347 | 2516:023a | 1d6b:0103 | \
      1b1c:0c39 | 1b1c:0c33 | 1b1c:0c4e | 1b1c:0c43 | 1b1c:0c42 | 1b1c:0c55 | 1b1c:0c57)
        display="$display $(printf '/dev/bus/usb/%03d/%03d' "$(cat "$usb/busnum")" "$(cat "$usb/devnum")")"
        ;;
    esac
  done
fi

groups=10001
# Without quotes: a list of paths and of numbers. Never the group of root.
# shellcheck disable=SC2046,SC2086
for gid in $(id -G) $(stat -L -c %g $display 2>/dev/null || true); do
  if [ "$gid" -ne 0 ]; then groups="$groups,$gid"; fi
done

export HOME=/home/glimmer
if ! setpriv --reuid=10001 --regid=10001 --groups="$groups" true; then
  echo "The container cannot give up root: it needs cap_add SETUID and SETGID, as in the compose.yaml of this version." >&2
  exit 1
fi
exec setpriv --reuid=10001 --regid=10001 --groups="$groups" --inh-caps=-all "$@"
