/* eslint-disable @typescript-eslint/no-require-imports */
const {
  AndroidConfig,
  withAndroidManifest,
  withAppBuildGradle,
} = require("@expo/config-plugins");

const ANDROID_TEST_APP_ID = "ca-app-pub-3940256099942544~3347511713";
const AD_ID_PERMISSION = "com.google.android.gms.permission.AD_ID";
const APP_ID_META_NAME = "com.google.android.gms.ads.APPLICATION_ID";
const DELAY_INIT_META_NAME = "com.google.android.gms.ads.DELAY_APP_MEASUREMENT_INIT";

function upsertMetaData(manifest, name, value) {
  AndroidConfig.Manifest.ensureToolsAvailable(manifest);
  const mainApp = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  const items = mainApp["meta-data"] ?? [];

  // Strip any duplicates pushed by third-party plugins before inserting the canonical entry
  const filtered = items.filter(
    (item) => !(item && item.$ && item.$["android:name"] === name),
  );
  filtered.push({
    $: {
      "android:name": name,
      "android:value": value,
      "tools:replace": "android:value",
    },
  });
  mainApp["meta-data"] = filtered;
}

/**
 * Injects Gradle manifest placeholders so debug builds always receive Google's
 * official Test AdMob App ID while release builds read EXPO_PUBLIC_ADMOB_ANDROID_APP_ID.
 */
function injectBuildTypePlaceholders(contents) {
  if (contents.includes('manifestPlaceholders["admobAppId"]')) {
    return contents;
  }

  let updated = contents.replace(
    /(buildTypes\s*\{[\s\S]*?\bdebug\s*\{)/,
    `$1\n            manifestPlaceholders["admobAppId"] = "${ANDROID_TEST_APP_ID}"`,
  );

  updated = updated.replace(
    /(buildTypes\s*\{[\s\S]*?\brelease\s*\{)/,
    `$1\n            manifestPlaceholders["admobAppId"] = (System.getenv("EXPO_PUBLIC_ADMOB_ANDROID_APP_ID") ?: (project.findProperty("ADMOB_ANDROID_APP_ID") ?: "${ANDROID_TEST_APP_ID}"))`,
  );

  return updated;
}

const withAdMobConfig = (config) => {
  config = withAndroidManifest(config, (cfg) => {
    AndroidConfig.Permissions.ensurePermission(cfg.modResults, AD_ID_PERMISSION);
    upsertMetaData(cfg.modResults, APP_ID_META_NAME, "${admobAppId}");
    upsertMetaData(cfg.modResults, DELAY_INIT_META_NAME, "true");
    return cfg;
  });

  config = withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language === "groovy") {
      cfg.modResults.contents = injectBuildTypePlaceholders(
        cfg.modResults.contents,
      );
    }
    return cfg;
  });

  return config;
};

module.exports = withAdMobConfig;
