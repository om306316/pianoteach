package expo.modules.keyflowaudio.core

internal const val MAX_PACKET_BYTES = 4096

internal fun midiPacket(values: List<Int>): ByteArray? {
  if (values.size !in 1..MAX_PACKET_BYTES || values.any { it !in 0..255 }) return null
  return ByteArray(values.size) { values[it].toByte() }
}

internal class FakeMidiTransport(
  input: InputBuffer,
  repairedTimestamp: () -> Unit = {}
) : MidiTransport(input, repairedTimestamp) {
  private var stream: MidiStream? = null

  override fun subscribe(stream: MidiStream) {
    this.stream = stream
  }

  fun send(bytes: ByteArray, timestampNs: Long) {
    stream?.feed(bytes, 0, bytes.size, timestampNs, timestampNs)
  }

  override fun unsubscribe() {
    stream = null
  }
}
