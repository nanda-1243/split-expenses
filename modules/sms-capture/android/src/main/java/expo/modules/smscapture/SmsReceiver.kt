package expo.modules.smscapture

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

/**
 * Live capture: Android delivers every incoming SMS here (only with RECEIVE_SMS granted). Keeps
 * bank/UPI transaction messages only; everything else is ignored and never stored.
 */
class SmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    try {
      val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
      // A long SMS arrives as several parts from the same sender: join them in order.
      val bySender = LinkedHashMap<String, StringBuilder>()
      for (part in parts) {
        if (part == null) continue
        val sender = part.originatingAddress ?: continue
        bySender.getOrPut(sender) { StringBuilder() }.append(part.messageBody ?: "")
      }
      val now = System.currentTimeMillis()
      for ((sender, body) in bySender) {
        val text = body.toString()
        if (SmsFilter.keep(sender, text)) SmsStore.append(context, sender, text, now)
      }
    } catch (e: Exception) {
      // Never crash the app's process from a broadcast.
    }
  }
}
