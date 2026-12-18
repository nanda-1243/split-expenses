package expo.modules.smscapture

import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmsCaptureModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.AppContextLost()

  override fun definition() = ModuleDefinition {
    Name("HisaabSmsCapture")

    Function("hasPermission") {
      granted(context, "android.permission.READ_SMS") && granted(context, "android.permission.RECEIVE_SMS")
    }

    Function("drainQueue") {
      SmsStore.drain(context)
    }

    Function("getQueueSize") {
      SmsStore.size(context)
    }

    // One-time backfill: transaction SMS already in the inbox since `sinceMs`, oldest first,
    // at most `limit` (≤ 2000) matches. Runs off the JS thread.
    AsyncFunction("readInbox") { sinceMs: Double, limit: Int ->
      readInbox(context, sinceMs.toLong(), limit.coerceIn(1, 2000))
    }
  }

  private fun granted(ctx: Context, permission: String): Boolean =
    ctx.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

  private fun readInbox(ctx: Context, sinceMs: Long, limit: Int): List<Map<String, Any>> {
    if (!granted(ctx, "android.permission.READ_SMS")) return emptyList()
    val out = ArrayList<Map<String, Any>>()
    val cursor = ctx.contentResolver.query(
      Uri.parse("content://sms/inbox"),
      arrayOf("address", "body", "date"),
      "date >= ?",
      arrayOf(sinceMs.toString()),
      "date ASC"
    ) ?: return out
    try {
      val iAddress = cursor.getColumnIndexOrThrow("address")
      val iBody = cursor.getColumnIndexOrThrow("body")
      val iDate = cursor.getColumnIndexOrThrow("date")
      while (out.size < limit && cursor.moveToNext()) {
        val address = cursor.getString(iAddress)
        val body = cursor.getString(iBody)
        if (!SmsFilter.keep(address, body)) continue
        out.add(mapOf("sender" to (address ?: ""), "body" to (body ?: ""), "receivedAt" to cursor.getLong(iDate).toDouble()))
      }
    } finally {
      cursor.close()
    }
    return out
  }
}
