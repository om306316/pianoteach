package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.GateEdge
import expo.modules.keyflowaudio.core.PianoCommands
import expo.modules.keyflowaudio.core.ScoreObserver
import expo.modules.keyflowaudio.core.ScorePlan
import expo.modules.keyflowaudio.core.ScorePlayer
import expo.modules.keyflowaudio.core.Synth
import kotlin.math.abs

internal fun liveSustain(): String {
  val rate = 48000
  val queue = PianoCommands()
  val block = ShortArray(480)
  for (concert in listOf(false, true)) {
    val synth = Synth(rate)
    val reference = Synth(rate)
    val expected = ShortArray(block.size)
    fun mix(times: Int) {
      queue.drain(synth, playAlong = concert)
      repeat(times) {
        synth.render(block)
        reference.render(expected)
      }
    }
    if (concert) {
      synth.attack(0, 60, 66)
      reference.attack(0, 60, 66)
    } else {
      queue.play(60, 66, 1000.0, backing = true)
      reference.play(60, 66, 1000.0, backing = true)
    }
    // Two taps can arrive before one block. Their releases must not eat
    // the concurrent backing/score unison or the next down finger.
    for (velocity in listOf(72, 88)) {
      queue.play(60, velocity, 0.0)
      queue.sustain(60)
    }
    mix(15)
    check(synth.size == 3 && !block.contentEquals(expected))
    queue.play(60, 94, 0.0)
    reference.play(60, 94, 0.0)
    mix(1)
    check(synth.size == 4 && !block.contentEquals(expected))
    queue.sustain(null)
    mix(9)
    check(synth.size == 2 && block.contentEquals(expected))
    queue.play(60, 0, 0.0)
    reference.stop(60)
    mix(9)
    check(synth.size == 1 && block.contentEquals(expected))
    if (concert) synth.release(0)
    mix(80)
    check(!synth.active)
  }

  val synth = Synth(rate)
  val dense = DoubleArray(256 * ScorePlan.STRIDE)
  for (i in 0 until 256) doubleArrayOf(60.0, 75.0, 0.0, 100.0, i.toDouble(), 100.0).copyInto(dense, i * ScorePlan.STRIDE)
  val loop = ScorePlayer(ScorePlan(dense, 0.0, 100.0, 0.0, true), rate, synth)
  repeat(129) {
    queue.play(60, 90, 0.0)
    queue.sustain(60)
  }
  queue.drain(synth, playAlong = true)
  loop.render(block)
  check(synth.size == 256 + 128 + 1)
  repeat(7) { loop.render(block) }
  check(synth.size == 256 + 128)
  repeat(2) { loop.render(block) }
  check(loop.triggered == 256L && loop.released == 256L && !synth.active)
  loop.render(block)
  check(loop.triggered == 512L && synth.size == 256)

  synth.silence()
  queue.play(64, 100, 0.0)
  queue.sustain(64)
  queue.drain(synth)
  repeat(100) { synth.render(block) }
  check(synth.active && block.any { it != 0.toShort() })
  repeat(500) { synth.render(block) }
  check(!synth.active && block.all { it == 0.toShort() })
  return "Separate re-strikes and held keys; pedal-up recovered solo PCM, 128 resonances plus 256 intact score gates, clean loop and decay"
}

