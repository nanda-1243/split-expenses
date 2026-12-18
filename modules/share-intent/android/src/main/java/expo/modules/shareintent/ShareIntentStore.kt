package expo.modules.shareintent

import android.content.Intent

/**
 * Holds text shared to Hisaab (ACTION_SEND with any text MIME type) until JS reads it.
 *
 * - Cold start: the launching intent is captured in onCreate and kept as the pending share;
 *   JS reads it once with getPendingShare() after the database is open.
 * - App already running: onNewIntent delivers it straight to the JS listener if one is
 *   attached, otherwise it waits as the pending share.
 * Only the latest share is kept: sharing is a one-at-a-time user action.
 */
object ShareIntentStore {
  @Volatile private var pending: Map<String, Any?>? = null
  @Volatile var listener: ((Map<String, Any?>) -> Unit)? = null

  /** Returns true when the intent was a text share that we captured. */
  fun capture(intent: Intent?): Boolean {
    if (intent == null || intent.action != Intent.ACTION_SEND) return false
    val type = intent.type ?: return false
    if (!type.startsWith("text/")) return false
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim()
    if (text.isNullOrEmpty()) return false
    val payload = mapOf<String, Any?>(
      "text" to text.take(MAX_CHARS),
      "subject" to intent.getStringExtra(Intent.EXTRA_SUBJECT),
      "receivedAt" to System.currentTimeMillis().toDouble(),
    )
    val l = listener
    if (l != null) {
      pending = null
      l(payload)
    } else {
      pending = payload
    }
    return true
  }

  /** The pending share, consumed. */
  fun take(): Map<String, Any?>? {
    val p = pending
    pending = null
    return p
  }

  // An order email can be long; amounts and totals are always near the top or in the summary.
  private const val MAX_CHARS = 20_000
}
