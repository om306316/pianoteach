package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.Input
import expo.modules.keyflowaudio.core.InputBuffer
import expo.modules.keyflowaudio.core.MidiStream
import expo.modules.keyflowaudio.core.MidiTransport
import expo.modules.keyflowaudio.core.NoteTracker
import expo.modules.keyflowaudio.core.PianoCommands
import expo.modules.keyflowaudio.core.Pitch
import expo.modules.keyflowaudio.core.PitchStream
import expo.modules.keyflowaudio.core.Synth
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.random.Random

private fun quoted(value: String) = buildString {
  append('"')
  for (c in value) when (c) {
    '"', '\\' -> append('\\').append(c)
    in '\u0000'..'\u001f' -> append("\\u").append(c.code.toString(16).padStart(4, '0'))
    else -> append(c)
  }
  append('"')
}

internal class HostChecks {
  private val failed = mutableListOf<String>()

  fun run(name: String, category: String, method: String, input: String, expected: String, test: () -> String): String {
    val result = runCatching(test)
    val fields = mapOf(
      "name" to name, "category" to category, "method" to method, "input" to input, "expected" to expected,
      "actual" to result.getOrElse { it.toString() }, "status" to if (result.isSuccess) "PASS" else "FAIL"
    )
    val record = fields.entries.joinToString(",", "{", "}") { (key, value) ->
      "\"$key\":${quoted(value)}"
    }
    println("KEYFLOW_RESULT $record")
    result.exceptionOrNull()?.let {
      failed += name
      it.printStackTrace()
    }
    return record
  }

  fun finish() = check(failed.isEmpty()) { "Failed host checks: ${failed.joinToString()}" }
}

