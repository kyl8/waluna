package dev.kyl8.waluna.mobile.ui.watch

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SourceErrorMessagesTest {
    @Test
    fun `QuickJS stack is replaced by an actionable source message`() {
        val message = sourceFailureMessage(
            "QuickJS source failed: error sending request\n at eval_script:87:65",
            "AnimeZeY",
        )

        assertTrue(message.contains("AnimeZeY"))
        assertFalse(message.contains("QuickJS"))
        assertFalse(message.contains("eval_script"))
    }

    @Test
    fun `cancelled coroutine is never exposed as a technical error`() {
        val message = sourceFailureMessage("StandaloneCoroutine was cancelled", "Anitsu")

        assertTrue(message.contains("Anitsu"))
        assertFalse(message.contains("StandaloneCoroutine"))
    }
}
