#!/bin/bash
# Drives the installed app and then checks in the database what it left there. Called inside the emulator step of CI.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="${1:?Usage: run.sh apk folder}"; shots="${2:?Usage: run.sh apk folder}"
mkdir -p "$shots" && cd "$shots"
adb install "$out" || exit 1
adb shell settings put global hide_error_dialogs 1
adb logcat -c
maestro test --format junit --output report.xml --test-output-dir "$shots/run" "$here/first-day.yaml"; result=$?
find "$HOME/.maestro/tests" -name "*.png" -exec cp {} . \; 2> /dev/null
adb exec-out screencap -p > last.png
adb logcat -d -s AndroidRuntime:E ReactNativeJS:V ReactNative:E > log.txt
# Two sales were made, one of them without internet, and one payment of 300.
sql() { psql -h 127.0.0.1 -U postgres -At dokanos_mobile -c "$1"; }
echo "sales in the last hour: $(sql "select count(*) from sales where created_at > now() - interval '1 hour' and synced_at is null and total = 52") online, $(sql "select count(*) from sales where synced_at is not null") offline"
[ "$(sql "select count(*) from sales where synced_at is not null and total = 12")" = 1 ] || { echo "The offline sale did not arrive exactly once."; result=1; }
exit $result
