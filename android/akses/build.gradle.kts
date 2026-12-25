plugins {
    id("com.android.library")
    id("dev.rikka.tools.refine")
}

android {
    namespace = "id.kodok.akses"
    compileSdk = 35

    defaultConfig {
        minSdk = 30
        consumerProguardFiles("consumer-rules.pro")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = false
    }
}

dependencies {
    api("dev.rikka.shizuku:api:13.1.5")
    implementation("androidx.annotation:annotation:1.9.1")
    implementation("dev.rikka.hidden:compat:4.4.0")
    implementation("dev.rikka.tools.refine:runtime:4.4.0")
    compileOnly("dev.rikka.hidden:stub:4.4.0")
}
