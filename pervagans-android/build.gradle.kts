// Top-level build file — plugins declared (not applied) so versions resolve from
// gradle/libs.versions.toml and are shared by all modules.
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
}
