import java.util.Properties
import java.io.FileInputStream

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// Release signing is read from an untracked keystore.properties (see README).
// When absent the release build is left UNSIGNED — it must never silently fall
// back to the debug keystore, or a debug-signed 'release' could be shipped.
val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.exists()) {
        FileInputStream(keystorePropertiesFile).use { load(it) }
    }
}
val hasReleaseSigning = keystorePropertiesFile.exists()

// versionCode must strictly increase for every Play upload, and Play burns a
// versionCode permanently the first time it sees it on ANY track — including
// internal testing — so a repeat of the same number is rejected forever.
//
// This used to be read from a VERSION_CODE / GITHUB_RUN_NUMBER env var with a
// fallback of 1. There is no CI in this repo (no .github anywhere) and uploads
// are made by hand from Android Studio, so the fallback was the only branch that
// ever ran and every build shipped versionCode 1. An explicit literal is honest
// about that: THIS IS THE NUMBER YOU BUMP BY HAND, right here, one per upload.
// Bump it in the same commit as the release, even for an internal-testing build
// you expect to throw away — Play does not give the number back.
val appVersionCode = 1

android {
    namespace = "com.pervagans.app"
    // Compile against Android 16 QPR1 (platform "android-36.1"): API level 36
    // with minor version 1. That is the platform Android Studio installs, and a
    // minor release is a strict superset of plain API 36, so targetSdk 36 below
    // is still what ships. If you only have "android-36" installed, drop
    // compileSdkMinor — nothing else in the build depends on 36.1 APIs.
    compileSdk = 36
    compileSdkMinor = 1
    // AGP 8.13 defaults to build-tools 35.0.0, which is not part of the SDK
    // install this project builds against (34.0.0 and 36.0.0 are). Pin it rather
    // than let the default trigger a download of a third copy.
    buildToolsVersion = "36.0.0"

    defaultConfig {
        applicationId = "com.pervagans.app"
        minSdk = 24
        // Play requires API 36 for new submissions from 2026-08-31.
        targetSdk = 36
        versionCode = appVersionCode
        versionName = "1.0.0"
        vectorDrawables { useSupportLibrary = true }
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            // Enable R8: without isMinifyEnabled the proguardFiles below are inert
            // and the APK ships un-shrunk/un-obfuscated. The kotlinx.serialization
            // keep rules in proguard-rules.pro protect the @Serializable models
            // (verified: deck/media JSON round-trips still work under R8).
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            // Only sign the release build when a real release keystore is present.
            // If it is absent, leave signingConfig null (unsigned) rather than
            // falling back to the debug keystore — a debug-signed 'release' must
            // never be mistaken for a shippable artifact.
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    bundle {
        language {
            // Ship every language in the base install instead of letting Play
            // split by language and deliver only the device-locale resources.
            //
            // The app has its own in-app language picker (Settings -> Language,
            // en/ar). It works by wrapping the Activity's base context with a
            // Locale in MainActivity.attachBaseContext — it does NOT go through
            // per-app locales (AppCompatDelegate.setApplicationLocales), so Play
            // never learns that the user wants Arabic and never installs the
            // missing language split. With splitting on, an Arabic-picking user
            // on an English-locale device gets values-ar stripped out of the
            // install and falls back to English strings: the picker silently
            // does nothing. Splitting off costs a few hundred KB and makes the
            // picker work for everyone.
            enableSplit = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    // Restored with Cinema Studio: VideoPlayer.kt renders the generated scene
    // clips. The version-catalog entries were never removed, only these three
    // implementation lines, which is why the catalog already had media3 = 1.4.1.
    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.ui)
    implementation(libs.androidx.media3.datasource.okhttp)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.core.splashscreen)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.viewmodel.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.navigation.compose)

    implementation(platform(libs.compose.bom))
    implementation(libs.androidx.ui)
    implementation(libs.androidx.ui.graphics)
    implementation(libs.androidx.ui.tooling.preview)
    implementation(libs.androidx.material3)
    implementation(libs.androidx.material.icons.extended)
    debugImplementation(libs.androidx.ui.tooling)

    implementation(libs.okhttp)
    implementation(libs.okhttp.sse)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.coil.compose)
    implementation(libs.androidx.datastore.preferences)

    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services.auth)
    implementation(libs.googleid)
}
