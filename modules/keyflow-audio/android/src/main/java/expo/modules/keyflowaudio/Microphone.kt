package expo.modules.keyflowaudio

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.AudioTimestamp
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Process
import expo.modules.keyflowaudio.core.AudioFrameSource
import expo.modules.keyflowaudio.core.InputBuffer
import expo.modules.keyflowaudio.core.PitchStream
import expo.modules.keyflowaudio.core.forEachHop

internal class Microphone(
  private val context: Context,
  private val handler: Handler,
  private val input: InputBuffer,
  private val failed: (String) -> Unit
) {
  private class MicrophoneAudioSource(val recorder: AudioRecord) : AudioFrameSource {
    @Volatile var cancelled = false
    lateinit var detector: PitchStream
    var worker: Thread? = null
    var observer: AudioManager.AudioRecordingCallback? = null
    override val sampleRate get() = recorder.sampleRate
    override var endNs = 0L
      private set
    private val timestamp = AudioTimestamp()
    private var frames = 0L

    override fun read(block: ShortArray): Boolean {
      var position = 0
      while (position < block.size && !cancelled) {
        val read = recorder.read(block, position, block.size - position, AudioRecord.READ_BLOCKING)
        check(read > 0)
        position += read
      }
      if (cancelled) return false
      frames += position
      val now = System.nanoTime()
      var end = now
      if (Build.VERSION.SDK_INT >= 24 &&
        recorder.getTimestamp(timestamp, AudioTimestamp.TIMEBASE_MONOTONIC) == AudioRecord.SUCCESS) {
        val estimate = timestamp.nanoTime + (frames - timestamp.framePosition) * 1_000_000_000 / sampleRate
        if (estimate in now - 500_000_000..now) end = estimate
      }
      endNs = maxOf(endNs, end)
      return true
    }
  }

  private var capture: MicrophoneAudioSource? = null
  val active get() = capture != null
  fun signal() = capture?.detector?.signal(System.nanoTime())

  private fun createRecorder(): AudioRecord {
    check(context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
      "Microphone permission is required. Allow it in Android settings and retry."
    }
    val manager = context.getSystemService(AudioManager::class.java)
    val unprocessed = Build.VERSION.SDK_INT >= 24 &&
      manager?.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true"
    val sources = if (unprocessed)
      intArrayOf(MediaRecorder.AudioSource.UNPROCESSED, MediaRecorder.AudioSource.VOICE_RECOGNITION)
    else intArrayOf(MediaRecorder.AudioSource.VOICE_RECOGNITION)
    for (source in sources) for (rate in intArrayOf(16000, 44100, 48000)) {
      val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
      if (min <= 0) continue
      val recorder = try {
        val format = AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setChannelMask(AudioFormat.CHANNEL_IN_MONO).setSampleRate(rate).build()
        AudioRecord.Builder().setAudioSource(source).setAudioFormat(format)
          .setBufferSizeInBytes(maxOf(min, rate / 10)).build()
      } catch (_: UnsupportedOperationException) {
        continue
      } catch (_: IllegalArgumentException) {
        continue
      }
      if (recorder.state == AudioRecord.STATE_INITIALIZED) return recorder
      cleanup { recorder.release() }
    }
    error("No supported microphone input. Close other recording apps and retry.")
  }

  fun start(inForeground: () -> Boolean) {
    if (active) return
    val recorder = createRecorder()
    val session = MicrophoneAudioSource(recorder)
    capture = session
    try {
      if (Build.VERSION.SDK_INT >= 29) {
        val observer = object : AudioManager.AudioRecordingCallback() {
          override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) {
            if (capture === session && configs.any {
                it.clientAudioSessionId == recorder.audioSessionId && it.isClientSilenced
              }) fail(session, "Android silenced the microphone. Check privacy settings or other audio apps.")
          }
        }
        recorder.registerAudioRecordingCallback({ handler.post(it) }, observer)
        session.observer = observer
      }
      check(inForeground()) { "Return to KeyFlow before starting the microphone." }
      recorder.startRecording()
      check(inForeground()) { "Microphone session ended." }
      check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) { "Microphone did not start." }
      if (Build.VERSION.SDK_INT >= 29) {
        check(recorder.activeRecordingConfiguration?.isClientSilenced != true) {
          "Microphone is silenced by Android. Check privacy settings or other audio apps."
        }
      }
      session.detector = PitchStream(session.sampleRate, input.attach())
      session.worker = Thread({ record(session) }, "KeyFlow-pitch").apply { start() }
    } catch (error: Exception) {
      stop()
      throw error
    }
  }

  private fun record(session: MicrophoneAudioSource) {
    try {
      Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
      session.forEachHop(session.detector.hopFrames, session.detector::accept)
    } catch (_: Exception) {
      if (!session.cancelled) handler.post { fail(session, "Microphone input stopped. Check access and restart listening.") }
    }
  }

  private fun fail(session: MicrophoneAudioSource, reason: String) {
    if (capture !== session) return
    stop()
    failed(reason)
  }

  fun stop() {
    val session = capture ?: return
    capture = null
    session.cancelled = true
    input.clear()
    val recorder = session.recorder
    if (Build.VERSION.SDK_INT >= 29) session.observer?.let { cleanup { recorder.unregisterAudioRecordingCallback(it) } }
    cleanup { if (recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING) recorder.stop() }
    cleanup { session.worker?.join(200) }
    cleanup { recorder.release() }
  }
}
