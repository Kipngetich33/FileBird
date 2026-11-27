#!/bin/sh
# Runs a command inside what an Ubuntu desktop login provides: a D-Bus session,
# an unlocked Secret Service keyring (gnome-keyring), and an X display (Xvfb).
#
#   test/linux/desktop-session.sh npm run smoke
#
# The keyring lives in a throwaway XDG_DATA_HOME, so every run starts empty.
set -eu

if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
  exec dbus-run-session -- "$0" "$@"
fi

export XDG_DATA_HOME="${XDG_DATA_HOME:-$(mktemp -d)}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-$(mktemp -d)}"
chmod 700 "$XDG_RUNTIME_DIR"
# A login keyring with a known password, unlocked, as the desktop's login does.
printf 'bridgex-test' | gnome-keyring-daemon --unlock --components=secrets >/dev/null

exec xvfb-run --auto-servernum --server-args='-screen 0 1600x1000x24' "$@"
