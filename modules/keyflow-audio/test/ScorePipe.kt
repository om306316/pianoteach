package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.GateEdge
import expo.modules.keyflowaudio.core.PianoCommands
import expo.modules.keyflowaudio.core.ScorePlan
import expo.modules.keyflowaudio.core.ScorePlayer
import expo.modules.keyflowaudio.core.Synth
import java.io.File
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Base64
import java.util.BitSet
import javax.sound.midi.MetaMessage
import javax.sound.midi.MidiSystem
import javax.sound.midi.Sequence
import javax.sound.midi.ShortMessage
import kotlin.math.ceil

private class SourceNote(val id: Int, val track: Int, val key: ShortMessage, val tick: Long) {
  var endTick = -1L
  var start = 0.0
  var end = 0.0
  var release = 0.0
}

// File reader only. The JDK, not the app's parser, supplies absolute ticks.
// Accumulate integer microseconds * PPQ, rounding neither notes nor segments.
private class Reference {
  val notes = mutableListOf<SourceNote>()
  val unmatched = mutableListOf<String>()
  val unclosed = mutableListOf<Int>()
  val zeroLength = mutableListOf<Int>()
  var rawPresses = 0
  var controllers64 = 0
  var durationMs = 0.0
}

private fun reference(sequence: Sequence): Reference {
  require(sequence.divisionType == Sequence.PPQ)
  data class Edge(val tick: Long, val track: Int, val message: ShortMessage? = null,
                  val note: SourceNote? = null, val tempo: Int? = null, val index: Int = 0)
  val edges = mutableListOf<Edge>()
  val result = Reference()
  sequence.tracks.forEachIndexed { trackId, track ->
    for (i in 0 until track.size()) {
      val event = track[i]
      when (val m = event.message) {
        is MetaMessage -> if (m.type == 0x51) {
          val tempo = m.data.fold(0) { value, byte -> 256 * value + (byte.toInt() and 255) }
          edges.add(Edge(event.tick, trackId, tempo = tempo))
        }
        is ShortMessage -> {
          val note = if (m.command == ShortMessage.NOTE_ON && m.data2 != 0)
            SourceNote(++result.rawPresses, trackId + 1, m, event.tick) else null
          edges.add(Edge(event.tick, trackId, m, note, index = i + 1))
        }
      }
    }
  }
  var tick = 0L
  var micros = 500000
  var numerator = 0L
  fun time(next: Long): Double {
    numerator += (next - tick) * micros
    tick = next
    return numerator / (sequence.resolution * 1000.0)
  }
  val held = mutableMapOf<Triple<Int, Int, Int>, ArrayDeque<SourceNote>>()
  val pedal = BooleanArray(16)
  val sustained = Array(16) { mutableListOf<SourceNote>() }
  for (edge in edges.sortedBy { it.tick }) {
    val ms = time(edge.tick)
    edge.tempo?.let { micros = it }
    val m = edge.message ?: continue
    val ch = m.channel
    val key = Triple(edge.track, ch, m.data1)
    when {
      edge.note != null -> {
        edge.note.start = ms
        held.getOrPut(key) { ArrayDeque() }.add(edge.note)
      }
      m.command == ShortMessage.NOTE_OFF || m.command == ShortMessage.NOTE_ON -> {
        val note = held[key]?.removeFirstOrNull()
        if (note == null) {
          result.unmatched.add("t${edge.track + 1}:e${edge.index}")
          continue
        }
        if (tick == note.tick) result.zeroLength.add(note.id)
        note.endTick = tick
        note.end = ms
        note.release = ms
        if (pedal[ch]) sustained[ch].add(note)
        result.notes.add(note)
      }
      m.command == ShortMessage.CONTROL_CHANGE && m.data1 == 64 -> {
        result.controllers64++
        pedal[ch] = m.data2 >= 64
        if (!pedal[ch]) {
          for (note in sustained[ch]) note.release = ms
          sustained[ch].clear()
        }
      }
    }
  }
  for (remaining in held.values) for (note in remaining) result.unclosed.add(note.id)
  result.durationMs = time(sequence.tickLength)
  for (voices in sustained) for (note in voices) note.release = result.durationMs
  return result
}

