package expo.modules.keyflowaudio.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sin

internal class Synth(private val rate: Int) {
  companion object {
    const val CAPACITY = 256
    const val PEDAL_CAPACITY = 128
    const val RELEASE_MS = 65
    const val RESONANCE_MS = 8000
  }

  private class Voice {
    var note = -1
    var event = -1
    var backing = false
    var pedalled = false
    var phase = 0.0
    var step = 0.0
    var gain = 0.0
    var second = 0.0
    var third = 0.0
    var body = 1.0
    var age = 0L
    var end = 0L
    var resonanceEnd = Long.MAX_VALUE
  }

  private val wave = DoubleArray(4096) { sin(2 * PI * it / 4096) }
  private val steps = DoubleArray(128) { wave.size * 440.0 * 2.0.pow((it - 69) / 12.0) / rate }
  // Neither down fingers nor their released strings borrow a score slot.
  private val voices = Array(CAPACITY + 128 + PEDAL_CAPACITY) { Voice() }
  private var pedalled = 0
  var size = 0
    private set
  var retiredResonances = 0L
    private set
  val resonanceFrames = rate.toLong() * RESONANCE_MS / 1000
  private val resonanceStep = 1.0 / resonanceFrames
  private val attack = rate * 0.003
  private val release = rate * RELEASE_MS / 1000
  private val decay = exp(-1.0 / (rate * 0.55))
  private val clickLength = rate * 0.026
  private var clickStep = 0.0
  private var clickAge = Int.MAX_VALUE
  val active get() = clickAge < clickLength || size > 0

  fun play(note: Int, velocity: Int, durationMs: Double, backing: Boolean = false) {
    if (!backing || velocity == 0) stop(note, backing)
    if (velocity == 0) return
    check(size - pedalled < CAPACITY) { "App piano voice capacity exceeded." }
    val voice = start(note, velocity, -1, 0)
    voice.backing = backing
    voice.end = if (durationMs == 0.0) Long.MAX_VALUE else (rate * durationMs / 1000).toLong().coerceAtLeast(1)
  }

  fun attack(event: Int, note: Int, velocity: Int, age: Long = 0, pedalAt: Long = Long.MAX_VALUE) {
    val voice = start(note, velocity, event, age)
    if (pedalAt != Long.MAX_VALUE) voice.resonanceEnd = pedalAt + resonanceFrames
  }

  // TouchNotes owns one physical press per pitch. A re-strike can replace
  // its own decaying touch tail, never a score gate, even at the same pitch.
  fun touch(note: Int, velocity: Int) {
    if (velocity == 0) return stop(note)
    for (i in 0 until size) {
      if (voices[i].event == -1 && !voices[i].pedalled && voices[i].note == note) {
        remove(i)
        break
      }
    }
    start(note, velocity, -1, 0)
  }

  private fun start(note: Int, velocity: Int, event: Int, age: Long): Voice {
    check(size < voices.size) { "App piano voice capacity exceeded." }
    val voice = voices[size++]
    voice.note = note
    voice.event = event
    voice.backing = false
    voice.pedalled = false
    voice.step = steps[note]
    voice.phase = if (age == 0L) 0.0 else (voice.step * age) % wave.size
    voice.gain = 0.33 * velocity / 127
    voice.second = if (voice.step * 2 < wave.size / 2) 0.28 else 0.0
    voice.third = if (voice.step * 3 < wave.size / 2) 0.16 else 0.0
    voice.age = age
    voice.body = if (age == 0L) 1.0 else decay.pow(age.toDouble())
    voice.end = Long.MAX_VALUE
    voice.resonanceEnd = Long.MAX_VALUE
    return voice
  }

  fun release(event: Int) {
    for (i in 0 until size) {
      val voice = voices[i]
      if (voice.event == event && voice.end == Long.MAX_VALUE) {
        if (voice.age == 0L) remove(i) else voice.end = voice.age
        return
      }
    }
    error("No open gate for score event $event.")
  }

  private fun lift(voice: Voice) {
    // A tap and its lift may reach the live route before the first block.
    val end = if (voice.age == 0L) rate * 6L / 1000 else voice.age
    voice.end = minOf(voice.end, end)
  }

  fun stop(note: Int, backing: Boolean = false) {
    for (i in 0 until size) {
      val voice = voices[i]
      if (voice.event == -1 && !voice.pedalled && voice.note == note && voice.backing == backing) lift(voice)
    }
  }

  fun sustainKey(note: Int) {
    for (i in 0 until size) {
      val voice = voices[i]
      if (voice.event == -1 && !voice.backing && !voice.pedalled && voice.note == note && voice.end == Long.MAX_VALUE) {
        if (pedalled == PEDAL_CAPACITY) lift(voice)
        else {
          voice.pedalled = true
          pedalled++
        }
        return
      }
    }
  }

  fun releaseSustain() {
    for (i in 0 until size) if (voices[i].pedalled) lift(voices[i])
  }

  fun stopBacking() {
    for (i in 0 until size) {
      val voice = voices[i]
      if (voice.backing) voice.end = minOf(voice.end, voice.age)
    }
  }

  fun click(accent: Boolean) {
    clickStep = wave.size * (if (accent) 1760.0 else 1100.0) / rate
    clickAge = 0
  }

  fun silence() {
    clickAge = Int.MAX_VALUE
    pedalled = 0
    size = 0
  }

  fun endPass() {
    clickAge = Int.MAX_VALUE
    for (slot in size - 1 downTo 0) if (voices[slot].event >= 0 || voices[slot].pedalled) remove(slot)
  }

  private fun remove(slot: Int) {
    val voice = voices[slot]
    if (voice.pedalled) pedalled--
    voices[slot] = voices[--size]
    voices[size] = voice
  }

  fun render(block: ShortArray, from: Int = 0, end: Int = block.size) {
    if (!active) {
      block.fill(0, from, end)
      return
    }
    val mask = wave.size - 1
    for (i in from until end) {
      var mix = 0.0
      var slot = 0
      while (slot < size) {
        val v = voices[slot]
        var tail = if (v.age < v.end) 1.0 else 1 - (v.age - v.end).toDouble() / release
        // Only CC64 after key-up. The cubic envelope reaches zero smoothly,
        // and is a function of elapsed samples so a seek restores the same gain.
        val remaining = v.resonanceEnd - v.age
        if (remaining < resonanceFrames) {
          val fraction = remaining * resonanceStep
          tail *= fraction * fraction * fraction
        }
        val envelope = minOf(1.0, minOf(v.age, v.end) / attack) * (0.20 + 0.80 * v.body) * tail
        val p = v.phase.toInt()
        val harmonics = wave[(2 * p) and mask] * v.second + wave[(3 * p) and mask] * v.third
        mix += v.gain * envelope * (wave[p] + harmonics * v.body)
        v.body *= decay
        // The player's virtual pedal is independent of the file's CC64.
        if (v.pedalled) v.gain *= decay
        v.age++
        v.phase += v.step
        if (v.phase >= wave.size) v.phase %= wave.size
        if (v.age >= v.resonanceEnd) {
          if (v.end == Long.MAX_VALUE) retiredResonances++
          remove(slot)
        } else if ((v.age >= v.end && v.age - v.end >= release) || (v.pedalled && v.gain < 1.0 / 65536)) {
          remove(slot)
        } else slot++
      }
      if (clickAge < clickLength) {
        val gain = 1 - clickAge / clickLength
        mix += wave[(clickAge * clickStep).toInt() and mask] * 0.38 * gain * gain
        clickAge++
      }
      block[i] = (32767 * mix / (1 + abs(mix))).toInt().toShort()
    }
  }
}
