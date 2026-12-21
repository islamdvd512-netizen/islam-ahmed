pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "steadfast-android"

// Shared logic: a separate plain-Kotlin build, so it also builds and tests without the Android SDK
// (./gradlew -p core test).
includeBuild("core")

// The phone and tablet app (needs the Android SDK: ANDROID_HOME, or sdk.dir in local.properties).
include(":app")
