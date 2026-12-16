#!/usr/bin/env bash
# Builds an APK for phones and signs it with the release key. Gradle's own
# output carries the public debug key, so it is re-signed and checked here.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?}" "${JAVA_HOME:?}" "${LH_ANDROID_KEYSTORE:?}" "${LH_ANDROID_KEYSTORE_PASSWORD:?}"
export LH_ANDROID_KEYSTORE_PASSWORD

read -r version code < <(node -p 'const e=require("./app.json").expo; `${e.version} ${e.android.versionCode}`')
apksigner=$(ls -d "$ANDROID_HOME"/build-tools/*/apksigner | sort -V | tail -1)
name="LearnHarness-$version-$code.apk"

npx expo prebuild --platform android --clean --no-install
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a --console=plain)

mkdir -p dist
"$apksigner" sign --ks "$LH_ANDROID_KEYSTORE" --ks-pass env:LH_ANDROID_KEYSTORE_PASSWORD \
  --out "dist/$name" android/app/build/outputs/apk/release/app-release.apk
certificate=$("$apksigner" verify --print-certs "dist/$name")
if grep -q "CN=Android Debug" <<<"$certificate"; then
  echo "Refusing an APK signed with the debug key." >&2
  exit 1
fi
(cd dist && shasum -a 256 "$name" | tee "$name.sha256")
echo "$certificate"