// One complete production bridge payload. Neither JS pulses nor display
// callbacks enter the block writer. Output is signed 16-bit mono, never a port.
fun main() {
  val name = readln()
  require(name.matches(Regex("[a-z0-9-]+")))
  val base = File("test-results/midi-playback", name)
  val privateInput = name == "-"
  val source = reference(if (privateInput) {
    MidiSystem.getSequence(Base64.getDecoder().decode(readln()).inputStream())
  } else MidiSystem.getSequence(File("$base.mid")))
  val (start, end, position) = readln().split(' ').map { it.toDouble() }
  fun doubles() = readln().split(' ').map { it.toDouble() }.toDoubleArray()
  val plan = ScorePlan(doubles(), start, end, position, false, doubles())
  val touches = readlnOrNull()?.takeIf { it.isNotBlank() }?.split(';')?.map { it.split(' ') } ?: emptyList()
  val queue = PianoCommands()
  var finger = 0
  val rate = 48000
  val block = ShortArray(192)
  val frames = LongArray(2 * plan.size) { -1 }
  val counts = IntArray(frames.size)
  val synth = Synth(rate)
  val player = ScorePlayer(plan, rate, synth) { pass, event, frame, kind ->
    check(pass == 1L && kind != GateEdge.RESTORE)
    val i = 2 * event + if (kind == GateEdge.ATTACK) 0 else 1
    frames[i] = frame
    counts[i]++
  }
  val samples = ByteBuffer.allocate(2 * block.size).order(ByteOrder.LITTLE_ENDIAN)
  val length = ceil((end - position + Synth.RELEASE_MS) * rate / (1000 * block.size)).toInt()
  val costs = LongArray(length)
  // For opt-in private input, send only a nonzero-sample mask to the gap
  // checker in memory. Neither the MIDI nor its performance lands on disk.
  val activity = if (privateInput) BitSet() else null
  val sink = if (privateInput) OutputStream.nullOutputStream() else File("$base.pcm").outputStream().buffered()
  sink.use { out ->
    repeat(length) { index ->
      while (finger < touches.size && touches[finger][0].toDouble() * rate / 1000 <= index * block.size) {
        val edge = touches[finger++]
        when (edge[1]) {
          "key" -> queue.play(edge[2].toInt(), edge[3].toInt(), 0.0)
          "hold" -> queue.sustain(edge[2].toInt())
          "lift" -> queue.sustain(null)
          else -> error("Unknown live edge")
        }
      }
      val began = System.nanoTime()
      queue.drain(synth, playAlong = true)
      player.render(block)
      costs[index] = System.nanoTime() - began
      if (activity == null) {
        samples.asShortBuffer().put(block)
        out.write(samples.array())
      } else {
        for (i in block.indices) if (block[i] != 0.toShort()) activity.set(index * block.size + i)
      }
    }
    check(finger == touches.size)
  }
  costs.sort()
  println(listOf(rate, block.size, player.scheduled, player.triggered, player.released, player.peakVoices,
    player.maxLateFrames, costs[(length * 0.95).toInt()] / 1e6, costs.last() / 1e6,
    if (player.finished && !synth.active) 1 else 0, source.durationMs, source.rawPresses,
    player.retiredResonances, source.controllers64).joinToString(" "))
  if (activity != null) println("mask ${length * block.size} ${Base64.getEncoder().encodeToString(activity.toByteArray())}")
  for (id in source.unmatched) println("orphan $id")
  for (id in source.unclosed) println("unclosed n$id")
  for (id in source.zeroLength) println("zero n$id")
  for (n in source.notes) {
    println("n${n.id} t${n.track} ${n.key.channel} ${n.key.data1} ${n.key.data2} ${n.tick} ${n.endTick} ${n.start} ${n.end} ${n.release}")
  }
  for (i in 0 until plan.size) {
    val j = 2 * i
    println("$i ${plan.pitch(i)} ${plan.velocity(i)} ${frames[j]} ${frames[j + 1]} ${counts[j]} ${counts[j + 1]}")
  }
}
