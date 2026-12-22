#!/bin/bash
Xvfb :9 -screen 0 1440x900x24 +extension DAMAGE +extension Composite >/dev/null 2>&1 &
sleep 0.7
export DISPLAY=:9 NO_AT_BRIDGE=1 GDK_BACKEND=x11
exec python3 /work/run.py "$@" 2>&1 | grep -v -i "warning\|dconf\|MESA\|libEGL\|^$\|dbus" 
