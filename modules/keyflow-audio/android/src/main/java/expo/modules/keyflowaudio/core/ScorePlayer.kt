package expo.modules.keyflowaudio.core

import kotlin.math.ceil
import kotlin.math.roundToLong

// The JS bridge transfers the full bounded selection once, never on the render thread.
// [pitch, velocity, onset ms, sounding release ms, event at this release rank, key-up ms]
internal class ScorePlan(
  private val data: DoubleArray,
  val startMs: Double,
  val endMs: Double,
  val positionMs: Double,
  val loop: Boolean,
  val beats: DoubleArray = DoubleArray(0)
) {
  companion object {
    const val STRIDE = 6
    const val MAX_NOTES = 100_000
  }

  val size = data.size / STRIDE
  val countIn = beats.size >= 4 && beats[3] == -1.0
  val entryMs = if (countIn) beats[0] + beats[1] * beats[2] else positionMs
  fun pitch(i: Int) = data[STRIDE * i].toInt()
  fun velocity(i: Int) = data[STRIDE * i + 1].toInt()
  fun onset(i: Int) = data[STRIDE * i + 2]
  fun release(i: Int) = data[STRIDE * i + 3]
  fun keyUp(i: Int) = data[STRIDE * i + 5]
  fun instant(i: Int) = onset(i) == release(i)
  fun offIndex(rank: Int) = data[STRIDE * rank + 4].toInt()

  init {
    require(size in 1..MAX_NOTES && data.size == STRIDE * size)
    require(startMs >= 0 && startMs < endMs && endMs.isFinite() && positionMs.isFinite() && positionMs < endMs)
    require(beats.size % 4 == 0)
    for (i in beats.indices step 4) {
      require(beats[i].isFinite() && beats[i + 1].isFinite() && beats[i + 1] > 0)
      require(beats[i + 2] >= 1 && beats[i + 2].toInt().toDouble() == beats[i + 2])
      require(beats[i + 3] == 0.0 || beats[i + 3] == 1.0 || (i == 0 && countIn))
    }
    val seen = BooleanArray(size)
    val expiries = DoubleArray(size) { i ->
      if (instant(i)) Double.POSITIVE_INFINITY
      else minOf(release(i) + Synth.RELEASE_MS, keyUp(i) + Synth.RESONANCE_MS)
    }
    expiries.sort()
    var spent = 0
    var occupied = 0
    for (i in 0 until size) {
      require(pitch(i) in 0..127 && data[STRIDE * i] == pitch(i).toDouble())
      require(velocity(i) in 1..127 && data[STRIDE * i + 1] == velocity(i).toDouble())
      require(onset(i) >= (if (i > 0) onset(i - 1) else startMs) &&
        onset(i) <= keyUp(i) && keyUp(i) <= release(i) && release(i) <= endMs)
      val off = offIndex(i)
      require(off in 0 until size && data[STRIDE * i + 4] == off.toDouble() && !seen[off])
      seen[off] = true
      require(i == 0 || release(offIndex(i - 1)) <= release(off))
      while (spent < i && expiries[spent] <= onset(i)) {
        spent++
        occupied--
      }
      require(occupied < Synth.CAPACITY) { "Voice limit at score event $i." }
      if (!instant(i)) occupied++
    }
  }
}

internal enum class GateEdge { ATTACK, RESTORE, RELEASE }

internal fun interface ScoreObserver {
  fun edge(pass: Long, event: Int, frame: Long, edge: GateEdge)
}

