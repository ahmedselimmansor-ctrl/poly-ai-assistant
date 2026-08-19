# Pervagans for Android

Native Jetpack Compose client for Pervagans — multi-model chat, image
generation and presentations, in English and Arabic with full RTL. It talks to
the same Go backend as the web app; it is **not** a WebView shell.

- Application id: `com.pervagans.app`
- minSdk 24 · compileSdk 36 · targetSdk 36
- Kotlin + Compose, OkHttp + SSE for streaming, kotlinx.serialization, DataStore

## Prerequisites

| | |
|---|---|
| JDK | 17 or newer (AGP 8.13 requires it). Android Studio's bundled JBR works. |
| Android SDK | Platform **android-36**, build-tools **36.0.0** |
| Gradle | Do not install one — use `./gradlew`, which pins the tested version |

`local.properties` (gitignored) must point at your SDK:

```
sdk.dir=/home/you/Android/Sdk
```

Android Studio writes that file for you when you open the project.

## Build

```bash
./gradlew :app:assembleDebug
```

The debug APK lands in `app/build/outputs/apk/debug/`. Debug builds are signed
with the local debug key and are fine for a device or emulator.

```bash
./gradlew :app:bundleRelease
```

The Play upload artifact — an **App Bundle**, not an APK — lands in
`app/build/outputs/bundle/release/app-release.aab`. Play requires `.aab`.

Release builds run R8 (`isMinifyEnabled` + `isShrinkResources`). If you add a
dependency that uses reflection, add keep rules to `proguard-rules.pro` and
verify against a **release** build — R8 problems never reproduce in debug.

## Signing

Release signing reads `keystore.properties`, which is gitignored. **When it is
absent the release build is deliberately left unsigned** rather than falling
back to the debug key, so a debug-signed artifact can never be mistaken for a
shippable one. `jarsigner -verify app-release.aab` reporting `jar is unsigned`
on a fresh clone is correct, not a bug.

Create the upload keystore once:

```bash
keytool -genkeypair -v -keystore pervagans-upload.jks -alias pervagans-upload \
  -keyalg RSA -keysize 4096 -validity 10000
```

Then `cp keystore.properties.example keystore.properties` and fill it in.

> **Back the keystore up somewhere you will still have in five years, and store
> the passwords in a password manager.** With Play App Signing, losing the
> *upload* key is recoverable — Google can reset it — but the recovery takes
> days and requires proving ownership. Keep it out of the repo; the `.gitignore`
> already covers `keystore.properties` and `*.jks`.

## Releasing

`versionCode` is a plain integer literal in `app/build.gradle.kts`
(`val appVersionCode`). **Bump it by hand, once per upload, in the release
commit.** Play burns a version code permanently the first time it sees it on
*any* track — including internal testing — and rejects a repeat forever. There
is no CI in this repo, so nothing bumps it for you.

`versionName` is the human-facing string (`1.0.0`) and can repeat.

## Permissions

The source manifest declares two permissions. The **merged** manifest that
actually ships declares four:

```
android.permission.INTERNET               declared here
android.permission.ACCESS_NETWORK_STATE   declared here
android.permission.USE_BIOMETRIC          merged in by a library
android.permission.USE_FINGERPRINT        merged in by a library
```

`androidx.credentials:credentials-play-services-auth` (Google Sign-In) depends
on `androidx.biometric`, which merges its own `<uses-permission>` entries into
ours. Play shows users the *merged* list, so the store listing advertises
biometric access even though this app never calls a biometric API.

To check what a build really requests:

```bash
$ANDROID_HOME/build-tools/36.0.0/aapt2 dump badging \
  app/build/outputs/apk/debug/app-debug.apk | grep uses-permission
```

If the biometric entries are unwanted, remove them in the app manifest with
`tools:node="remove"` — and re-run the command above to confirm, because the
source manifest alone will not tell you.

## Localisation

English and Arabic, declared in `res/xml/locales_config.xml`. Arabic strings
live in `res/values-ar/`.

The app has an **in-app** language picker rather than relying solely on
per-app locales, so `bundle { language { enableSplit = false } }` is set in
`app/build.gradle.kts`. Without it Play would deliver only the device-locale
resources and an Arabic-picking user on an English device would find the Arabic
strings missing from their install. Leave it off unless the picker is removed.