internal fun scoreSustain(): String {
  val rate = 44100
  val rows = DoubleArray(301 * ScorePlan.STRIDE)
  // One key stays down throughout the 300 unison re-strikes and their common pedal-up.
  doubleArrayOf(60.0, 100.0, 0.0, 12000.0, 0.0, 12000.0).copyInto(rows)
  for (i in 1..300) {
    val start = (i - 1) * 40.0
    doubleArrayOf(60.0, 85.0, start, 12000.0, i.toDouble(), start + 10).copyInto(rows, i * ScorePlan.STRIDE)
  }
  val synth = Synth(rate)
  val ends = IntArray(301)
  val player = ScorePlayer(ScorePlan(rows, 0.0, 12000.0, 0.0, false), rate, synth) { _, id, frame, edge ->
    if (edge == GateEdge.RELEASE) {
      check(frame == 12L * rate)
      ends[id]++
    }
  }
  val block = ShortArray(441)
  repeat(1198) { player.render(block) }
  check(player.released == 0L && player.triggered == 301L && player.retiredResonances == 100L)
  check(synth.size == 201 && player.peakVoices == 202 && block.any { it != 0.toShort() })
  repeat(2) { player.render(block) }
  check(player.finished && ends.all { it == 1 } && player.maxLateFrames == 0L)
  repeat(7) { player.render(block) }
  check(!synth.active)

  val loop = ScorePlayer(ScorePlan(rows, 0.0, 12000.0, 11980.0, true), rate, synth)
  loop.render(block)
  check(loop.restored == 301L && loop.silentRestores == 100L && loop.triggered == 0L && synth.size == 201)
  loop.render(block)
  check(loop.released == 301L && !synth.active)
  loop.render(block)
  check(loop.triggered == 2L && synth.size == 2)

  val tail = Synth(rate)
  tail.attack(0, 60, 127, age = tail.resonanceFrames - block.size, pedalAt = 0L)
  tail.render(block)
  check(!tail.active && block.all { it == 0.toShort() } && tail.retiredResonances == 1L)
  tail.attack(1, 60, 127, age = 12L * rate)
  tail.render(block)
  check(tail.active && block.any { it != 0.toShort() })
  return "301 gates closed once at pedal-up; 100 strings faded below PCM, 201 restored voices, clean loop"
}

