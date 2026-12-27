import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun resolveWebClientId(fallback: String): String {
    val candidates = listOf(
        file("google-services.json"),
        rootProject.file("google-services.json"),
        rootProject.file("../google-services.json")
    )
    val gsFile = candidates.firstOrNull { it.exists() } ?: run {
        println("ByteAI: google-services.json not found; using fallback Web client ID (client_type 3): $fallback")
        return fallback
    }
    return try {
        val parsed = JsonSlurper().parse(gsFile) as? Map<*, *>
        val clients = parsed?.get("client") as? List<*> ?: emptyList<Any>()
        val targetClient = clients.firstOrNull { item ->
            val map = item as? Map<*, *>
            val info = map?.get("client_info") as? Map<*, *>
            val androidInfo = info?.get("android_client_info") as? Map<*, *>
            androidInfo?.get("package_name") == "com.byteai.app"
        } as? Map<*, *>

        fun findType3(clientMap: Map<*, *>?): String? {
            val oauthClients = clientMap?.get("oauth_client") as? List<*> ?: return null
            val webEntry = oauthClients.firstOrNull { entry ->
                val m = entry as? Map<*, *>
                (m?.get("client_type") as? Number)?.toInt() == 3
            } as? Map<*, *>
            return (webEntry?.get("client_id") as? String)?.trim()?.takeIf { it.isNotEmpty() }
        }

        val webClientId = findType3(targetClient)
            ?: clients.firstNotNullOfOrNull { findType3(it as? Map<*, *>) }

        if (webClientId != null) {
            println("ByteAI: Loaded Web client ID (client_type 3) from ${gsFile.absolutePath}: $webClientId")
            webClientId
        } else {
            println("ByteAI: WARNING - no oauth_client with client_type 3 found in ${gsFile.absolutePath}; using fallback Web client ID.")
            fallback
        }
    } catch (e: Exception) {
        println("ByteAI: WARNING - failed to parse ${gsFile.absolutePath} (${e.message}); using fallback Web client ID.")
        fallback
    }
}

val resolvedWebClientId = resolveWebClientId(
    "260157544299-gjvqnn2qu9ov2m6vbemd7o8rep3btqt2.apps.googleusercontent.com"
)

android {
    namespace = "com.byteai.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.byteai.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 9
        versionName = "1.0.0"

        val escapedClientId = resolvedWebClientId.replace("\"", "\\\"")
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"$escapedClientId\"")
    }

    buildFeatures {
        buildConfig = true
    }

    val byteaiKeystore = rootProject.file("../byteai.keystore").takeIf { it.exists() }
        ?: rootProject.file("byteai.keystore").takeIf { it.exists() }

    if (byteaiKeystore != null) {
        println("ByteAI: Signing APK with keystore ${byteaiKeystore.absolutePath} (alias: byteai)")
    } else {
        println("ByteAI: WARNING - byteai.keystore not found in repo root!")
    }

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
