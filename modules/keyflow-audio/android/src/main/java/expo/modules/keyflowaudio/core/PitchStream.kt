package expo.modules.keyflowaudio.core

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.log10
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
private const val ATTACK_RMS = 65.0
private const val STRONG_RMS = 512.0
private const val MAX_ROOM_RMS = 192.0

// Fixed-length YIN difference windows, using the newest samples at every lag.
private class Yin(private val rate: Double) {
  val window = ShortArray((rate * 0.064).roundToInt())
  var rms = 0.0
    private set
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
    rms = sqrt(((squares - sum * sum / size) / size).coerceAtLeast(0.0))
    if (rms < 32.0) return null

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
    return Pitch(69 + 12 * log2(hz / 440.0), 1 - difference[best], rms)
  }
}

// A highly periodic fan or motor can score as well as a string in YIN.
// Require an energy rise for soft attacks, but not for legato at playing level.
private class OnsetGate {
  private val history = DoubleArray(6)
  private var cursor = 0
  private var riseHops = 0
  private var floor = -1.0
  val sustainRms get() = floor * 1.5

  fun update(rms: Double, holding: Boolean): Boolean {
    if (floor < 0) {
      history.fill(rms)
      floor = if (rms >= STRONG_RMS) 0.0 else minOf(rms, MAX_ROOM_RMS)
    }
    val previous = history[cursor]
    history[cursor] = rms
    cursor = (cursor + 1) % history.size
    if (rms >= ATTACK_RMS && rms >= 2 * previous) riseHops = 8
    else if (riseHops > 0) riseHops--

    // Never learn the attack or sustain as background. A quiet gap can
    // lower the estimate promptly, even before the tracker releases.
    if (rms < floor) floor += 0.35 * (rms - floor)
    else if (!holding && riseHops == 0 && rms < STRONG_RMS) {
      floor += 0.16 * (minOf(rms, MAX_ROOM_RMS) - floor)
    }
    return rms >= STRONG_RMS || (riseHops > 0 && rms >= 2.2 * floor)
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

  val holding get() = active >= 0

  fun advance(pitch: Pitch?, timestampNs: Long, allowAttack: Boolean = true) {
    time = maxOf(time, timestampNs)
    // A returning pitch may be the first frame past the dropout limit.
    if (lostAt >= 0 && time - lostAt >= 45_000_000) release()
    if (active >= 0 && pitch != null && pitch.confidence >= 0.65 && abs(pitch.semitones - active) < 0.70) {
      hits = 0
      lostAt = -1
      return
    }
    if (active >= 0 && lostAt < 0) lostAt = time
    // An attack needs more energy than a sustain: piano strings beat as they decay.
    if (allowAttack && pitch != null && pitch.rms >= ATTACK_RMS &&
      pitch.confidence >= (if (pitch.rms < STRONG_RMS) 0.90 else 0.82)) {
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
  private val gate = OnsetGate()
  @Volatile private var lastFrameNs = Long.MIN_VALUE
  @Volatile private var level = 0.0
  @Volatile private var peak = 0.0
  @Volatile private var attacks = 0
  private val tracker = NoteTracker {
    if (it is Input.Note && it.on) attacks++
    emit(it)
  }
  private val hop = (rate * 0.012).roundToInt()
  private val halfWindowNs = (yin.window.size * 500_000_000.0 / rate).toLong()
  private var filled = 0
  val hopFrames = hop * stride

  // Read on the control thread only; never enqueue PCM or one notification per hop.
  fun signal(nowNs: Long) = buildMap<String, Any> {
    fun db(rms: Double) = (20 * log10(rms.coerceAtLeast(0.5) / 32768)).roundToInt()
    val frame = lastFrameNs
    val maximum = peak
    put("sampleRate", sampleRate)
    put("attacks", attacks)
    put("state", when {
      frame == Long.MIN_VALUE -> "waiting"
      nowNs - frame > 1_500_000_000L -> "stalled"
      maximum == 0.0 -> "silent"
      maximum < ATTACK_RMS -> "quiet"
      else -> "signal"
    })
    if (frame != Long.MIN_VALUE) {
      put("levelDb", db(level))
      put("peakDb", db(maximum))
    }
  }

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
    if (filled == window.size) {
      val pitch = yin.detect()
      level = yin.rms
      peak = maxOf(peak, level)
      lastFrameNs = endNs
      val allowAttack = gate.update(yin.rms, tracker.holding)
      tracker.advance(pitch?.takeIf { it.rms >= gate.sustainRms }, endNs - halfWindowNs, allowAttack)
    }
  }
}
