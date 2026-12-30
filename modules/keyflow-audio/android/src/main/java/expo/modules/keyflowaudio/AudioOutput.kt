package expo.modules.keyflowaudio

import android.content.Context
import android.content.pm.ApplicationInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.Process
import android.util.Log
import expo.modules.keyflowaudio.core.PianoCommands
import expo.modules.keyflowaudio.core.ScorePlan
import expo.modules.keyflowaudio.core.ScorePlayer
import expo.modules.keyflowaudio.core.Synth
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.locks.LockSupport

internal class AudioOutput(
  private val context: Context,
  private val handler: Handler,
  private val failed: (String) -> Unit
) {
  private class Take(val generation: Long, val plan: ScorePlan?, @Volatile var metronome: Boolean = false) {
    val piano = PianoCommands()
    val tick = AtomicInteger()
    @Volatile var track: AudioTrack? = null
    private var framesPlayed = 0L

    // Called only under the control lock. Android reports an unsigned wrapping
    // frame counter. A freshly opened route contributes no musical time.
    fun elapsedMs(): Double {
      val player = track ?: return 0.0
      val head = player.playbackHeadPosition.toLong() and 0xffffffffL
      val delta = (head - framesPlayed) and 0xffffffffL
      if (delta < 0x80000000L) framesPlayed += delta
      return framesPlayed * 1000.0 / player.sampleRate
    }
  }

  private var running = false
  @Volatile private var generation = 0L
  @Volatile private var current: Take? = null
  private var lastScore = 0L
  private var lastPosition = 0.0
  private var completed = false

  @Synchronized fun startScore(plan: ScorePlan, metronome: Boolean): Long {
    silence()
    val take = Take(++generation, plan, metronome)
    current = take
    wake(take)
    return take.generation
  }

  @Synchronized fun setScoreClick(id: Long, enabled: Boolean) {
    val take = current ?: return
    if (take.generation == id) take.metronome = enabled
  }

  @Synchronized fun scoreTouch(id: Long, note: Int, velocity: Int) {
    require(note in 0..127 && velocity in 0..127)
    val take = current ?: return
    if (take.generation == id && take.plan != null) take.piano.play(note, velocity, 0.0)
  }

  @Synchronized fun sustain(id: Long, note: Int?) {
    require(note == null || note in 0..127)
    val take = current ?: return
    if (id == (if (take.plan == null) 0L else take.generation)) take.piano.sustain(note)
  }

  @Synchronized fun scoreElapsedMs(id: Long, stop: Boolean): Double {
    val take = current
    if (take?.generation != id || take.plan == null) {
      return if (id == generation && id == lastScore && (stop || completed)) lastPosition else -1.0
    }
    if (!stop) return take.elapsedMs()
    silence()
    return lastPosition
  }

  @Synchronized fun play(note: Int, value: Int, durationMs: Double, backing: Boolean = false) {
    require(note in 0..127 && value in 0..127 && durationMs.isFinite() && durationMs >= 0)
    if (value == 0 && current?.plan != null) return
    if (current?.plan != null) silence()
    if (current == null && value == 0) return
    val take = current ?: Take(++generation, null).also { current = it }
    take.piano.play(note, value, durationMs, backing)
    wake(take)
  }

  @Synchronized fun stopBacking() {
    val take = current ?: return
    if (take.plan == null) take.piano.stopBacking()
  }

  @Synchronized fun click(accent: Boolean) {
    val take = current ?: Take(++generation, null).also { current = it }
    take.tick.set(if (accent) 2 else 1)
    wake(take)
  }

  @Synchronized fun silence() {
    val take = current ?: return
    current = null
    take.track?.let { player -> cleanup { player.pause() } }
    if (take.plan != null) {
      lastScore = take.generation
      completed = false
      lastPosition = 0.0
      cleanup { lastPosition = take.elapsedMs() }
    }
  }

  private fun wake(take: Take) {
    if (running) return
    running = true
    Thread({ render(take) }, "KeyFlow-output").start()
  }

  @Synchronized private fun fail(take: Take, reason: String) {
    if (current !== take) return
    silence()
    handler.post { if (generation == take.generation) failed(reason) }
  }

  @Suppress("DEPRECATION")
  private fun render(take: Take) {
    var output: AudioTrack? = null
    var abandon: (() -> Unit)? = null
    var score: ScorePlayer? = null
    var maxRenderNs = 0L
    var peakVoices = 0
    try {
      if (current !== take) return
      Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
      val manager = checkNotNull(context.getSystemService(AudioManager::class.java))
      val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
      val listener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change < 0) fail(take, "Audio focus lost. Resume when the interruption ends.")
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
        fail(take, "No audio focus. Stop other playback and try again.")
        return
      }
      val format = AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT)
        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
      val builder = AudioTrack.Builder().setAudioAttributes(attributes)
        .setAudioFormat(format).setTransferMode(AudioTrack.MODE_STREAM)
      if (Build.VERSION.SDK_INT >= 26) builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
      val player = builder.build()
      output = player
      val rate = player.sampleRate
      val frames = manager.getProperty(AudioManager.PROPERTY_OUTPUT_FRAMES_PER_BUFFER)
        ?.toIntOrNull()?.coerceIn(96, 512) ?: 192
      if (take.plan == null && Build.VERSION.SDK_INT >= 24 && player.bufferSizeInFrames > 2 * frames) {
        player.setBufferSizeInFrames(2 * frames)
      }
      val block = ShortArray(frames)
      val synth = Synth(rate)
      score = take.plan?.let { ScorePlayer(it, rate, synth) }
      if (current !== take) return
      val retryNs = minOf(1_000_000L, frames * 250_000_000L / rate)
      var started = false
      var primed = 0
      var idle = 0
      while (current === take) {
        val startNs = System.nanoTime()
        val tick = take.tick.getAndSet(0)
        if (tick != 0) synth.click(tick == 2)
        take.piano.drain(synth, playAlong = score != null)
        idle = if (synth.active || score?.finished == false) 0 else idle + frames
        if (idle >= rate) return
        if (score == null) synth.render(block) else score.render(block, take.metronome)
        maxRenderNs = maxOf(maxRenderNs, System.nanoTime() - startNs)
        peakVoices = maxOf(peakVoices, synth.size)
        var offset = 0
        while (offset < frames && current === take) {
          val written = player.write(block, offset, frames - offset, AudioTrack.WRITE_NON_BLOCKING)
          check(written >= 0)
          offset += written
          if (!started) {
            primed += written
            if (primed >= frames * (if (score == null) 1 else 2) || written == 0) {
              // Serialize only startup with cancellation. No old generation
              // can start its prefilled track after Pause has returned.
              synchronized(this) {
                if (current !== take) return
                player.play()
                take.track = player
              }
              started = true
            }
          } else if (written == 0) {
            // Backpressure only on the dedicated writer. Retry the exact suffix;
            // no PCM or timeline work is skipped while the sink is full.
            LockSupport.parkNanos(retryNs)
          }
        }
      }
    } catch (failure: Exception) {
      val reason = when {
        failure.message == "Score loop is shorter than one audio frame." -> "This loop is shorter than one audio frame. Choose a longer section."
        failure.message?.startsWith("Score event ") == true -> "A note is shorter than one audio frame. Lower the playback tempo."
        failure.message == "App piano voice capacity exceeded." -> "App piano reached its 256-voice limit. Choose fewer tracks."
        else -> "Audio playback stopped. Check the output route and retry."
      }
      fail(take, reason)
    } finally {
      synchronized(this) {
        if (current === take && take.plan != null) {
          lastScore = take.generation
          lastPosition = 0.0
          cleanup { lastPosition = take.elapsedMs() }
          completed = score?.finished == true && lastPosition >= take.plan.endMs - take.plan.positionMs
          current = null
        } else if (current === take && !take.piano.pending && take.tick.get() == 0) {
          current = null
        }
        take.track = null
      }
      output?.let { player ->
        cleanup {
          val underruns = if (Build.VERSION.SDK_INT >= 24) player.underrunCount else -1
          if (underruns >= 0) AudioMetrics.outputUnderruns.addAndGet(underruns.toLong())
          score?.let {
            AudioMetrics.lastScore = mapOf(
              "generation" to take.generation.toDouble(), "sampleRate" to player.sampleRate.toDouble(),
              "scheduled" to it.scheduled.toDouble(), "triggered" to it.triggered.toDouble(),
              "restored" to it.restored.toDouble(), "released" to it.released.toDouble(),
              "retiredResonances" to it.retiredResonances.toDouble(), "silentRestores" to it.silentRestores.toDouble(),
              "peakVoices" to maxOf(it.peakVoices, peakVoices).toDouble(),
              "maxLateFrames" to it.maxLateFrames.toDouble(), "maxRenderMs" to maxRenderNs / 1e6,
              "scoreUnderruns" to underruns.toDouble()
            )
            if (BuildConfig.PLAYBACK_METRICS || context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) {
              Log.d("KeyFlowPlayback", AudioMetrics.lastScore.toString())
            }
          }
          if (BuildConfig.PLAYBACK_METRICS && take.piano.liveAttacks != 0L) {
            Log.d("KeyFlowPlayback", "generation=${take.generation} playAlong=${score != null} " +
              "liveAttacks=${take.piano.liveAttacks} sustainCommands=${take.piano.sustainCommands} underruns=$underruns")
          }
        }
        cleanup { player.pause() }
        cleanup { player.flush() }
        cleanup { player.release() }
      }
      abandon?.let { cleanup(it) }
      synchronized(this) {
        running = false
        current?.let { wake(it) }
      }
    }
  }
}
