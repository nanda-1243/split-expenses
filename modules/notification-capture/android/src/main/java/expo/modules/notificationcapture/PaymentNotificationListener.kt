package expo.modules.notificationcapture

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import org.json.JSONObject

/**
 * Queues payment notifications from an allowlist of UPI, bank and SMS apps. Everything else is
 * ignored without being read further, and even allowlisted notifications are only kept when
 * they contain a rupee amount, so personal chats in the SMS apps are never stored. The queue
 * stays on the phone; the app turns entries into drafts the user reviews in the Bills inbox.
 */
class PaymentNotificationListener : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null) return
    try {
      capture(sbn)
    } catch (e: Throwable) {
      // Never crash the system's listener binding over one odd notification.
      Log.w(TAG, "Skipped a notification: ${e.message}")
    }
  }

  private fun capture(sbn: StatusBarNotification) {
    val pkg = sbn.packageName ?: return
    if (pkg !in ALLOWED_PACKAGES) return
    val notification = sbn.notification ?: return
    if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
    val extras = notification.extras ?: return

    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
    val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
    val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
    val body = if (bigText.isNotEmpty()) bigText else text
    if (!MONEY_RE.containsMatchIn("$title $body")) return

    val entry = JSONObject()
      .put("package", pkg)
      .put("title", title)
      .put("text", text)
      .put("bigText", bigText)
      .put("postedAt", sbn.postTime.toDouble())
    // Same notification re-posted (an update) = same key, same `when`, same text.
    val fingerprint = "$pkg|${sbn.key}|${notification.`when`}|${(title + "\n" + body).hashCode()}"
    CaptureStore.append(applicationContext, entry, fingerprint)
  }

  companion object {
    private const val TAG = "HisaabCapture"

    /** Keep in sync with SUPPORTED_APPS in src/features/autocapture/apps.ts. */
    val ALLOWED_PACKAGES: Set<String> = setOf(
      "com.google.android.apps.nbu.paisa.user", // Google Pay
      "com.phonepe.app", // PhonePe
      "net.one97.paytm", // Paytm
      "in.org.npci.upiapp", // BHIM
      "in.amazon.mShop.android.shopping", // Amazon Pay
      "com.dreamplug.androidapp", // CRED
      "com.sbi.lotusintouch", // SBI YONO
      "com.snapwork.hdfc", // HDFC Bank
      "com.csam.icici.bank.imobile", // ICICI iMobile
      "com.axis.mobile", // Axis Mobile
      "com.msf.kbank.mobile", // Kotak
      "com.google.android.apps.messaging", // Google Messages (bank SMS)
      "com.samsung.android.messaging" // Samsung Messages (bank SMS)
    )

    /** A rupee amount: ₹ 250, Rs.250, INR 1,200. */
    private val MONEY_RE = Regex("(?:₹|\\b(?:rs|inr)\\.?)\\s*:?\\s*\\d", RegexOption.IGNORE_CASE)
  }
}
