package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.Input
import expo.modules.keyflowaudio.core.PitchStream
import expo.modules.keyflowaudio.core.forEachHop
import java.io.File
import java.util.Locale
import kotlin.math.abs
import kotlin.math.ceil

private const val ONSET_LIMIT_MS = 60
private const val DURATION_LIMIT_MS = 72
private const val METHOD = "Host JVM synthetic WAV: WavFixtureAudioSource -> PitchStream"

private data class Target(val midi: Int, val startMs: Int, val durationMs: Int, val gain: Int) {
  override fun toString() = "$midi@$startMs/${durationMs}ms"
}

private data class Fixture(val file: File, val rate: Int, val lengthMs: Int, val noisePeak: Int, val targets: List<Target>) {
  val overlap = targets.zipWithNext().any { (a, b) -> a.startMs + a.durationMs > b.startMs }
}

private fun fixtures(schedule: File): List<Fixture> {
  val folder = schedule.parentFile.parentFile.resolve("audio")
  val rows = schedule.readLines().filterNot { it.isBlank() || it.startsWith("#") }
  val cases = rows.map { line ->
    val fields = line.trim().split(Regex("\\s+"))
    val targets = fields.drop(4).map {
      val (midi, start, duration, gain) = it.split(':').map(String::toInt)
      Target(midi, start, duration, gain)
    }
    Fixture(folder.resolve(fields[0]), fields[1].toInt(), fields[2].toInt(), fields[3].toInt(), targets)
  }
  val files = folder.listFiles().orEmpty().filter { it.extension == "wav" }
  check(cases.isNotEmpty() && cases.map { it.file }.sorted() == files.sorted()) {
    "WAVs and $schedule must correspond one-to-one"
  }
  return cases
}

private fun Double.f(digits: Int = 2) = "%.${digits}f".format(Locale.ROOT, this)

private data class Detection(
  val midi: Int, val startMs: Double, val durationMs: Double, val confidence: Double, val decisionMs: Double
) {
  override fun toString() = "$midi@${startMs.f()}/${durationMs.f()}ms c=${confidence.f(3)}"
}

private data class WavRun(val fixture: Fixture, val peak: Int, val notes: List<Detection>, val processingUs: List<Double>)

private fun detect(fixture: Fixture): WavRun {
  val source = WavFixtureAudioSource(fixture.file)
  check(source.sampleRate == fixture.rate && source.frameCount == fixture.lengthMs * fixture.rate / 1000) {
    "Wrong WAV rate or length: ${source.sampleRate} Hz, ${source.frameCount} frames"
  }
  val preludeMs = fixture.targets.firstOrNull()?.startMs ?: fixture.lengthMs
  val noise = source.peak(preludeMs * source.sampleRate / 1000)
  check(noise in fixture.noisePeak * 9 / 10..fixture.noisePeak) { "Unexpected prelude peak: $noise" }
  val peak = source.peak()
  if (!fixture.overlap && fixture.targets.isNotEmpty()) {
    val gain = fixture.targets.maxOf { it.gain }
    check(peak in gain / 2..gain + fixture.noisePeak) { "Unexpected signal peak: $peak" }
  }
  val events = mutableListOf<Pair<Input.Note, Long>>()
  val detector = PitchStream(source.sampleRate) { events.add(it as Input.Note to source.endNs) }
  val costs = mutableListOf<Double>()
  source.forEachHop(detector.hopFrames) { block, endNs ->
    val before = System.nanoTime()
    detector.accept(block, endNs)
    costs.add((System.nanoTime() - before) / 1000.0)
  }
  check(costs.size == (source.frameCount + detector.hopFrames - 1) / detector.hopFrames)
  check(events.zipWithNext().all { (a, b) -> a.first.timeNs <= b.first.timeNs })
  val notes = events.chunked(2).map { pair ->
    val (on, decision) = pair.first()
    val off = pair.last().first
    check(on.on && !off.on && on.note == off.note && on.channel == null && off.channel == null) {
      "Unbalanced or overlapping note near ${on.timeNs / 1_000_000} ms"
    }
    check(on.velocity in 1..127 && off.velocity == 0 && on.confidence in 0.82..1.0)
    val duration = checkNotNull(off.durationNs)
    check(duration > 0 && duration == off.timeNs - on.timeNs)
    Detection(on.note, on.timeNs / 1e6, duration / 1e6, on.confidence, decision / 1e6)
  }
  return WavRun(fixture, peak, notes, costs)
}

