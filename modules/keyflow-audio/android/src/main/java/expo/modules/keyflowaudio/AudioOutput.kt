package expo.modules.keyflowaudio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.Process
import expo.modules.keyflowaudio.core.Synth

internal class AudioOutput(
  private val context: Context,
  private val handler: Handler,
  private val failed: (String) -> Unit
) {
  // At most one command per key between audio blocks, plus a separate click.
  private val velocity = IntArray(128) { -1 }
  private val duration = DoubleArray(128)
  private var tick: Boolean? = null
  private var dirty = false
  private var running = false
  @Volatile private var generation = 0L
  @Volatile private var track: AudioTrack? = null

  @Synchronized fun play(note: Int, value: Int, durationMs: Double) {
    require(note in 0..127 && value in 0..127 && durationMs.isFinite() && durationMs >= 0)
    if (!running && value == 0) return
    if (value == 0 && velocity[note] > 0) {
      // A quick tap can end before the route has started. Preserve its attack.
      duration[note] = if (duration[note] == 0.0) 6.0 else minOf(duration[note], 6.0)
    } else {
      velocity[note] = value
      duration[note] = durationMs
    }
    dirty = true
    wake()
  }

  @Synchronized fun click(accent: Boolean) {
    tick = accent
    dirty = true
    wake()
  }

  @Synchronized fun silence() {
    generation++
    dirty = false
    tick = null
    velocity.fill(-1)
    val playing = track ?: return
    handler.post { if (track === playing) cleanup { playing.pause() } }
  }

  private fun wake() {
    if (running) return
    running = true
    val token = ++generation
    Thread({ render(token) }, "KeyFlow-output").start()
  }

  @Synchronized private fun commands(token: Long, synth: Synth) {
    if (generation != token || !dirty) return
    for (note in velocity.indices) {
      if (velocity[note] >= 0) synth.play(note, velocity[note], duration[note])
    }
    velocity.fill(-1)
    tick?.let(synth::click)
    tick = null
    dirty = false
  }

  @Synchronized private fun fail(token: Long, reason: String) {
    if (generation != token || !running) return
    silence()
    handler.post { failed(reason) }
  }

  @Suppress("DEPRECATION")
  private fun render(token: Long) {
    var output: AudioTrack? = null
    var abandon: (() -> Unit)? = null
    try {
      if (generation != token) return
      Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
      val manager = checkNotNull(context.getSystemService(AudioManager::class.java))
      val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
      val listener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change < 0) fail(token, "Audio focus lost. Resume when the interruption ends.")
      }
      val focus = if (Build.VERSION.SDK_INT >= 26) {
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
          .setAudioAttributes(attributes).setOnAudioFocusChangeListener(listener, handler)
          .setWillPauseWhenDucked(true).build()
        abandon = { manager.abandonAudioFocusRequest(request) }
        manager.requestAudioFocus(request)
      } else {
        abandon = { manager.abandonAudioFocus(listener) }
        manager.requestAudioFocus(listener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      }
      if (focus != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
        fail(token, "No audio focus. Stop other playback and try again.")
        return
      }
      val format = AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
      val builder = AudioTrack.Builder().setAudioAttributes(attributes)
        .setAudioFormat(format).setTransferMode(AudioTrack.MODE_STREAM)
      if (Build.VERSION.SDK_INT >= 26) builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
      val player = builder.build()
      output = player
      track = player
      val rate = player.sampleRate
      val frames = manager.getProperty(AudioManager.PROPERTY_OUTPUT_FRAMES_PER_BUFFER)
        ?.toIntOrNull()?.coerceIn(96, 512) ?: 192
      if (Build.VERSION.SDK_INT >= 24 && player.bufferSizeInFrames > 2 * frames) {
        player.setBufferSizeInFrames(2 * frames)
      }
      val block = ShortArray(frames)
      val synth = Synth(rate)
      if (generation != token) return
      player.play()
      var idle = 0
      while (generation == token) {
        commands(token, synth)
        idle = if (synth.active) 0 else idle + frames
        if (idle >= rate) return
        synth.render(block)
        var offset = 0
        while (offset < frames && generation == token) {
          val written = player.write(block, offset, frames - offset, AudioTrack.WRITE_BLOCKING)
          check(written > 0)
          offset += written
        }
      }
    } catch (_: Exception) {
      fail(token, "Audio playback stopped. Check the output route and retry.")
    } finally {
      track = null
      output?.let { player ->
        cleanup { if (Build.VERSION.SDK_INT >= 24) AudioMetrics.outputUnderruns.addAndGet(player.underrunCount.toLong()) }
        cleanup { player.pause() }
        cleanup { player.flush() }
        cleanup { player.release() }
      }
      abandon?.let { cleanup(it) }
      synchronized(this) {
        running = false
        if (dirty && (tick != null || velocity.any { it > 0 })) wake()
      }
    }
  }
}
