plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.byteai.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.byteai.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 6
        versionName = "1.0.0"
    }

    val byteaiKeystore = rootProject.file("../byteai.keystore").takeIf { it.exists() }
        ?: rootProject.file("byteai.keystore").takeIf { it.exists() }

    signingConfigs {
        if (byteaiKeystore != null) {
            create("byteai") {
                storeFile = byteaiKeystore
                storePassword = "android"
                keyAlias = "byteai"
                keyPassword = "android"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (byteaiKeystore != null) {
                signingConfig = signingConfigs.getByName("byteai")
            }
        }
        debug {
            applicationIdSuffix = ""
            isDebuggable = true
            if (byteaiKeystore != null) {
                signingConfig = signingConfigs.getByName("byteai")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.constraintlayout:constraintlayout:2.2.0")
    implementation("androidx.core:core-splashscreen:1.0.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
}
