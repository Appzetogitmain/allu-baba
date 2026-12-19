package com.allubaba.app

import android.content.Intent
import androidx.core.content.ContextCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

/** Starts and stops MeetingService from JavaScript (lib/voice.js). */
class MeetingModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {

  override fun getName() = "Meeting"

  @ReactMethod
  fun start(title: String, text: String, speaking: Boolean) {
    val intent = Intent(context, MeetingService::class.java).putExtra("title", title).putExtra("text", text).putExtra("speaking", speaking)
    try {
      ContextCompat.startForegroundService(context, intent)
    } catch (e: Exception) {
      // Not allowed while the app is in the background. The meeting still works while it is open.
    }
  }

  @ReactMethod
  fun stop() {
    context.stopService(Intent(context, MeetingService::class.java))
  }
}

class MeetingPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = listOf(MeetingModule(reactContext), VoiceNoteModule(reactContext), DocumentPickerModule(reactContext), AppControlModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
