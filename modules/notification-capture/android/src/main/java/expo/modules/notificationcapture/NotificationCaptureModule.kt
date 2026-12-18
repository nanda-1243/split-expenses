package expo.modules.notificationcapture

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NotificationCaptureModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.AppContextLost()

  override fun definition() = ModuleDefinition {
    Name("HisaabNotificationCapture")

    Function("isPermissionGranted") {
      isListenerEnabled(context)
    }

    Function("openPermissionSettings") {
      val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      true
    }

    Function("drainQueue") {
      CaptureStore.drain(context)
    }

    Function("getQueueSize") {
      CaptureStore.size(context)
    }

    Function("getSupportedPackages") {
      PaymentNotificationListener.ALLOWED_PACKAGES.toList()
    }
  }

  /** Whether the user granted "Notification access" to our listener (framework-only check). */
  private fun isListenerEnabled(ctx: Context): Boolean {
    val flat = Settings.Secure.getString(ctx.contentResolver, "enabled_notification_listeners") ?: return false
    val ours = ComponentName(ctx, PaymentNotificationListener::class.java)
    return flat.split(':').any { ComponentName.unflattenFromString(it) == ours }
  }
}
