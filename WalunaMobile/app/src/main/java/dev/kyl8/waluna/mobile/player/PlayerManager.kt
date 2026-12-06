package dev.kyl8.waluna.mobile.player

import dev.kyl8.waluna.mobile.data.local.PlayerEnginePreference

class PlayerManager(
    private val vlc: LibVlcPlaybackEngine,
    private val mpv: MpvPlaybackEngine,
) {
    fun engine(preference: PlayerEnginePreference): PlaybackEngine = when (preference) {
        PlayerEnginePreference.LIBVLC -> vlc
        PlayerEnginePreference.LIBMPV -> mpv
    }

    fun releaseAll() {
        vlc.release()
        mpv.release()
    }
}