private fun bytes(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

private fun midi(): String {
  val packet = bytes(
    0x90, 60, 0xf8, 95, 64, 89, 60, 0, 0x80, 64, 37,
    0xc1, 9, 11, 0xd3, 120, 0xe3, 80, 81, 0xa3, 0, 66,
    0x9f, 127, 1, 0xbf, 64, 64, 64, 96, 64, 63, 0x8f, 127, 0
  )
  for (split in 0..packet.size) {
    val events = mutableListOf<Input>()
    val parser = MidiStream { events.add(it) }
    val framed = bytes(0x91, 7, 8) + packet + bytes(0x91, 9, 10)
    parser.feed(framed, 3, split, 80, 100)
    parser.feed(framed, 3 + split, packet.size - split, 90, 100)
    val notes = events.filterIsInstance<Input.Note>()
    check(notes.map { it.note } == listOf(60, 64, 60, 64, 127, 127))
    check(notes.map { it.on } == listOf(true, true, false, false, true, false))
    check(notes.map { it.velocity } == listOf(95, 89, 0, 37, 1, 0))
    check(notes.map { it.channel } == listOf(0, 0, 0, 0, 15, 15))
    val pedal = events.filterIsInstance<Input.Pedal>()
    check(pedal.size == 2 && pedal[0].channel == 15 && pedal[0].down && !pedal[1].down)
    check(events.zipWithNext().all { (a, b) -> a.timeNs <= b.timeNs })
  }

  val events = mutableListOf<Input>()
  var repairs = 0
  val parser = MidiStream({ repairs++ }) { events.add(it) }
  fun send(t: Long, vararg data: Int) = parser.feed(bytes(*data), 0, data.size, t, 50_000_000)
  send(1_000_000, 0x90, 60)
  send(2_000_000, 0xfe, 88, 0x91, 60, 90, 0xf0, 50, 60)
  send(3_000_000, 80, 90, 0xf7, 60, 0, 0x91, 65, 0xf2, 1, 2, 67, 97)
  send(4_000_000, 0x81, 60, 23)
  send(1, 0x90, 60, 0)
  send(0, 0x90, 61, 100, 62)
  parser.reset()
  send(80_000_000, 99, 63, 100, 0x80, 61, 0)
  val notes = events.filterIsInstance<Input.Note>()
  check(notes.size == 6 && repairs == 3)
  check(notes[0].timeNs == 1_000_000L)
  check(notes[2].durationNs == 2_000_000L && notes[3].durationNs == 3_000_000L)
  check(notes[4].timeNs == 50_000_000L && notes[5].durationNs == null)
  check(notes[3].payload()["durationMs"] == 3.0)

  events.clear()
  for (channel in 0..15) {
    send(50_000_000, 0x90 + channel, 60, 95, 0xb0 + channel, 64, 127)
  }
  for (channel in 15 downTo 0) send(50_000_000, 0xb0 + channel, 123, 0, 121, 0)
  for (channel in 0..15) {
    val keys = events.filterIsInstance<Input.Note>().filter { it.channel == channel }
    val pedals = events.filterIsInstance<Input.Pedal>().filter { it.channel == channel }
    check(keys.map { it.on } == listOf(true, false) && keys.last().durationNs == 0L)
    check(pedals.map { it.down } == listOf(true, false))
  }
  val channels = events.filterIsInstance<Input.Note>().map { it.channel }.distinct().size
  return "${packet.size + 1} packet splits passed; $repairs timestamps repaired; " +
    "$channels channels with balanced keys and pedal"
}

private fun midiConnections(): String {
  val queue = InputBuffer({}, { error("Unexpected overflow") })
  queue.observe(true)
  val readers = mutableListOf<MidiStream>()
  var closes = 0
  val transport = object : MidiTransport(queue) {
    override fun subscribe(stream: MidiStream) {
      readers.add(stream)
      if (readers.size == 1) {
        stream.feed(bytes(144, 60, 80), 0, 3, 10, 10)
        error("Second port unavailable")
      }
    }

    override fun unsubscribe() { closes++ }
  }
  val failure = runCatching { transport.connect() }.exceptionOrNull()
  check(failure?.message == "Second port unavailable")
  check(!transport.active && closes == 1 && queue.drain().isEmpty())
  transport.connect()
  readers[1].feed(bytes(144, 62), 0, 2, 20, 20)
  transport.disconnect()
  transport.disconnect()
  transport.connect()
  for (old in readers.take(2)) old.feed(bytes(144, 67, 90), 0, 3, 30, 30)
  readers.last().feed(bytes(90, 144, 64, 85), 0, 4, 40, 40)
  val received = queue.drain().single() as Input.Note
  check(transport.active && received.note == 64 && received.on)
  transport.disconnect()
  check(!transport.active && closes == 3)
  return "Failed open rolled back; stale receivers and partial D4 discarded; only E4 received after reconnect"
}

private fun buffering(): String {
  var wakes = 0
  var overflow: Long? = null
  val queue = InputBuffer({ wakes++ }, { overflow = it })
  queue.observe(true)
  val old = queue.attach()
  old(Input.Note(1, true, 50, 90, 0))
  old(Input.Note(1, true, 54, 90, 0))
  val batch = queue.drain().size
  check(wakes == 1 && batch == 2)
  val fresh = queue.attach()
  old(Input.Note(2, false, 54, 0, 0))
  val stale = queue.drain().size
  check(stale == 0)
  repeat(300) { fresh(Input.Note(3, true, 60, 90, 0)) }
  val token = checkNotNull(overflow)
  check(wakes == 2 && queue.hasFailed(token) && queue.drain().isEmpty())
  val resumed = queue.attach()
  check(!queue.hasFailed(token))
  resumed(Input.Pedal(4, 0, true))
  queue.observe(false)
  check(wakes == 3 && queue.drain().isEmpty())
  return "$batch events on first wake; $stale stale events; overflow invalidated; $wakes wakes including recovery"
}

private fun pitch(): String {
  val rates = listOf(16000, 44100, 48000)
  var pairs = 0
  for (rate in rates) {
    val notes = mutableListOf<Input.Note>()
    val detector = PitchStream(rate) { notes.add(it as Input.Note) }
    val noise = Random(7)
    var frames = 0L
    fun feed(hops: Int, sample: (Long) -> Short) {
      repeat(hops) {
        val block = ShortArray(detector.hopFrames) { sample(frames++) }
        detector.accept(block, frames * 1_000_000_000 / rate)
      }
    }
    fun signal() = detector.signal(frames * 1_000_000_000 / rate)
    check(signal()["state"] == "waiting" && "levelDb" !in signal())
    feed(12) { 0 }
    check(signal()["state"] == "silent" && signal()["attacks"] == 0)
    feed(8) { (25 * sin(it.toDouble())).toInt().toShort() }
    check(signal()["state"] == "quiet")
    feed(12) { noise.nextInt(-2500, 2500).toShort() }
    check(notes.isEmpty())
    check(signal()["state"] == "signal" && signal()["attacks"] == 0)
    val targets = listOf(36, 60, 69, 84, 96)
    for (target in targets) {
      val step = 2 * PI * 440 * 2.0.pow((target - 69) / 12.0) / rate
      feed(30) { (8000 * sin(it * step) + 2400 * sin(2 * it * step)).toInt().toShort() }
      feed(14) { 0 }
    }
    check(notes.map { it.note } == targets.flatMap { listOf(it, it) }) {
      "Unexpected pitches at $rate: ${notes.map { it.note }}"
    }
    check(signal()["attacks"] == targets.size && signal()["sampleRate"] == rate)
    check((signal()["peakDb"] as Int) in -17..-12 && signal()["levelDb"] == -96)
    check(detector.signal(frames * 1_000_000_000 / rate + 2_000_000_000)["state"] == "stalled")
    for ((on, off) in notes.chunked(2)) {
      check(on.on && on.confidence in 0.82..1.0 && on.channel == null)
      check(!off.on && off.durationNs == off.timeNs - on.timeNs)
      check(checkNotNull(off.durationNs) in 300_000_000L..430_000_000L)
      check(off.payload()["source"] == "microphone")
      pairs++
    }

    notes.clear()
    val step = 2 * PI * 1046.5 / rate
    for (gain in listOf(160, 64, 160)) {
      feed(16) { (gain * sin(it * step)).toInt().toShort() }
    }
    feed(12) { 0 }
    check(notes.map { it.on } == listOf(true, false)) { "A quiet sustain must not retrigger at $rate Hz." }

    notes.clear()
    val c4 = 2 * PI * 440 * 2.0.pow(-9.0 / 12) / rate
    repeat(2) {
      feed(20) { (8000 * sin(it * c4)).toInt().toShort() }
      feed(7) { 0 }
    }
    feed(8) { 0 }
    check(notes.map { it.note to it.on } == listOf(60 to true, 60 to false, 60 to true, 60 to false)) {
      "Two C4 strikes separated by seven hops at $rate Hz: ${notes.map { it.note to it.on }}"
    }
    notes.clear()
    val soft = listOf(34, 60, 60, 96)
    for (target in soft) {
      val radians = 2 * PI * 440 * 2.0.pow((target - 69) / 12.0) / rate
      feed(24) { (116 * sin(it * radians)).toInt().toShort() }
      feed(7) { 0 }
    }
    feed(8) { 0 }
    check(notes.map { it.note to it.on } == soft.flatMap { listOf(it to true, it to false) }) {
      "Quiet isolated tones and repeat at $rate Hz: ${notes.map { it.note to it.on }}"
    }
  }
  return "$pairs pitch/release pairs plus 12 soft strikes across ${rates.size} rates; no noise attacks or sustain retriggers"
}

private fun tonalRoom(): String {
  val rate = 16000
  val notes = mutableListOf<Input.Note>()
  val detector = PitchStream(rate) { notes += it as Input.Note }
  val block = ShortArray(detector.hopFrames)
  val random = Random(91)
  var frame = 0L
  var phase = 0.0
  fun feed(hops: Int, note: Int? = null, gain: Int = 0) {
    val step = note?.let { 2 * PI * 440 * 2.0.pow((it - 69) / 12.0) / rate } ?: 0.0
    val start = frame
    repeat(hops) {
      for (i in block.indices) {
        val t = frame.toDouble() / rate
        val hz = 97 + 10 * sin(2 * PI * 0.29 * t) + 2 * sin(2 * PI * 1.1 * t)
        phase += 2 * PI * hz / rate
        // A wandering fundamental or its octave, occasional slow swells and short broadband bursts.
        val carrier = if ((t / 3).toInt() % 4 == 1) sin(2 * phase) else sin(phase)
        val swell = if (t < 60 && t % 11 < 1.5) 145 * (1 - cos(2 * PI * (t % 11) / 1.5)) else 0.0
        val hum = 1.414 * (67 + 15 * cos(2 * PI * 0.64 * t) + swell) * carrier
        val noise = if (t < 60 && t % 5 in 2.0..2.05) random.nextInt(-500, 501) else random.nextInt(-14, 15)
        val age = frame - start
        val envelope = minOf(1.0, age / 128.0, (hops * block.size - age) / 192.0)
        val tone = gain * envelope * (sin(step * age) + 0.22 * sin(2 * step * age))
        block[i] = (hum + noise + tone).toInt().toShort()
        frame++
      }
      detector.accept(block, frame * 1_000_000_000 / rate)
    }
  }
  feed(5000)
  val peak = detector.signal(frame * 1_000_000_000 / rate)["peakDb"] as Int
  val before = notes.size
  val falseAttacks = notes.count { it.on }
  val targets = listOf(43, 59, 62, 64, 67, 67, 93)
  for ((index, note) in targets.withIndex()) {
    feed(32, note, if (index < 2) 420 else 4200)
    feed(16)
  }
  val played = notes.drop(before)
  val result = "$falseAttacks attacks in 60 s of hum (peak $peak dBFS); overlay=${played.filter { it.on }.map { it.note }}"
  check(peak in -41..-38 && falseAttacks == 0) { result }
  check(played.map { it.note to it.on } == targets.flatMap { listOf(it to true, it to false) }) { result }
  return result
}

private fun tracking(): String {
  val notes = mutableListOf<Input.Note>()
  val tracker = NoteTracker { notes.add(it as Input.Note) }
  var time = 0L
  fun frame(pitch: Double?, confidence: Double = 0.95, level: Double = 100.0) {
    tracker.advance(pitch?.let { Pitch(it, confidence, level) }, time)
    time += 12_000_000
  }
  repeat(4) { frame(60.0, 0.7) }
  repeat(4) { frame(60.0, 0.84) }
  repeat(5) { frame(60.0, level = 44.0) }
  check(notes.isEmpty())
  repeat(3) { frame(60.1) }
  repeat(3) { frame(null) }
  repeat(9) { frame(60.0, level = 44.0) }
  repeat(5) { frame(60.6, 0.7) }
  check(notes.size == 1)
  repeat(3) { frame(64.0) }
  check(notes.map { it.on } == listOf(true, false, true))
  check(notes[1].timeNs == notes[2].timeNs && notes[2].note == 64)
  val gapStart = time
  repeat(4) { frame(null) }
  repeat(3) { frame(64.0) }
  check(notes.map { it.on } == listOf(true, false, true, false, true))
  check(notes[3].timeNs == gapStart && notes[4].timeNs == gapStart + 48_000_000)
  repeat(6) { frame(null) }
  check(notes.size == 6 && !notes.last().on && notes.last().note == 64)
  return notes.joinToString { "${it.note} ${if (it.on) "on" else "off"} at ${it.timeNs / 1_000_000} ms" }
}

private fun playback(): String {
  val synth = Synth(48000)
  val block = ShortArray(480)
  synth.play(69, 100, 0.0)
  repeat(100) { synth.render(block) }
  val held = block.count { it != 0.toShort() }
  check(synth.active && held > 0)
  synth.stop(69)
  synth.render(block)
  check(synth.active)
  repeat(8) { synth.render(block) }
  check(!synth.active && block.all { it == 0.toShort() })
  synth.click(true)
  synth.stop(60)
  synth.render(block)
  val click = block.count { it != 0.toShort() }
  check(click > 0)
  repeat(2) { synth.render(block) }
  check(!synth.active)
  repeat(128) { synth.play(it, 127, 40.0) }
  repeat(12) { synth.render(block) }
  check(!synth.active)
  synth.play(72, 64, 0.0)
  synth.click(false)
  synth.silence()
  synth.render(block)
  check(!synth.active && block.all { it == 0.toShort() })
  return "Nonzero samples in 10 ms: held=$held, click=$click; timed voices released; final output silent"
}

private fun backing(): String {
  val queue = PianoCommands()
  val mix = Synth(48000)
  val solo = Synth(48000)
  val actual = ShortArray(480)
  val expected = ShortArray(480)
  fun sameAfter(blocks: Int): Boolean {
    repeat(blocks) {
      mix.render(actual)
      solo.render(expected)
    }
    return actual.contentEquals(expected)
  }
  solo.play(62, 101, 0.0)
  queue.play(62, 101, 0.0)
  queue.play(62, 75, 500.0, backing = true)
  queue.drain(mix)
  check(!sameAfter(1))
  // Pressure the voice limit with the learner's note already older than the new arrivals.
  for (note in 36..66) queue.play(note, 90, 2000.0, backing = true)
  queue.drain(mix)
  check(!sameAfter(1))
  queue.play(72, 90, 2000.0, backing = true)
  queue.stopBacking()
  queue.drain(mix)
  check(sameAfter(9) && mix.active)
  queue.play(62, 0, 0.0)
  queue.drain(mix)
  repeat(9) { mix.render(actual) }
  check(!mix.active)

  solo.silence()
  solo.play(62, 70, 400.0, backing = true)
  queue.play(62, 70, 400.0, backing = true)
  queue.play(62, 101, 0.0)
  queue.drain(mix)
  check(!sameAfter(1))
  queue.play(62, 0, 0.0)
  queue.drain(mix)
  check(sameAfter(9) && mix.active)
  check(sameAfter(40) && !mix.active)
  return "Held learner PCM survived 31 backing attacks and a loop reset; learner release preserved timed backing PCM"
}

// Optional local probe: raw mono 16 kHz signed little-endian PCM via stdin.
private fun probe() {
  val stream = PitchStream(16000) { event ->
    if (event is Input.Note) {
      val action = if (event.on) "on" else "off"
      println("$action ${event.note} at ${event.timeNs / 1_000_000} ms confidence ${event.confidence}")
    }
  }
  val pcm = ShortArray(stream.hopFrames)
  val bytes = ByteArray(pcm.size * 2)
  var frames = 0L
  while (System.`in`.readNBytes(bytes, 0, bytes.size) == bytes.size) {
    for (i in pcm.indices) {
      pcm[i] = ((bytes[2 * i].toInt() and 255) or (bytes[2 * i + 1].toInt() shl 8)).toShort()
    }
    frames += pcm.size
    stream.accept(pcm, frames * 1_000_000_000 / 16000)
  }
}

fun main(args: Array<String>) {
  if (args.contentEquals(arrayOf("--pcm16"))) return probe()
  val checks = HostChecks()
  checks.run("MIDI parser", "MIDI", "JVM MidiStream", "Split packets, running status, real-time, SysEx, CC64 and resets",
    "Six key and two pedal events at every split; three timestamp repairs; all 16 channels reset", ::midi)
  checks.run("MIDI transport lifecycle", "MIDI", "JVM MidiTransport with retained receiver callbacks",
    "Open failure, partial message, repeated disconnect, reconnect, late packets",
    "Discard pending input after failure; no stale delivery to the new connection", ::midiConnections)
  checks.run("MIDI ports", "MIDI", "JVM MidiPorts", "USB/BLE lifecycle",
    "Close late handles, recover from removal and confirm BLE from input, not a proxy", ::midiLifecycle)
  checks.run("Bounded input buffer", "Audio", "JVM InputBuffer", "Replace session, send 300 queued attacks, recover",
    "One wake per batch; no stale events; overflow invalidates only that session", ::buffering)
  checks.run("Synthetic pitch and sustain", "Audio", "JVM PitchStream", "Noise, five tones and repeated C4 at 16/44.1/48 kHz",
    "15 matched pairs, 12 soft strikes; quiet sustains stay active; separate repeated C4s", ::pitch)
  checks.run("Tonal room noise and piano", "Audio", "JVM PitchStream", "16 kHz synthetic varying hum, swells, noise and single notes",
    "No attacks in one minute of room tone; two quiet and five deliberate strikes with matched releases", ::tonalRoom)
  checks.run("Pitch hysteresis", "Audio", "JVM NoteTracker", "Energy dips, C4 to E4, 36 and 48 ms gaps",
    "Preserve brief dropout; separate repeated notes after timeout; no stuck note", ::tracking)
  checks.run("Synth and independent click", "Audio", "JVM Synth", "Held, stopped, click, 128 timed requests and silence",
    "Nonzero hold, gradual release, click unaffected by note-off, final zero block", ::playback)
  checks.run("Sample-clock piano playback", "Audio", "JVM ScorePlayer and Synth at 44.1 and 48 kHz",
    "Overlapping unisons, re-strikes, seek, interrupted count-in, loop and voice pressure",
    "Exact PCM, no stale or shifted events, reject over-capacity before playback", ::scorePlayback)
  checks.run("Long file pedal", "Audio", "JVM ScorePlayer and Synth at 44.1 kHz",
    "A held key and 300 repeated notes under one pedal, seek near pedal-up and loop",
    "Keep all gate identities without reserving voices for inaudible strings", ::scoreSustain)
  checks.run("Live Sustain", "Audio", "JVM PianoCommands, ScorePlayer and Synth",
    "Concurrent live and scheduled unisons, re-strikes, pedal-up, loop restart, capacity and decay",
    "Only live releases ring; keys, score and backing retain their original gates", ::liveSustain)
  checks.run("Independent accompaniment", "Audio", "JVM PianoCommands and Synth",
    "Same-block unisons in both orders, voice pressure, loop reset and note-off",
    "After either owner releases, the remaining PCM matches its solo render", ::backing)
  wavFixtureChecks(checks)
  checks.finish()
}
