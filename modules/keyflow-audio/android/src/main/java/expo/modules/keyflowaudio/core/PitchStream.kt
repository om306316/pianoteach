package expo.modules.keyflowaudio.core

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.log2
import kotlin.math.roundToInt
import kotlin.math.sqrt

internal interface AudioFrameSource {
  val sampleRate: Int
  val endNs: Long

  // Fill one mono PCM16 hop and set its end timestamp, or return false on stop/EOF.
  fun read(block: ShortArray): Boolean
}

internal inline fun AudioFrameSource.forEachHop(size: Int, process: (ShortArray, Long) -> Unit) {
  val block = ShortArray(size)
  try {
    while (read(block)) process(block, endNs)
  } finally {
    block.fill(0)
  }
}

internal data class Pitch(val semitones: Double, val confidence: Double, val rms: Double)

// Fixed-length YIN difference windows, using the newest samples at every lag.
private class Yin(private val rate: Double) {
  val window = ShortArray((rate * 0.064).roundToInt())
  private val firstLag = (rate / 2200).toInt().coerceAtLeast(2)
  private val lastLag = ceil(rate / 55).toInt()
  private val difference = DoubleArray(lastLag + 2)

  fun detect(): Pitch? {
    var sum = 0.0
    var squares = 0.0
    val from = lastLag + 1
    val size = window.size - from
    for (i in from until window.size) {
      val sample = window[i].toDouble()
      sum += sample
      squares += sample * sample
    }
    val energy = (squares - sum * sum / size) / size
    if (energy < 32.0 * 32.0) return null

    difference[0] = 1.0
    var total = 0.0
    var best = 0
    for (lag in 1..lastLag + 1) {
      var delta = 0.0
      for (i in from until window.size) {
        val d = (window[i] - window[i - lag]).toDouble()
        delta += d * d
      }
      total += delta
      difference[lag] = if (total == 0.0) 1.0 else lag * delta / total
      if (lag <= firstLag) continue
      val middle = difference[lag - 1]
      if (middle <= difference[lag] && middle < difference[lag - 2] && middle < difference[best]) {
        best = lag - 1
        if (middle < 0.15) break
      }
    }
    if (best == 0 || difference[best] > 0.35) return null
    val left = difference[best - 1]
    val right = difference[best + 1]
    val period = best + 0.5 * (left - right) / (left + right - 2 * difference[best])
    val hz = rate / period
    if (hz !in 55.0..2200.0) return null
    return Pitch(69 + 12 * log2(hz / 440.0), 1 - difference[best], sqrt(energy))
  }
}

internal class NoteTracker(private val emit: (Input) -> Unit) {
  private var active = -1
  private var started = 0L
  private var confidence = 0.0
  private var lostAt = -1L
  private var candidate = -1
  private var candidateTime = 0L
  private var hits = 0
  private var time = 0L

  fun advance(pitch: Pitch?, timestampNs: Long) {
    time = maxOf(time, timestampNs)
    if (active >= 0 && pitch != null && pitch.confidence >= 0.65 && abs(pitch.semitones - active) < 0.70) {
      hits = 0
      lostAt = -1
      return
    }
    if (active >= 0 && lostAt < 0) lostAt = time
    // An attack needs more energy than a sustain: piano strings beat as they decay.
    if (pitch != null && pitch.confidence >= 0.82 && pitch.rms >= 65.0) {
      val note = pitch.semitones.roundToInt()
      if (hits == 0 || candidate != note) {
        candidate = note
        candidateTime = time
        hits = 0
      }
      if (++hits == 3) {
        release()
        active = note
        started = candidateTime
        confidence = pitch.confidence
        hits = 0
        val velocity = (127 * sqrt(pitch.rms / 8192)).roundToInt().coerceIn(1, 127)
        emit(Input.Note(started, true, active, velocity, confidence = confidence))
        return
      }
    } else hits = 0
    if (lostAt >= 0 && time - lostAt >= 45_000_000) release()
  }

  private fun release() {
    if (active < 0) return
    emit(Input.Note(lostAt, false, active, 0, confidence = confidence, durationNs = lostAt - started))
    active = -1
    lostAt = -1
  }
}

internal class PitchStream(private val sampleRate: Int, emit: (Input) -> Unit) {
  private val stride = (sampleRate / 16000).coerceAtLeast(1)
  private val rate = sampleRate.toDouble() / stride
  private val yin = Yin(rate)
  private val tracker = NoteTracker(emit)
  private val hop = (rate * 0.012).roundToInt()
  private val halfWindowNs = (yin.window.size * 500_000_000.0 / rate).toLong()
  private var filled = 0
  val hopFrames = hop * stride

  fun accept(pcm: ShortArray, endNs: Long) {
    require(pcm.size == hopFrames)
    val window = yin.window
    window.copyInto(window, 0, hop)
    var index = 0
    for (i in window.size - hop until window.size) {
      var sum = 0
      repeat(stride) { sum += pcm[index++] }
      window[i] = (sum / stride).toShort()
    }
    filled = minOf(filled + hop, window.size)
    if (filled == window.size) tracker.advance(yin.detect(), endNs - halfWindowNs)
  }
}