private fun distribution(values: List<Double>): String {
  val sorted = values.sorted()
  fun rank(p: Double) = sorted[ceil(sorted.size * p).toInt() - 1].f()
  return "n=${sorted.size} p50=${rank(0.5)} p95=${rank(0.95)} max=${sorted.last().f()}"
}

private fun score(runs: List<WavRun>): String {
  val expected = runs.sumOf { it.fixture.targets.size }
  val detected = runs.flatMap { it.notes }
  val onsetErrors = mutableListOf<Double>()
  val durationErrors = mutableListOf<Double>()
  val decisions = mutableListOf<Double>()
  for (run in runs) {
    val remaining = run.fixture.targets.toMutableList()
    for (note in run.notes) {
      val target = remaining.filter { it.midi == note.midi }.minByOrNull { abs(it.startMs - note.startMs) } ?: continue
      val offset = abs(target.startMs - note.startMs)
      if (offset > ONSET_LIMIT_MS) continue
      remaining.remove(target)
      onsetErrors.add(offset)
      durationErrors.add(abs(target.durationMs - note.durationMs))
      decisions.add(note.decisionMs - target.startMs)
    }
  }
  val tp = onsetErrors.size
  val fp = detected.size - tp
  val fn = expected - tp
  val actual = buildString {
    if (runs.size == 1) append("peak=${runs.first().peak} events=$detected; ")
    else append("${runs.size} scored WAVs; ")
    append("detected=${detected.size} TP=$tp FP=$fp FN=$fn; ")
    if (expected > 0) append("pitch hits=$tp/$expected (${(100.0 * tp / expected).f()}%); ")
    if (detected.isNotEmpty()) {
      val confidence = detected.map { it.confidence }
      append("confidence min=${confidence.min().f(3)} mean=${confidence.average().f(3)}; ")
    }
    if (tp > 0) {
      append("onset MAE=${onsetErrors.average().f()} ms; ")
      append("duration MAE=${durationErrors.average().f()} max=${durationErrors.max().f()} ms; ")
      append("decision ms ${distribution(decisions)}; ")
    }
    append("host processing us/hop ${distribution(runs.flatMap { it.processingUs })}")
  }
  check(fp == 0 && fn == 0 && durationErrors.all { it <= DURATION_LIMIT_MS }) { actual }
  return actual
}

internal fun wavFixtureChecks(checks: HostChecks) {
  val schedule = File("tests", "fixtures").resolve("expected").resolve("audio.txt")
  val criteria = "Exact MIDI within $ONSET_LIMIT_MS ms, duration within $DURATION_LIMIT_MS ms, no extra attacks"
  checks.run("WAV monophonic summary", "Audio", METHOD, schedule.path, criteria) {
    val cases = fixtures(schedule)
    val scored = mutableListOf<WavRun>()
    for (fixture in cases) {
      val expected = when {
        fixture.overlap -> "Single-voice safety only: no overlapping or unbalanced output; chord pitch unsupported"
        fixture.targets.isEmpty() -> "No attacks"
        else -> "${fixture.targets}; $criteria"
      }
      val input = "${fixture.file.path} ${fixture.rate} Hz ${fixture.lengthMs} ms noise peak=${fixture.noisePeak}"
      val label = if (fixture.overlap) "output bound only: ${fixture.targets}" else fixture.file.nameWithoutExtension
      checks.run("WAV $label", "Audio", METHOD, input, expected) {
        val run = detect(fixture)
        if (fixture.overlap) {
          "Balanced output=${run.notes}; excluded from pitch scoring; host processing us/hop ${distribution(run.processingUs)}"
        } else {
          scored.add(run)
          score(listOf(run))
        }
      }
    }
    check(scored.size == cases.count { !it.overlap } && scored.any { it.fixture.targets.isNotEmpty() }) {
      "Incomplete monophonic measurements: ${scored.size} WAVs"
    }
    score(scored)
  }
}
