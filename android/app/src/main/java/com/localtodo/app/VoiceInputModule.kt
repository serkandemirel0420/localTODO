package com.localtodo.app

import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.RandomAccessFile
import java.net.URL
import java.security.MessageDigest

/** Records PCM to a private WAV and optionally emits chunks for live transcription. */
class VoiceInputModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  @Volatile private var recording = false
  private var worker: Thread? = null
  private var output: File? = null
  private var failure: String? = null
  private val modelVerificationLock = Any()
  private var verifiedModel: Pair<Long, Long>? = null
  override fun getName() = "VoiceInput"

  @ReactMethod fun prepareModel(promise: Promise) {
    val dir = context.getExternalFilesDir(null)
    if (dir == null) { promise.reject("storage", "App storage is unavailable."); return }
    Thread {
      val target = File(dir, "ggml-small-q5_1.bin")
      val partial = File(dir, "whisper-model.download")
      try {
        fun valid(file: File): Boolean {
          if (!file.exists() || file.length() < 180_000_000) return false
          val digest = MessageDigest.getInstance("SHA-256")
          file.inputStream().buffered().use { input ->
            val buf = ByteArray(65536)
            while (true) { val n = input.read(buf); if (n < 0) break; digest.update(buf, 0, n) }
          }
          return digest.digest().joinToString("") { "%02x".format(it) } == "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb"
        }
        synchronized(modelVerificationLock) {
          val fingerprint = target.length() to target.lastModified()
          if (verifiedModel != fingerprint && !valid(target)) {
            partial.delete()
            try {
              val connection = URL("https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin").openConnection()
              connection.connectTimeout = 30000; connection.readTimeout = 60000
              connection.getInputStream().use { input -> partial.outputStream().use { output -> input.copyTo(output) } }
              if (!valid(partial)) throw IllegalStateException("The speech model download was incomplete. Please try again.")
              if (target.exists()) target.delete()
              if (!partial.renameTo(target)) throw IllegalStateException("Could not save the speech model.")
            } finally {
              partial.delete()
            }
          }
          verifiedModel = target.length() to target.lastModified()
        }
        promise.resolve(target.absolutePath)
      } catch (e: Exception) { promise.reject("model", e.message ?: "Could not download the speech model.", e) }
    }.start()
  }

  @ReactMethod fun start(promise: Promise) = startRecording(null, promise)

  @ReactMethod fun startStreaming(streamId: String, promise: Promise) = startRecording(streamId, promise)

  private fun startRecording(streamId: String?, promise: Promise) {
    val cancellingWorker = synchronized(this) {
      val current = worker
      if (current != null && recording) {
        promise.reject("busy", "Recording is already active.")
        return
      }
      current
    }
    if (cancellingWorker != null) {
      try { cancellingWorker.join(400) } catch (_: InterruptedException) {}
    }
    synchronized(this) {
      if (worker != null) { promise.reject("busy", "Recording is already active."); return }
      try {
        val sampleRate = if (streamId == null) 16000 else 24000
        val size = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        require(size > 0) { "Microphone is unavailable." }
        val recordBufferSize = maxOf(size * 2, sampleRate / 2)
        val audio = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, recordBufferSize)
        if (audio.state != AudioRecord.STATE_INITIALIZED) { audio.release(); throw IllegalStateException("Microphone is unavailable.") }
        val file = File.createTempFile("voice-todo-", ".wav", context.cacheDir)
        output = file; failure = null; recording = true
        audio.startRecording()
        worker = Thread {
          try {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_URGENT_AUDIO)
            RandomAccessFile(file, "rw").use { wav ->
              wav.setLength(0); wav.write(ByteArray(44))
              val buffer = ByteArray(sampleRate / 5)
              var bytes = 0
              while (recording) {
                val read = audio.read(buffer, 0, buffer.size)
                if (read < 0) throw IllegalStateException("Microphone recording failed ($read).")
                val aligned = read and 1.inv()
                if (aligned > 0) {
                  wav.write(buffer, 0, aligned)
                  bytes += aligned
                  if (streamId != null && context.hasActiveReactInstance()) {
                    var sumSquares = 0.0
                    val sampleCount = aligned / 2
                    var offset = 0
                    while (offset < aligned) {
                      val sample = ((buffer[offset + 1].toInt() shl 8) or (buffer[offset].toInt() and 0xFF)).toShort().toDouble()
                      sumSquares += sample * sample
                      offset += 2
                    }
                    val rms = kotlin.math.sqrt(sumSquares / sampleCount.coerceAtLeast(1))
                    val level = (rms / 6500.0).coerceIn(0.0, 1.0)
                    val chunk = Arguments.createMap().apply {
                      putString("id", streamId)
                      putString("audio", Base64.encodeToString(buffer, 0, aligned, Base64.NO_WRAP))
                      putDouble("level", level)
                    }
                    context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                      .emit("LocalTodoVoiceChunk", chunk)
                  }
                }
              }
              if (streamId != null && bytes > 0 && context.hasActiveReactInstance()) {
                val tailSilence = ByteArray((sampleRate * 2 * 160) / 1000)
                val chunk = Arguments.createMap().apply {
                  putString("id", streamId)
                  putString("audio", Base64.encodeToString(tailSilence, Base64.NO_WRAP))
                  putDouble("level", 0.0)
                }
                context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                  .emit("LocalTodoVoiceChunk", chunk)
              }
              wav.seek(0)
              fun number(value: Int, count: Int) { repeat(count) { wav.write((value shr (it * 8)) and 255) } }
              wav.writeBytes("RIFF"); number(36 + bytes, 4); wav.writeBytes("WAVEfmt "); number(16, 4)
              number(1, 2); number(1, 2); number(sampleRate, 4); number(sampleRate * 2, 4); number(2, 2); number(16, 2)
              wav.writeBytes("data"); number(bytes, 4)
            }
          } catch (e: Exception) { failure = e.message ?: "Microphone recording failed." }
          finally { recording = false; try { audio.stop() } catch (_: Exception) {}; audio.release() }
        }.also { it.start() }
        promise.resolve(null)
      } catch (e: Exception) { recording = false; worker = null; promise.reject("recording", e.message, e) }
    }
  }

  @ReactMethod @Synchronized fun stop(promise: Promise) {
    val active = worker
    if (active == null) { promise.reject("recording", "No recording is active."); return }
    val file = output
    recording = false
    Thread {
      active.join()
      val error = synchronized(this) {
        val message = failure
        if (worker === active) {
          worker = null
          output = null
        }
        message
      }
      if (error != null || file == null || file.length() <= 44) {
        file?.delete()
        promise.reject("recording", error ?: "No audio was recorded.")
      } else {
        promise.resolve(file.absolutePath)
      }
    }.start()
  }

  @ReactMethod @Synchronized fun cancel() {
    recording = false
    val active = worker
    val file = output
    if (active != null) Thread {
      active.join()
      synchronized(this) {
        if (worker === active) {
          worker = null
          output = null
        }
      }
      file?.delete()
    }.start()
  }
  @ReactMethod fun recordingDuration(path: String, promise: Promise) {
    val file = File(path)
    if (file.parentFile != context.cacheDir || !file.name.startsWith("voice-todo-") || !file.exists()) {
      promise.reject("recording", "Recording is unavailable."); return
    }
    try {
      val bytesPerSecond = RandomAccessFile(file, "r").use { wav ->
        wav.seek(28)
        Integer.reverseBytes(wav.readInt())
      }
      require(bytesPerSecond > 0)
      promise.resolve((file.length() - 44).coerceAtLeast(0) / bytesPerSecond.toDouble())
    } catch (e: Exception) {
      promise.reject("recording", "Recording duration is unavailable.", e)
    }
  }
  @ReactMethod fun deleteRecording(path: String) {
    val file = File(path)
    if (file.parentFile == context.cacheDir && file.name.startsWith("voice-todo-")) file.delete()
  }
  override fun invalidate() { cancel(); super.invalidate() }
}
