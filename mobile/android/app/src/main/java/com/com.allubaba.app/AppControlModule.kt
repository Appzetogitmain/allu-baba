package com.allubaba.app

import com.facebook.react.ReactApplication
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

/** Starts the app's screens again, for example after the member changes the theme (lib/theme.js). */
class AppControlModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName() = "AppControl"

  @ReactMethod
  fun reload() {
    val app = context.applicationContext as? ReactApplication ?: return
    UiThreadUtil.runOnUiThread { app.reactHost?.reload("Theme changed") }
  }
}
