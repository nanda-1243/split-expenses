package expo.modules.shareintent

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ShareIntentModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ShareIntent")

    Events("onShare")

    // While JS listens, shares arriving at the running app are delivered as events.
    OnStartObserving {
      ShareIntentStore.listener = { payload -> sendEvent("onShare", payload) }
    }

    OnStopObserving {
      ShareIntentStore.listener = null
    }

    // The share that launched (or reached) the app before JS was listening, consumed.
    Function("getPendingShare") {
      ShareIntentStore.take()
    }
  }
}
