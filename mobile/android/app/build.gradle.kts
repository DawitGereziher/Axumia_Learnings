import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Release signing (docs/MOBILE_RELEASE.md): android/key.properties points at the upload keystore.
// Both are kept out of git. Without them a release build stops, so a store build can never be
// signed with the shared debug key by mistake; -PallowDebugSigning=true allows it for a local test.
val keystorePropertiesFile = rootProject.file("key.properties")
val keystoreProperties = Properties()
if (keystorePropertiesFile.exists()) {
    FileInputStream(keystorePropertiesFile).use { keystoreProperties.load(it) }
}
val hasReleaseKey = keystorePropertiesFile.exists()
val allowDebugSigning = (project.findProperty("allowDebugSigning") as String?) == "true"

android {
    namespace = "com.axumia.axumia_learning"
    compileSdk = 37
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        // The store listing's permanent ID: it can never change once the app is published.
        applicationId = "com.axumia.axumia_learning"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = if (hasReleaseKey) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

tasks.configureEach {
    if ((name.startsWith("assemble") || name.startsWith("bundle")) && name.endsWith("Release")) {
        doFirst {
            if (!hasReleaseKey && !allowDebugSigning) {
                throw GradleException(
                    "android/key.properties is missing, so this release build would be signed with the debug key. " +
                        "See docs/MOBILE_RELEASE.md, or pass -PallowDebugSigning=true for a local test build.",
                )
            }
        }
    }
}
