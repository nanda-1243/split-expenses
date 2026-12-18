package expo.modules.crashlog

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Process
import android.provider.MediaStore
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * On-device diagnostics. Everything stays on the phone until the user shares it.
 *
 *  - logs/app.log: lines appended by JS (console output, startup checkpoints, JS errors).
 *    Rotated to app.1.log past 512 KB.
 *  - On an uncaught JVM exception (this includes fatal JS errors, which React Native rethrows on
 *    a native thread): the stack trace plus this process's recent logcat is written to
 *    logs/crash-<time>.txt AND copied to Downloads/Hisaab/ so it survives the app dying.
 *  - On the next start (Android 11+), the system's record of how the previous process ended
 *    (native crash, ANR, low-memory kill…) is added too, for crashes the JVM handler can't see.
 */
object CrashLog {
  private const val MAX_LOG_BYTES = 512 * 1024
  private const val PREFS = "hisaab_crashlog"
  @Volatile private var appContext: Context? = null
  @Volatile private var installed = false

  private fun stamp(): String = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSZ", Locale.US).format(Date())
  private fun fileStamp(): String =
    SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).apply { timeZone = TimeZone.getDefault() }.format(Date())

  fun logDir(context: Context): File = File(context.filesDir, "logs").apply { mkdirs() }

  fun install(context: Context) {
    if (installed) return
    installed = true
    val ctx = context.applicationContext
    appContext = ctx
    append(ctx, "=== process start pid=${Process.myPid()} ${deviceSummary(ctx)}")
    recordPreviousExit(ctx)
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      try {
        writeCrash(ctx, thread, error)
      } catch (_: Throwable) {
        // Never let logging get in the way of the real crash report.
      }
      previous?.uncaughtException(thread, error)
    }
  }

  @Synchronized
  fun append(context: Context, text: String) {
    try {
      val dir = logDir(context)
      val log = File(dir, "app.log")
      if (log.length() > MAX_LOG_BYTES) {
        val old = File(dir, "app.1.log")
        old.delete()
        log.renameTo(old)
      }
      log.appendText(if (text.endsWith("\n")) text else text + "\n")
    } catch (_: Throwable) {
    }
  }

  fun deviceSummary(context: Context): String {
    val version = try {
      val info = context.packageManager.getPackageInfo(context.packageName, 0)
      "${info.versionName}"
    } catch (_: Throwable) {
      "?"
    }
    return "app=$version device=${Build.MANUFACTURER} ${Build.MODEL} android=${Build.VERSION.RELEASE} (sdk ${Build.VERSION.SDK_INT}) abi=${Build.SUPPORTED_ABIS.joinToString(",")}"
  }

  private fun writeCrash(context: Context, thread: Thread, error: Throwable) {
    val sw = StringWriter()
    error.printStackTrace(PrintWriter(sw))
    val text = buildString {
      append("Hisaab crash report ${stamp()}\n")
      append(deviceSummary(context)).append('\n')
      append("thread: ${thread.name}\n\n")
      append(sw.toString())
      append("\n--- app log (tail) ---\n")
      append(tail(File(logDir(context), "app.log"), 64 * 1024))
      append("\n--- logcat (this process) ---\n")
      append(logcat())
    }
    val name = "hisaab-crash-${fileStamp()}.txt"
    File(logDir(context), name).writeText(text)
    exportToDownloads(context, name, text)
  }

  /** The app may always read its own process's log lines; no permission needed. */
  fun logcat(lines: Int = 3000): String =
    try {
      val proc = Runtime.getRuntime().exec(arrayOf("logcat", "-d", "-v", "threadtime", "-t", lines.toString(), "--pid=${Process.myPid()}"))
      val out = proc.inputStream.bufferedReader().use { it.readText() }
      proc.waitFor()
      out
    } catch (t: Throwable) {
      "(logcat unavailable: ${t.message})"
    }

  fun tail(file: File, maxBytes: Int): String {
    if (!file.exists()) return ""
    val text = file.readText()
    return if (text.length > maxBytes) text.substring(text.length - maxBytes) else text
  }

  /** How the previous process ended (Android 11+), recorded once per exit. */
  private fun recordPreviousExit(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    try {
      val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val exits = am.getHistoricalProcessExitReasons(context.packageName, 0, 3)
      val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      val seen = prefs.getLong("last_exit_ts", 0L)
      val fresh = exits.filter { it.timestamp > seen }
      if (fresh.isEmpty()) return
      prefs.edit().putLong("last_exit_ts", exits.maxOf { it.timestamp }).apply()
      val interesting = fresh.filter {
        it.reason == ApplicationExitInfo.REASON_CRASH ||
          it.reason == ApplicationExitInfo.REASON_CRASH_NATIVE ||
          it.reason == ApplicationExitInfo.REASON_ANR ||
          it.reason == ApplicationExitInfo.REASON_INITIALIZATION_FAILURE ||
          it.reason == ApplicationExitInfo.REASON_DEPENDENCY_DIED ||
          it.reason == ApplicationExitInfo.REASON_LOW_MEMORY
      }
      if (interesting.isEmpty()) return
      val text = buildString {
        append("Hisaab previous-exit report ${stamp()}\n")
        append(deviceSummary(context)).append("\n\n")
        for (e in interesting) {
          append("exit at ${SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date(e.timestamp))}: ")
          append("reason=${reasonName(e.reason)} status=${e.status} importance=${e.importance}\n")
          append("description: ${e.description}\n")
          if (e.reason == ApplicationExitInfo.REASON_ANR) {
            try {
              e.traceInputStream?.bufferedReader()?.use { r -> append(r.readText().take(200_000)) }
            } catch (_: Throwable) {
            }
          }
          append('\n')
        }
        append("\n--- app log of the previous run (tail) ---\n")
        append(tail(File(logDir(context), "app.log"), 64 * 1024))
      }
      val name = "hisaab-exit-${fileStamp()}.txt"
      File(logDir(context), name).writeText(text)
      exportToDownloads(context, name, text)
      append(context, "previous process ended abnormally: ${interesting.joinToString { reasonName(it.reason) }} (report: $name)")
    } catch (_: Throwable) {
    }
  }

  private fun reasonName(r: Int): String =
    when (r) {
      ApplicationExitInfo.REASON_CRASH -> "CRASH"
      ApplicationExitInfo.REASON_CRASH_NATIVE -> "CRASH_NATIVE"
      ApplicationExitInfo.REASON_ANR -> "ANR"
      ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "INITIALIZATION_FAILURE"
      ApplicationExitInfo.REASON_DEPENDENCY_DIED -> "DEPENDENCY_DIED"
      ApplicationExitInfo.REASON_LOW_MEMORY -> "LOW_MEMORY"
      else -> "REASON_$r"
    }

  /**
   * Copy a report to the public Downloads/Hisaab folder (Android 10+: MediaStore, no permission
   * needed). Older Android: the app's own external files folder. Returns where it went.
   */
  fun exportToDownloads(context: Context, name: String, text: String): String? =
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val values = ContentValues().apply {
          put(MediaStore.MediaColumns.DISPLAY_NAME, name)
          put(MediaStore.MediaColumns.MIME_TYPE, "text/plain")
          put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/Hisaab")
        }
        val resolver = context.contentResolver
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        if (uri != null) {
          resolver.openOutputStream(uri)?.use { it.write(text.toByteArray()) }
          "Download/Hisaab/$name"
        } else {
          null
        }
      } else {
        val dir = File(context.getExternalFilesDir(null), "logs").apply { mkdirs() }
        val f = File(dir, name)
        f.writeText(text)
        f.absolutePath
      }
    } catch (_: Throwable) {
      null
    }

  /** Everything useful for a bug report, newest last. */
  fun collect(context: Context): String {
    val dir = logDir(context)
    return buildString {
      append("Hisaab diagnostic log ${stamp()}\n")
      append(deviceSummary(context)).append("\n\n")
      val reports = dir.listFiles { f -> f.name.startsWith("hisaab-") }?.sortedBy { it.name }?.takeLast(3) ?: emptyList()
      for (r in reports) {
        append("===== ${r.name} =====\n")
        append(tail(r, 200 * 1024)).append("\n\n")
      }
      append("===== app.1.log =====\n").append(tail(File(dir, "app.1.log"), 256 * 1024)).append('\n')
      append("===== app.log =====\n").append(tail(File(dir, "app.log"), 512 * 1024)).append('\n')
      append("===== logcat (now) =====\n").append(logcat(1500))
    }
  }

  fun clear(context: Context) {
    logDir(context).listFiles()?.forEach { it.delete() }
  }
}
