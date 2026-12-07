package dev.kyl8.waluna.mobile.core

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class ApplicationScope {
    val io = CoroutineScope(SupervisorJob() + Dispatchers.IO)
}
