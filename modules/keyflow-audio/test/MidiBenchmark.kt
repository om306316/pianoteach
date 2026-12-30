package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.FakeMidiTransport
import expo.modules.keyflowaudio.core.Input
import expo.modules.keyflowaudio.core.InputBuffer

fun main() {
  val buffer = InputBuffer({}, { error("Unexpected MIDI overflow") })
  buffer.observe(true)
  val midi = FakeMidiTransport(buffer)
  midi.connect()
  val press = byteArrayOf(0x90.toByte(), 60, 100)
  val lift = byteArrayOf(0x80.toByte(), 60, 0)
  val times = LongArray(1000)
  repeat(times.size * 2) { i ->
    val down = i % 2 == 0
    val packet = if (down) press else lift
    val time = (i + 1) * 1_000_000L
    val start = System.nanoTime()
    midi.send(packet, time)
    val event = buffer.drain().single()
    val elapsed = System.nanoTime() - start
    check(event is Input.Note && event.timeNs == time && event.note == 60 && event.on == down)
    if (i >= times.size) times[i - times.size] = elapsed
  }
  midi.disconnect()
  println(times.joinToString(",", "[", "]"))
}
