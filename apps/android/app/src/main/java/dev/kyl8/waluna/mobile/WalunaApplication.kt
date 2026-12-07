package dev.kyl8.waluna.mobile

import android.app.Application
import dev.kyl8.waluna.mobile.di.walunaModules
import org.koin.android.ext.koin.androidContext
import org.koin.core.context.startKoin

class WalunaApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        startKoin {
            androidContext(this@WalunaApplication)
            modules(walunaModules)
        }
    }
}
