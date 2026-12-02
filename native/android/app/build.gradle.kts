// Maestro Academy for Android: a small native app around the Maestro web app.
// One library beyond the Android SDK and Kotlin: Firebase Cloud Messaging, for instant news.
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.auxa.academy"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.auxa.academy"
        minSdk = 26
        targetSdk = 36
        versionCode = (System.getenv("VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VERSION_NAME") ?: "0.1.0"
        // The app opens this address (the preview while we test; the live site at launch).
        // Instant news (Firebase): read from app/google-services.json, which the build writes from the
        // GOOGLE_SERVICES_JSON GitHub secret. Without it the app builds the same, with news checked hourly.
        val fb = firebaseOptions(rootProject.file("app/google-services.json"), "com.auxa.academy")
        buildConfigField("String", "FB_APP_ID", "\"${fb["appId"] ?: ""}\"")
        buildConfigField("String", "FB_API_KEY", "\"${fb["apiKey"] ?: ""}\"")
        buildConfigField("String", "FB_PROJECT_ID", "\"${fb["projectId"] ?: ""}\"")
        buildConfigField("String", "FB_SENDER_ID", "\"${fb["senderId"] ?: ""}\"")
        buildConfigField("String", "START_URL", "\"${System.getenv("START_URL") ?: "https://juliusklahai.github.io/Auxa-academy/preview/"}\"")
    }

    buildFeatures { buildConfig = true }

    signingConfigs {
        // Test builds: one shared TEST key kept in the repo, so each new test build installs over the last.
        // Never used for the Play Store (that uses a private key from GitHub secrets, below).
        getByName("debug") {
            storeFile = rootProject.file("test-signing.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
        // Release key from GitHub secrets when present; otherwise builds are signed with the test key.
        create("release") {
            val ks = System.getenv("ANDROID_KEYSTORE_FILE")
            if (ks != null && file(ks).exists()) {
                storeFile = file(ks)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("ANDROID_KEY_ALIAS")
                keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            val rel = signingConfigs.getByName("release")
            signingConfig = if (rel.storeFile != null) rel else signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation(platform("com.google.firebase:firebase-bom:33.5.1"))
    implementation("com.google.firebase:firebase-messaging")
}

/** The four public Firebase values for this app from google-services.json (empty when the file is absent). */
fun firebaseOptions(f: java.io.File, pkg: String): Map<String, String> {
    if (!f.exists()) return emptyMap()
    @Suppress("UNCHECKED_CAST")
    val j = groovy.json.JsonSlurper().parse(f) as Map<String, Any?>
    val info = j["project_info"] as Map<String, Any?>
    val clients = j["client"] as List<Map<String, Any?>>
    val c = clients.firstOrNull { ((it["client_info"] as Map<*, *>)["android_client_info"] as Map<*, *>)["package_name"] == pkg } ?: return emptyMap()
    val key = ((c["api_key"] as List<Map<*, *>>).firstOrNull()?.get("current_key") as String?) ?: ""
    return mapOf(
        "appId" to ((c["client_info"] as Map<*, *>)["mobilesdk_app_id"] as String),
        "apiKey" to key,
        "projectId" to (info["project_id"] as String),
        "senderId" to (info["project_number"] as String),
    )
}
