package com.allubaba.app

import android.media.MediaRecorder
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File

/** Records voice notes for film jobs (lib/voiceNote.js): AAC in an MP4 file, up to two minutes. */
class VoiceNoteModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private var recorder: MediaRecorder? = null
  private var file: File? = null
  private var startedAt = 0L
  private var maxed = false

  override fun getName() = "VoiceNote"

  @ReactMethod
  fun start(promise: Promise) {
    release(true)
    try {
      val out = File(context.cacheDir, "voice-${System.currentTimeMillis()}.m4a")
      val r = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
      recorder = r
      file = out
      maxed = false
      r.setAudioSource(MediaRecorder.AudioSource.MIC)
      r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
      r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
      r.setAudioEncodingBitRate(64_000)
      r.setAudioSamplingRate(44_100)
      r.setMaxDuration(MAX_MS)
      r.setOnInfoListener { _, what, _ -> if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) maxed = true }
      r.setOutputFile(out.absolutePath)
      r.prepare()
      r.start()
      startedAt = System.currentTimeMillis()
      promise.resolve(null)
    } catch (e: Exception) {
      release(true)
      promise.reject("VOICE_FAILED", e.message, e)
    }
  }

  /** Stops recording and gives { uri, duration } in seconds. */
  @ReactMethod
  fun stop(promise: Promise) {
    val r = recorder
    val out = file
    if (r == null || out == null) {
      promise.reject("VOICE_IDLE", "Not recording")
      return
    }
    val ms = minOf(System.currentTimeMillis() - startedAt, MAX_MS.toLong())
    try {
      r.stop()
    } catch (e: Exception) {
      // stop() fails when nothing was recorded. After two minutes the recorder has already stopped by itself.
      if (!maxed) {
        release(true)
        promise.reject("VOICE_SHORT", "Too short", e)
        return
      }
    }
    release(false)
    val result = Arguments.createMap()
    result.putString("uri", "file://${out.absolutePath}")
    result.putDouble("duration", ms / 1000.0)
    promise.resolve(result)
  }

  @ReactMethod
  fun cancel() {
    try {
      recorder?.stop()
    } catch (_: Exception) {
    }
    release(true)
  }

  private fun release(deleteFile: Boolean) {
    try {
      recorder?.reset()
      recorder?.release()
    } catch (_: Exception) {
    }
    recorder = null
    if (deleteFile) file?.delete()
    file = null
  }

  override fun invalidate() {
    release(true)
    super.invalidate()
  }

  companion object {
    private const val MAX_MS = 120_000
  }
}
