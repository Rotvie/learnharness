const { AndroidConfig, withAndroidManifest } = require("expo/config-plugins");

/** Android blocks ws:// by default. The desktop listens on ws:// and the pairing
 * protocol encrypts every payload. A local plugin, because
 * expo-build-properties also writes iOS Podfile properties. */
module.exports = (config) =>
  withAndroidManifest(config, (result) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(
      result.modResults,
    );
    application.$["android:usesCleartextTraffic"] = "true";
    return result;
  });
