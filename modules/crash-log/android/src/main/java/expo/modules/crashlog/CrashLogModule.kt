package expo.modules.crashlog

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CrashLogModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.AppContextLost()

  override fun definition() = ModuleDefinition {
    Name("CrashLog")

    // Called by the JS logger in batches; cheap file append.
    Function("append") { text: String ->
      CrashLog.append(context, text)
    }

    // Full diagnostic text (reports + app log + current logcat) for the share sheet.
    AsyncFunction("collect") {
      CrashLog.collect(context)
    }

    // Same text, also saved to Downloads/Hisaab; returns the location (or null).
    AsyncFunction("exportToDownloads") {
      val text = CrashLog.collect(context)
      val name = "hisaab-logs-${System.currentTimeMillis()}.txt"
      CrashLog.exportToDownloads(context, name, text)
    }

    Function("clear") {
      CrashLog.clear(context)
    }
  }
}
