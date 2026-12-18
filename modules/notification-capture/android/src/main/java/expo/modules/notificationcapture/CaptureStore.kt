package expo.modules.notificationcapture

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * Bounded FIFO of captured payment notifications, persisted in the app's private
 * SharedPreferences until the JS side drains it. The listener service and the module run in the
 * app's process, so a process-wide lock is enough.
 */
internal object CaptureStore {
  private const val PREFS = "hisaab_notification_capture"
  private const val KEY_QUEUE = "queue"
  private const val KEY_RECENT = "recent"
  const val MAX_ENTRIES = 200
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

  /** The last `max` elements of `array`, oldest first. */
  private fun tail(array: JSONArray, max: Int): JSONArray {
    if (array.length() <= max) return array
    val out = JSONArray()
    for (i in (array.length() - max) until array.length()) out.put(array.get(i))
    return out
  }

  /**
   * Appends `entry` unless `fingerprint` was seen recently (apps re-post the same notification
   * when they update it). Returns true when the entry was queued.
   */
  fun append(context: Context, entry: JSONObject, fingerprint: String): Boolean = synchronized(lock) {
    val p = prefs(context)
    val recent = readArray(p, KEY_RECENT)
    var seen = false
    for (i in 0 until recent.length()) {
      if (recent.optString(i) == fingerprint) seen = true
    }
    if (seen) {
      false
    } else {
      val queue = readArray(p, KEY_QUEUE)
      queue.put(entry)
      recent.put(fingerprint)
      p.edit()
        .putString(KEY_QUEUE, tail(queue, MAX_ENTRIES).toString())
        .putString(KEY_RECENT, tail(recent, MAX_RECENT).toString())
        .apply()
      true
    }
  }

  /** Returns every queued entry (oldest first) and empties the queue. */
  fun drain(context: Context): List<Map<String, Any>> = synchronized(lock) {
    val p = prefs(context)
    val queue = readArray(p, KEY_QUEUE)
    p.edit().putString(KEY_QUEUE, "[]").commit()
    val out = ArrayList<Map<String, Any>>(queue.length())
    for (i in 0 until queue.length()) {
      val o = queue.optJSONObject(i) ?: continue
      out.add(
        mapOf(
          "package" to o.optString("package", ""),
          "title" to o.optString("title", ""),
          "text" to o.optString("text", ""),
          "bigText" to o.optString("bigText", ""),
          "postedAt" to o.optDouble("postedAt", 0.0)
        )
      )
    }
    out
  }

  fun size(context: Context): Int = synchronized(lock) {
    readArray(prefs(context), KEY_QUEUE).length()
  }
}
