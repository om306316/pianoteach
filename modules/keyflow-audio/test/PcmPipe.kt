package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.InputBuffer
import expo.modules.keyflowaudio.core.PitchStream
import expo.modules.keyflowaudio.core.forEachHop
import java.io.File

// One continuous detector, including gaps. Replay delivery at the hop end, not the
// earlier, window-relative attack/release time contained in the payload.
fun main() {
  val recording = when (System.`in`.bufferedReader().readLine()) {
    "fixtures" -> null
    "steinway" -> WavFixtureAudioSource(File("test-results/acoustic/steinway.wav"))
    else -> error("Expected fixtures or steinway")
  }
  var ready = false
  val input = InputBuffer({ ready = true }, { error("PCM input overflow") })
  input.observe(true)
  val rate = recording?.sampleRate ?: 16000
  val stream = PitchStream(rate, input.attach())
  var frames = 0L
  fun play(source: WavFixtureAudioSource, fromMs: Int = 0, toMs: Int = Int.MAX_VALUE) {
    require(source.sampleRate == rate)
    source.forEachHop(stream.hopFrames) { block, endNs ->
      if (endNs > fromMs * 1_000_000L && endNs <= toMs * 1_000_000L) {
        frames += block.size
        val now = frames * 1_000_000_000L / rate
        stream.accept(block, now)
        val batch = if (ready) input.drainJson() else "[]"
        ready = false
        println("[${now / 1_000_000.0},$batch]")
      }
    }
  }
  if (recording != null) return play(recording)

  // Hop-aligned excerpts of the original mono WAVs, per fixtures/expected/audio.txt.
  fun wav(name: String) = WavFixtureAudioSource(File("tests/fixtures/audio/$name.wav"))
  play(wav("silence"))
  play(wav("noise"))
  play(wav("phrase"), 420, 840)
  play(wav("silence"))
  play(wav("C4"))
  play(wav("C4-quiet"))
  play(wav("phrase"), 420, 840)
  play(wav("silence"))
  play(wav("phrase"), 840, 1200)
  play(wav("silence"))
  play(wav("G4"))
}
