package expo.modules.shareintent

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.ReactActivityLifecycleListener

class ShareIntentLifecycleListener : ReactActivityLifecycleListener {
  override fun onCreate(activity: Activity?, savedInstanceState: Bundle?) {
    // A recreated activity (rotation, process restore) carries the same old intent: skip it.
    if (savedInstanceState == null) ShareIntentStore.capture(activity?.intent)
  }

  override fun onNewIntent(intent: Intent?): Boolean {
    ShareIntentStore.capture(intent)
    // Let other listeners (deep links) handle the intent as usual.
    return false
  }
}
