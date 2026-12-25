package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.FakeMidiTransport
import expo.modules.keyflowaudio.core.Input
import expo.modules.keyflowaudio.core.InputBuffer
import expo.modules.keyflowaudio.core.MAX_PACKET_BYTES
import expo.modules.keyflowaudio.core.midiPacket
import java.util.StringTokenizer

private fun sendLine(line: String, midi: FakeMidiTransport) {
  val fields = StringTokenizer(line)
  if (!fields.hasMoreTokens()) return
  val ms = fields.nextToken().toLongOrNull() ?: return
  val count = fields.countTokens()
  if (ms !in 0..Long.MAX_VALUE / 1_000_000 || count !in 1..MAX_PACKET_BYTES) return
  val values = List(count) { fields.nextToken().toIntOrNull() ?: return }
  val packet = midiPacket(values) ?: return
  midi.send(packet, ms * 1_000_000)
}

// Input.payload() only contains constant string tags, booleans and numbers.
private fun json(event: Input) = event.payload().entries.joinToString(",", "{", "}") { (key, value) ->
  val encoded = when (value) {
    is String -> "\"$value\""
    is Number, is Boolean -> value.toString()
    else -> error("Unsupported input payload field: $key")
  }
  "\"$key\":$encoded"
}

internal fun InputBuffer.drainJson() = drain().joinToString(",", "[", "]", transform = ::json)

fun main() {
  lateinit var midi: FakeMidiTransport
  val input = InputBuffer({}, { midi.disconnect() })
  input.observe(true)
  midi = FakeMidiTransport(input)
  midi.connect()
  System.`in`.bufferedReader().forEachLine { line ->
    when (val command = line.trim()) {
      "disconnect" -> midi.disconnect()
      "connect" -> midi.connect()
      else -> sendLine(command, midi)
    }
    println(input.drainJson())
  }
}
