#!/bin/bash
# Runs every flow listed in .maestro/config.yaml with a single Maestro startup.
#   bash .maestro/run.sh                                  # everything
#   bash .maestro/run.sh .maestro/catalog/save-fabric.yaml  # just these files
# Needs a booted simulator with the app installed, and `npm start` running.
# Output, logs and failure screenshots go to .maestro/results (not in git).
cd "$(dirname "$0")/.." || exit 1

if ! curl -s -m 5 http://localhost:8081/status | grep -q running; then
  echo "The project isn't running. Start it in another terminal with: npm start"
  exit 1
fi

OUT=.maestro/results
rm -rf "$OUT" && mkdir -p "$OUT" && echo '*' > "$OUT/.gitignore"

# PIPESTATUS keeps Maestro's own pass/fail code; tee would otherwise hide it.
maestro ${PHONE:+--device "$PHONE"} test --debug-output "$OUT" --flatten-debug-output "${@:-.maestro}" 2>&1 | tee "$OUT/summary.txt"
exit "${PIPESTATUS[0]}"
