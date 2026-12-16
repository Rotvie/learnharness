#!/usr/bin/env bash
# Replaces the public debug signature of a built APK with the release key.
# sign-android.sh <built.apk> <signed.apk>
set -euo pipefail
: "${ANDROID_HOME:?}" "${LH_ANDROID_KEYSTORE:?}" "${LH_ANDROID_KEYSTORE_PASSWORD:?}"
export LH_ANDROID_KEYSTORE_PASSWORD
# Installed apps accept updates from this certificate only.
certificate=bc864681202ba21e12f3485713e2fd6f3ae88873140c944badbf14f50c74967b

apksigner=$(ls -d "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)
"$apksigner" sign --v4-signing-enabled false --ks "$LH_ANDROID_KEYSTORE" \
  --ks-pass env:LH_ANDROID_KEYSTORE_PASSWORD --out "$2" "$1"
signers=$("$apksigner" verify --print-certs "$2")
echo "$signers"
if ! grep -qi "$certificate" <<<"$signers"; then
  echo "The APK is not signed with the LearnHarness release key." >&2
  rm -f "$2"
  exit 1
fi
