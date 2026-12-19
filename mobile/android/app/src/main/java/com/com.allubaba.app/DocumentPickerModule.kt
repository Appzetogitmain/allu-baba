package com.allubaba.app

import android.app.Activity
import android.content.Intent
import android.provider.OpenableColumns
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File

/**
 * Picks a PDF for My Portfolio (lib/documents.js). The file is copied into the app's cache, so it can be
 * uploaded like a photo. Gives { uri, name, size }, or null when the member closes the picker.
 */
class DocumentPickerModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context), ActivityEventListener {
  private var pending: Promise? = null

  init {
    context.addActivityEventListener(this)
  }

  override fun getName() = "DocumentPicker"

  @ReactMethod
  fun pickPdf(promise: Promise) {
    val activity = context.currentActivity
    if (activity == null) {
      promise.reject("NO_SCREEN", "The app is not open")
      return
    }
    pending?.resolve(null)
    pending = promise
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/pdf")
    try {
      activity.startActivityForResult(intent, REQUEST)
    } catch (e: Exception) {
      pending = null
      promise.reject("NO_PICKER", e.message, e)
    }
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != REQUEST) return
    val promise = pending ?: return
    pending = null
    val uri = data?.data
    if (resultCode != Activity.RESULT_OK || uri == null) {
      promise.resolve(null)
      return
    }
    try {
      var name = "Resume.pdf"
      var size = -1.0
      context.contentResolver.query(uri, null, null, null, null)?.use { c ->
        if (c.moveToFirst()) {
          val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (n >= 0) c.getString(n)?.let { name = it }
          val s = c.getColumnIndex(OpenableColumns.SIZE)
          if (s >= 0 && !c.isNull(s)) size = c.getLong(s).toDouble()
        }
      }
      val out = File(context.cacheDir, "resume-${System.currentTimeMillis()}.pdf")
      val input = context.contentResolver.openInputStream(uri) ?: throw IllegalStateException("The file could not be read")
      input.use { stream -> out.outputStream().use { stream.copyTo(it) } }
      val result = Arguments.createMap()
      result.putString("uri", "file://${out.absolutePath}")
      result.putString("name", name)
      result.putDouble("size", if (size >= 0) size else out.length().toDouble())
      promise.resolve(result)
    } catch (e: Exception) {
      promise.reject("READ_FAILED", e.message, e)
    }
  }

  override fun onNewIntent(intent: Intent) {}

  companion object {
    private const val REQUEST = 4711
  }
}