internal fun scorePlayback(): String {
  val rate = 48000
  // The shorter unison ends before the first voice. A third attack on its
  // release sample must not cancel either the long hold or the release tail.
  val rows = doubleArrayOf(
    60.0, 44.0, 0.0, 200.0, 1.0, 200.0,
    60.0, 80.0, 0.0, 21.0, 2.0, 21.0,
    60.0, 89.0, 21.0, 23.0, 0.0, 23.0,
    64.0, 101.0, 22.0, 200.0, 3.0, 200.0
  )
  val plan = ScorePlan(rows, 0.0, 200.0, 0.0, false)
  val synth = Synth(rate)
  val player = ScorePlayer(plan, rate, synth)
  val block = ShortArray(191)
  val actual = ShortArray(block.size * 70)
  for (i in actual.indices step block.size) {
    player.render(block)
    block.copyInto(actual, i)
  }
  val expected = ShortArray(actual.size)
  val reference = Synth(rate)
  reference.attack(0, 60, 44)
  reference.attack(1, 60, 80)
  reference.render(expected, 0, 1008)
  reference.release(1)
  reference.attack(2, 60, 89)
  reference.render(expected, 1008, 1056)
  reference.attack(3, 64, 101)
  reference.render(expected, 1056, 1104)
  reference.release(2)
  reference.render(expected, 1104, 9600)
  reference.release(0)
  reference.release(3)
  reference.render(expected, 9600)
  check(actual.contentEquals(expected) && actual.any { it != 0.toShort() })
  check(player.finished && !synth.active && player.triggered == 4L && player.released == 4L)
  check(player.peakVoices == 4 && player.maxLateFrames == 0L)

  // Legal MIDI timing is not necessarily playable at a given sample rate.
  val short = ScorePlan(doubleArrayOf(60.0, 90.0, 0.0, 0.021, 0.0, 0.021), 0.0, 1.0, 0.0, false)
  val failure = runCatching { ScorePlayer(short, 44100, Synth(44100)) }.exceptionOrNull()
  check(failure is IllegalArgumentException && failure.message == "Score event 0 is shorter than one audio frame.")
  val oneFrame = ScorePlayer(short, rate, Synth(rate))
  oneFrame.render(block)
  check(oneFrame.triggered == 1L && oneFrame.released == 1L && oneFrame.finished)

  // A new generation at 50 ms restores only the two open gates, not
  // the ornament or the old piano's release tails.
  val events = mutableListOf<Triple<Int, Long, GateEdge>>()
  val observer = ScoreObserver { _, event, frame, kind -> events.add(Triple(event, frame, kind)) }
  val points = doubleArrayOf(
    60.0, 70.0, 0.0, 0.0, 0.0, 0.0,
    60.0, 77.0, 0.0, 40.0, 2.0, 0.0,
    60.0, 90.0, 20.0, 20.0, 1.0, 20.0,
    60.0, 92.0, 40.0, 40.0, 3.0, 40.0
  )
  val cut = ScorePlayer(ScorePlan(points, 0.0, 40.0, 20.0, false), rate, Synth(rate), observer)
  val tail = ShortArray(960)
  cut.render(tail)
  check(cut.finished && cut.scheduled == 3L && cut.triggered == 2L && cut.restored == 1L && cut.released == 3L)
  check(events == listOf(
    Triple(1, 0L, GateEdge.RESTORE), Triple(2, 0L, GateEdge.ATTACK), Triple(2, 0L, GateEdge.RELEASE),
    Triple(1, 960L, GateEdge.RELEASE), Triple(3, 960L, GateEdge.ATTACK), Triple(3, 960L, GateEdge.RELEASE)
  ))
  val sustained = ShortArray(tail.size)
  Synth(rate).apply { attack(1, 60, 77, 960, pedalAt = 0L); render(sustained) }
  check(tail.contentEquals(sustained) && tail.any { it != 0.toShort() })
  val taps = DoubleArray(512 * ScorePlan.STRIDE)
  for (i in 0 until 512) doubleArrayOf(60.0, 90.0, 0.0, 0.0, i.toDouble(), 0.0).copyInto(taps, ScorePlan.STRIDE * i)
  val tapped = ScorePlayer(ScorePlan(taps, 0.0, 10.0, 0.0, true), rate, synth)
  tapped.render(tail)
  check(tapped.triggered == 1024L && tapped.released == 1024L && !synth.active && tail.all { it == 0.toShort() })

  events.clear()
  val resumed = ScorePlayer(ScorePlan(rows, 0.0, 200.0, 50.0, false), rate, Synth(rate), observer)
  resumed.render(ShortArray(7200))
  check(events == listOf(
    Triple(0, 0L, GateEdge.RESTORE), Triple(3, 0L, GateEdge.RESTORE),
    Triple(0, 7200L, GateEdge.RELEASE), Triple(3, 7200L, GateEdge.RELEASE)
  ))
  check(resumed.finished && resumed.scheduled == 2L && resumed.triggered == 0L && resumed.restored == 2L)

  // A pause inside the count-in must not repeat the first click, sound
  // the preceding music, or move the restored notes ahead of entry.
  events.clear()
  val counted = ScorePlayer(ScorePlan(rows, 0.0, 200.0, -75.0, false,
    doubleArrayOf(-150.0, 100.0, 2.0, -1.0, 0.0, 50.0, 4.0, 1.0)), rate, Synth(rate), observer)
  val lead = ShortArray(6000)
  counted.render(lead, metronome = true)
  check(lead.take(1200).all { it == 0.toShort() } && lead.drop(1200).any { it != 0.toShort() })
  check(events.map { it.second } == listOf(6000L, 6000L))
  check(events.all { it.third == GateEdge.RESTORE })
  counted.render(ShortArray(7200), metronome = false)
  check(counted.finished && counted.released == 2L)

  // A nonzero section start and fractional-sample loop period must not
  // accumulate even a single rounded sample per pass.
  val period = 17.035
  val loop = ScorePlan(doubleArrayOf(64.0, 110.0, 100.0, 100.0 + period, 0.0, 100.0 + period),
    100.0, 100.0 + period, 80.0, true,
    doubleArrayOf(80.0, 20.0, 1.0, -1.0, 100.0, 20.0, 1.0, 1.0))
  val repeating = ScorePlayer(loop, 44100, Synth(44100)) { pass, id, frame, edge ->
    val index = if (edge == GateEdge.ATTACK) pass - 1 else pass
    val ideal = (20 + index * period) * 44.1
    check(edge != GateEdge.RESTORE && id == 0 && abs(frame - ideal) <= 0.500001) {
      "Pass $pass $edge expected $ideal frames, got $frame"
    }
  }
  repeat(5000) { repeating.render(block, metronome = true) }
  check(repeating.released >= 1200 && repeating.maxLateFrames == 0L)

  // Stop between callbacks in eight overlapping 64-key chords. A resume
  // crosses a release exactly; a seek also lands on a fresh 64-key attack.
  val chords = DoubleArray(8 * 64 * ScorePlan.STRIDE)
  for (i in 0 until 8 * 64) {
    val start = (i / 64) * 100.0
    doubleArrayOf(32.0 + i % 64, 90.0, start, start + 125.0, i.toDouble(), start + 125.0).copyInto(chords, i * ScorePlan.STRIDE)
  }
  fun passage(at: Double): ScorePlayer {
    events.clear()
    return ScorePlayer(ScorePlan(chords, 0.0, 825.0, at, false), rate, Synth(rate), observer)
  }
  val original = passage(0.0)
  original.render(ShortArray(325 * 48))
  check(original.triggered == 256L && original.released == 192L && !original.finished)
  for (cut in listOf(325, 300)) {
    val next = passage(cut.toDouble())
    while (!next.finished) next.render(block)
    val byId = events.groupBy { it.first }
    for (id in 0 until 512) {
      val onset = (id / 64) * 100
      val until = onset + 125
      val edges = byId[id]
      if (until <= cut) check(edges == null)
      else check(edges == listOf(
        Triple(id, maxOf(0, onset - cut) * 48L, if (onset < cut) GateEdge.RESTORE else GateEdge.ATTACK),
        Triple(id, (until - cut) * 48L, GateEdge.RELEASE)
      )) { "Bad gate for event $id after cut at $cut: $edges" }
    }
    check(next.restored == 64L && next.scheduled == next.triggered + next.restored)
    check(next.released == next.scheduled && next.maxLateFrames == 0L)
  }

  val queue = PianoCommands()
  queue.play(60, 100, 0.0)
  queue.play(60, 0, 0.0)
  queue.play(60, 72, 0.0)
  queue.drain(synth)
  check(synth.size == 2)
  val crowded = DoubleArray(257 * ScorePlan.STRIDE)
  for (i in 0..256) doubleArrayOf(60.0, 80.0, 0.0, 25.0, i.toDouble(), 25.0).copyInto(crowded, i * ScorePlan.STRIDE)
  check(runCatching { ScorePlan(crowded, 0.0, 25.0, 0.0, false) }.exceptionOrNull() is IllegalArgumentException)
  val dense = ScorePlayer(ScorePlan(crowded.copyOf(256 * ScorePlan.STRIDE), 0.0, 25.0, 0.0, false), rate, Synth(rate))
  dense.render(ShortArray(1200))
  check(dense.finished && dense.peakVoices == 256 && dense.triggered == 256L && dense.released == 256L)
  val concurrent = Synth(rate)
  val full = ScorePlayer(ScorePlan(crowded.copyOf(256 * ScorePlan.STRIDE), 0.0, 25.0, 0.0, true), rate, concurrent)
  for (pitch in 0..127) queue.play(pitch, 90, 0.0)
  queue.drain(concurrent, playAlong = true)
  full.render(ShortArray(480))
  check(concurrent.size == 384)
  repeat(100) {
    queue.play(60, 0, 0.0)
    queue.play(60, 90, 0.0)
  }
  queue.drain(concurrent, playAlong = true)
  full.render(ShortArray(720))
  check(full.triggered == 256L && full.released == 256L && concurrent.size == 128)
  for (pitch in 0..127) queue.play(pitch, 0, 0.0)
  queue.drain(concurrent, playAlong = true)
  full.render(ShortArray(4800))
  check(full.triggered == 1280L && full.released == 1280L && concurrent.size == 0)
  return "Sample-exact overlapping PCM, gated seek and count-in, ${repeating.released} loops, 256 score voices plus 128 touch keys; 257 score voices rejected"
}