// Sole owner of score gates. Off and on cursors refer to the same stable row IDs.
// No clocks, allocation, sorting, locks or bridge calls in render().
internal class ScorePlayer(
  private val plan: ScorePlan,
  private val rate: Int,
  private val synth: Synth,
  private val observer: ScoreObserver? = null
) {
  private val period = plan.endMs - plan.startMs
  private var origin = plan.startMs - plan.positionMs
  private var on = 0
  private var off = 0
  private var frame = 0L
  private var pass = 1L
  private var boundary = at(plan.endMs)
  private var run = 0
  private var beat = 0
  private var nextClick = Long.MAX_VALUE
  // A seek may cross thousands of logical CC64 gates, even with few vibrating strings.
  private val restores = IntArray(plan.size)
  private var pending = 0
  private var restoreAt = Long.MAX_VALUE
  // +pass = triggered or restored; -pass = released. No O(song) reset on a loop.
  private val gates = LongArray(plan.size)
  var finished = false
    private set
  var scheduled = plan.size.toLong()
    private set
  var triggered = 0L
    private set
  var restored = 0L
    private set
  var silentRestores = 0L
    private set
  val retiredResonances get() = synth.retiredResonances
  var released = 0L
    private set
  var peakVoices = 0
    private set
  var maxLateFrames = 0L
    private set

  // The last release and the next pass's first attack must use the same
  // arithmetic, even if the boundary is exactly halfway between samples.
  private fun passEnd() = plan.startMs - plan.positionMs + pass * period
  private fun at(ms: Double): Long {
    val elapsed = if (ms == plan.endMs) passEnd() else origin + (ms - plan.startMs)
    return (elapsed * rate / 1000).roundToLong()
  }

  init {
    for (i in 0 until plan.size) {
      require(plan.instant(i) || (plan.release(i) - plan.onset(i)) * rate >= 1000 - 1e-6) {
        "Score event $i is shorter than one audio frame."
      }
    }
    require(!plan.loop || period * rate >= 1000 - 1e-6) { "Score loop is shorter than one audio frame." }
    // Resolve seek state before writing any audio. An optional count-in must
    // not sound the bars that precede the entry or repeat on later passes.
    while (off < plan.size && plan.release(plan.offIndex(off)) <= plan.entryMs) {
      val i = plan.offIndex(off++)
      if (!plan.instant(i) || beforeEntry(i)) scheduled--
    }
    while (on < plan.size && beforeEntry(on)) {
      if (plan.release(on) > plan.entryMs) restores[pending++] = on
      on++
    }
    if (pending > 0) restoreAt = at(plan.entryMs)
    advanceClick()
  }

  private fun beforeEntry(i: Int) = plan.onset(i) < plan.entryMs - 1e-6

  private fun advanceClick() {
    val grid = plan.beats
    while (run < grid.size) {
      val from = if (pass != 1L) plan.startMs else if (run == 0 && plan.countIn) plan.positionMs else plan.entryMs
      if (beat == 0 && grid[run] < from) {
        beat = ceil((from - grid[run] - 1e-6) / grid[run + 1]).toInt().coerceAtLeast(0)
      }
      if (beat < grid[run + 2]) {
        nextClick = at(grid[run] + beat * grid[run + 1])
        return
      }
      run += 4
      beat = 0
    }
    nextClick = Long.MAX_VALUE
  }

  private fun strike(i: Int, resume: Boolean) {
    val whenDue = at(plan.onset(i))
    val keyUp = at(plan.keyUp(i))
    check(gates[i] != pass && gates[i] != -pass)
    if (resume && frame - keyUp >= synth.resonanceFrames) silentRestores++
    else synth.attack(i, plan.pitch(i), plan.velocity(i), if (resume) frame - whenDue else 0,
      if (plan.keyUp(i) < plan.release(i)) keyUp - whenDue else Long.MAX_VALUE)
    gates[i] = pass
    if (resume) restored++ else {
      triggered++
      maxLateFrames = maxOf(maxLateFrames, frame - whenDue)
    }
    peakVoices = maxOf(peakVoices, synth.size)
    observer?.edge(pass, i, frame, if (resume) GateEdge.RESTORE else GateEdge.ATTACK)
  }

  private fun release(i: Int, due: Long) {
    check(gates[i] == pass)
    // An expired string has returned its slot, not its event identity.
    if (frame - at(plan.keyUp(i)) < synth.resonanceFrames) synth.release(i)
    gates[i] = -pass
    released++
    maxLateFrames = maxOf(maxLateFrames, frame - due)
    observer?.edge(pass, i, frame, GateEdge.RELEASE)
  }

  private fun releaseDue() {
    while (off < plan.size) {
      val i = plan.offIndex(off)
      val due = at(plan.release(i))
      if (due > frame) break
      if (!plan.instant(i)) release(i, due)
      off++
    }
  }

  private fun strikeDue() {
    while (on < plan.size && at(plan.onset(on)) <= frame) {
      val i = on++
      strike(i, false)
      // Only an unpedalled same-tick pair closes before the first mixed sample.
      if (plan.instant(i)) release(i, frame)
    }
  }

  private fun finishPass() {
    strikeDue() // A same-tick pair can be the final event at EOT.
    check(on == plan.size && off == plan.size)
    if (!plan.loop) {
      synth.releaseSustain()
      finished = true
      return
    }
    synth.endPass()
    // Round absolute endpoints, never a repeatedly accumulated integer period.
    origin = passEnd()
    pass++
    boundary = at(plan.endMs)
    on = 0
    off = 0
    scheduled += plan.size
    run = if (plan.countIn) 4 else 0
    beat = 0
    advanceClick()
  }

  private fun restoreDue() {
    if (restoreAt > frame) return
    for (i in 0 until pending) strike(restores[i], true)
    restoreAt = Long.MAX_VALUE
  }

  fun render(block: ShortArray, metronome: Boolean = false) {
    var offset = 0
    while (offset < block.size && !finished) {
      restoreDue()
      releaseDue()
      if (frame == boundary) {
        finishPass()
        continue
      }
      while (nextClick <= frame) {
        if (metronome) synth.click(beat == 0 && plan.beats[run + 3] == 1.0)
        beat++
        advanceClick()
      }
      strikeDue()
      var next = minOf(boundary, frame + block.size - offset, minOf(restoreAt, nextClick))
      if (on < plan.size) next = minOf(next, at(plan.onset(on)))
      if (off < plan.size) next = minOf(next, at(plan.release(plan.offIndex(off))))
      check(next > frame)
      val end = offset + (next - frame).toInt()
      synth.render(block, offset, end)
      frame = next
      offset = end
    }
    if (offset < block.size) synth.render(block, offset)
    if (!finished) {
      restoreDue()
      releaseDue()
      if (frame == boundary) finishPass()
    }
  }
}
