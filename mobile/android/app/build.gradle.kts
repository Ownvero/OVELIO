plugins {
    id("com.android.application")
}

android {
    namespace = "com.ownvero.ovelio"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.ownvero.ovelio"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "3.1.0"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
