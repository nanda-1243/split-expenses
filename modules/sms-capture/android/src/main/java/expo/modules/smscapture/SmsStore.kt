package expo.modules.smscapture

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * Bounded FIFO of transaction SMS received while the app wasn't reading them, kept in the app's
 * private SharedPreferences until JS drains it. Same design as notification-capture's CaptureStore.
 */
internal object SmsStore {
  private const val PREFS = "hisaab_sms_capture"
  private const val KEY_QUEUE = "queue"
  private const val KEY_RECENT = "recent"
  const val MAX_ENTRIES = 300
  private const val MAX_RECENT = 100
  private val lock = Any()

  private fun prefs(context: Context): SharedPreferences =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun readArray(p: SharedPreferences, key: String): JSONArray {
    val raw = p.getString(key, null) ?: return JSONArray()
    return try {
      JSONArray(raw)
    } catch (e: Exception) {
      JSONArray()
    }
  }

  private fun tail(array: JSONArray, max: Int): JSONArray {
    if (array.length() <= max) return array
    val out = JSONArray()
    for (i in (array.length() - max) until array.length()) out.put(array.get(i))
    return out
  }

  /** Queues one message unless the same sender+body was queued recently (duplicate broadcasts). */
  fun append(context: Context, sender: String, body: String, receivedAt: Long): Boolean = synchronized(lock) {
    val fingerprint = sender + "|" + body.hashCode()
    val p = prefs(context)
    val recent = readArray(p, KEY_RECENT)
    for (i in 0 until recent.length()) {
      if (recent.optString(i) == fingerprint) return@synchronized false
    }
    val entry = JSONObject()
    entry.put("sender", sender)
    entry.put("body", body)
    entry.put("receivedAt", receivedAt.toDouble())
    val queue = readArray(p, KEY_QUEUE)
    queue.put(entry)
    recent.put(fingerprint)
    p.edit()
      .putString(KEY_QUEUE, tail(queue, MAX_ENTRIES).toString())
      .putString(KEY_RECENT, tail(recent, MAX_RECENT).toString())
      .apply()
    true
  }

  fun drain(context: Context): List<Map<String, Any>> = synchronized(lock) {
    val p = prefs(context)
    val queue = readArray(p, KEY_QUEUE)
    p.edit().putString(KEY_QUEUE, "[]").commit()
    val out = ArrayList<Map<String, Any>>(queue.length())
    for (i in 0 until queue.length()) {
      val o = queue.optJSONObject(i) ?: continue
      out.add(mapOf("sender" to o.optString("sender", ""), "body" to o.optString("body", ""), "receivedAt" to o.optDouble("receivedAt", 0.0)))
    }
    out
  }

  fun size(context: Context): Int = synchronized(lock) {
    readArray(prefs(context), KEY_QUEUE).length()
  }
}
