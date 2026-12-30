package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.Input
import expo.modules.keyflowaudio.core.PitchStream
import expo.modules.keyflowaudio.core.forEachHop
import java.io.File
import java.security.MessageDigest
import java.util.HexFormat
import java.util.Locale

// Explicit local-only entry point. The normal host suite never fetches or requires a recording.
object AcousticPianoTest {
  private const val NAME = "GPiano_sus_A5_v3_rr1_Player.wav"
  private const val SOURCE = "https://raw.githubusercontent.com/sgossner/VCSL/" +
    "c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/Chordophones/Zithers/Grand%20Piano%2C%20Kawai/Sustains/$NAME"
  private const val SHA256 = "b668befa5fe6f9b547523de070955148f8367c64315eac5f327744fe34761f16"
  private const val MAP = "https://github.com/sgossner/VCSL/blob/dfcf4a4918771eee884b96ad4493de82ef84daf6/" +
    "Chordophones/Zithers/Grand%20Piano%2C%20Kawai.sfz#L1252-L1253"

  @JvmStatic fun main(args: Array<String>) {
    require(args.isEmpty())
    val root = File("test-results")
    val checks = HostChecks()
    val record = checks.run(
      "Kawai grand isolated A6", "Acoustic piano (host)",
      "Local stereo average -> WavFixtureAudioSource -> PitchStream; JVM ${System.getProperty("java.version")}",
      "Versilian Studios VCSL CC0-1.0 $SOURCE SHA-256=$SHA256",
      "Exactly one attack, MIDI 93 per pitch_keycenter at $MAP; no timing annotations"
    ) {
      val file = root.resolve("acoustic").resolve(NAME)
      check(file.isFile && file.length() == 805560L) { "Missing or wrong-size $NAME; see docs/AUDIO_ENGINE.md" }
      val hash = MessageDigest.getInstance("SHA-256").digest(file.readBytes())
      check(HexFormat.of().formatHex(hash) == SHA256) { "Unexpected SHA-256 for $NAME" }
      val source = WavFixtureAudioSource(file, downmixStereo = true)
      val events = mutableListOf<Input.Note>()
      val stream = PitchStream(source.sampleRate) { events.add(it as Input.Note) }
      source.forEachHop(stream.hopFrames, stream::accept)
      val attacks = events.filter { it.on }.map { it.note }
      val details = events.joinToString { note ->
        val action = if (note.on) "on" else "off"
        "%s %d at %.2f ms (confidence %.3f)".format(Locale.ROOT, action, note.note, note.timeNs / 1e6, note.confidence)
      }
      val actual = "${source.frameCount} frames at ${source.sampleRate} Hz; attacks=$attacks; file offsets: $details"
      check(attacks == listOf(93)) { actual }
      actual
    }
    val report = root.resolve("logs").resolve("external-acoustic.json")
    report.parentFile.mkdirs()
    report.writeText("[$record]\n")
    checks.finish()
  }
}
