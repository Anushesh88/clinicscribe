#!/usr/bin/env bash
# Rebuilds docs/pitch/ClinicScribe-deck.pdf from docs/pitch/deck.html with headless Edge or Chrome.
# Usage (from anywhere, Git Bash on Windows, or Linux/macOS):  bash docs/pitch/build-deck.sh
# Override the browser with:  BROWSER="/path/to/chrome" bash docs/pitch/build-deck.sh
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
HTML="$DIR/deck.html"
PDF="$DIR/ClinicScribe-deck.pdf"

if [ -z "${BROWSER:-}" ]; then
  for b in \
    "/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
    "/c/Program Files/Microsoft/Edge/Application/msedge.exe" \
    "/c/Program Files/Google/Chrome/Application/chrome.exe" \
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    "$(command -v microsoft-edge 2>/dev/null || true)" \
    "$(command -v google-chrome 2>/dev/null || true)" \
    "$(command -v chromium 2>/dev/null || true)"; do
    if [ -n "$b" ] && [ -x "$b" ]; then BROWSER="$b"; break; fi
  done
fi
[ -n "${BROWSER:-}" ] || { echo "No Edge/Chrome found. Set BROWSER=/path/to/browser." >&2; exit 1; }

PROFILE="$(mktemp -d)"
trap 'rm -rf "$PROFILE"' EXIT

if command -v cygpath >/dev/null 2>&1; then
  # Windows (Git Bash): the browser needs Windows-style paths.
  PDF_ARG="$(cygpath -w "$PDF")"
  URL="file:///$(cygpath -m "$HTML")"
  PROFILE_ARG="$(cygpath -w "$PROFILE")"
else
  PDF_ARG="$PDF"
  URL="file://$HTML"
  PROFILE_ARG="$PROFILE"
fi
URL="${URL// /%20}"

rm -f "$PDF"
"$BROWSER" --headless=new --disable-gpu --no-first-run --no-default-browser-check \
  --user-data-dir="$PROFILE_ARG" --no-pdf-header-footer \
  --print-to-pdf="$PDF_ARG" "$URL" >/dev/null 2>&1 || true

[ -s "$PDF" ] || { echo "PDF was not created: $PDF" >&2; exit 1; }
echo "Wrote $PDF ($(wc -c < "$PDF") bytes)"
