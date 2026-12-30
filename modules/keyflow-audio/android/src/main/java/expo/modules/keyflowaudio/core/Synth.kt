package expo.modules.keyflowaudio.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sin

internal class Synth(private val rate: Int) {
  private class Voice {
    var note = -1
    var backing = false
    var phase = 0.0
    var step = 0.0
    var gain = 0.0
    var second = 0.0
    var third = 0.0
    var body = 1.0
    var age = 0L
    var end = 0L
  }

  private val wave = DoubleArray(4096) { sin(2 * PI * it / 4096) }
  private val voices = Array(24) { Voice() }
  private val attack = rate * 0.003
  private val release = rate * 0.065
  private val decay = exp(-1.0 / (rate * 0.55))
  private val clickLength = rate * 0.026
  private var clickStep = 0.0
  private var clickAge = Int.MAX_VALUE
  val active get() = clickAge < clickLength || voices.any { it.note >= 0 }

  fun play(note: Int, velocity: Int, durationMs: Double, backing: Boolean = false) {
    stop(note, backing)
    if (velocity == 0) return
    // Spend release tails and older accompaniment first. Backing can never steal a live key.
    val voice = voices.firstOrNull { it.note < 0 }
      ?: voices.firstOrNull { it.age >= it.end }
      ?: voices.maxBy { if (it.backing) it.age else -1L }.takeIf { it.backing }
      ?: if (backing) return else voices.maxBy { it.age }
    voice.note = note
    voice.backing = backing
    voice.phase = 0.0
    voice.step = wave.size * 440.0 * 2.0.pow((note - 69) / 12.0) / rate
    voice.gain = 0.33 * velocity / 127
    voice.second = if (voice.step * 2 < wave.size / 2) 0.28 else 0.0
    voice.third = if (voice.step * 3 < wave.size / 2) 0.16 else 0.0
    voice.age = 0
    voice.body = 1.0
    voice.end = if (durationMs == 0.0) Long.MAX_VALUE else (rate * durationMs / 1000).toLong().coerceAtLeast(1)
  }

  fun stop(note: Int, backing: Boolean = false) {
    for (voice in voices) if (voice.note == note && voice.backing == backing) voice.end = minOf(voice.end, voice.age)
  }

  fun stopBacking() {
    for (voice in voices) if (voice.backing) voice.end = minOf(voice.end, voice.age)
  }

  fun click(accent: Boolean) {
    clickStep = wave.size * (if (accent) 1760.0 else 1100.0) / rate
    clickAge = 0
  }

  fun silence() {
    clickAge = Int.MAX_VALUE
    for (voice in voices) voice.note = -1
  }

  fun render(block: ShortArray) {
    if (!active) {
      block.fill(0)
      return
    }
    val mask = wave.size - 1
    for (i in block.indices) {
      var mix = 0.0
      for (v in voices) {
        if (v.note < 0) continue
        val tail = if (v.age < v.end) 1.0 else 1 - (v.age - v.end) / release
        if (tail <= 0) {
          v.note = -1
          continue
        }
        val envelope = minOf(1.0, minOf(v.age, v.end) / attack) * (0.20 + 0.80 * v.body) * tail
        val p = v.phase.toInt()
        val harmonics = wave[(2 * p) and mask] * v.second + wave[(3 * p) and mask] * v.third
        mix += v.gain * envelope * (wave[p] + harmonics * v.body)
        v.body *= decay
        v.age++
        v.phase += v.step
        if (v.phase >= wave.size) v.phase %= wave.size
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
