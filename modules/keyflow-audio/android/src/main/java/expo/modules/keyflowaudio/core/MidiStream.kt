package expo.modules.keyflowaudio.core

internal class MidiStream(
  private val repairedTimestamp: () -> Unit = {},
  private val emit: (Input) -> Unit
) {
  private var status = 0
  private var firstData = -1
  private var messageTime = -1L
  private var lastTime = 0L
  private val starts = LongArray(16 * 128) { -1L }
  private val pedals = BooleanArray(16)

  @Synchronized fun reset() {
    status = 0
    firstData = -1
    messageTime = -1
    starts.fill(-1)
    pedals.fill(false)
  }

  @Synchronized fun feed(bytes: ByteArray, offset: Int, count: Int, timestampNs: Long, receivedNs: Long) {
    require(offset >= 0 && count >= 0 && offset <= bytes.size - count)
    val stamp = if (timestampNs in 1..receivedNs) timestampNs else receivedNs
    lastTime = maxOf(stamp, lastTime)
    if (timestampNs != lastTime) repairedTimestamp()

    for (i in offset until offset + count) {
      val byte = bytes[i].toInt() and 0xff
      when {
        byte >= 0xf8 -> continue // Real-time messages can interrupt even a two-byte payload.
        byte >= 0x80 -> {
          // System common and SysEx cancel running status; ignore their data until a new status.
          status = if (byte < 0xf0) byte else 0
          firstData = -1
          messageTime = lastTime
        }
        status == 0 -> continue
        status in 0xc0..0xdf -> messageTime = -1 // Program change and channel pressure.
        firstData < 0 -> {
          if (messageTime < 0) messageTime = lastTime
          firstData = byte
        }
        else -> {
          decode(byte)
          firstData = -1
          messageTime = -1
        }
      }
    }
  }

  private fun decode(value: Int) {
    val channel = status and 15
    when (status and 0xf0) {
      0x80 -> release(channel, firstData, value)
      0x90 -> if (value == 0) {
        release(channel, firstData, 0)
      } else {
        starts[channel * 128 + firstData] = messageTime
        emit(Input.Note(messageTime, true, firstData, value, channel))
      }
      0xb0 -> when (firstData) {
        64 -> pedal(channel, value >= 64)
        121 -> pedal(channel, false)
        120, 123 -> for (note in 0..127) {
          if (starts[channel * 128 + note] >= 0) release(channel, note, 0)
        }
      }
    }
  }

  private fun release(channel: Int, note: Int, velocity: Int) {
    val key = channel * 128 + note
    val start = starts[key]
    starts[key] = -1
    emit(Input.Note(messageTime, false, note, velocity, channel,
      durationNs = if (start >= 0) messageTime - start else null))
  }

  private fun pedal(channel: Int, down: Boolean) {
    if (pedals[channel] == down) return
    pedals[channel] = down
    emit(Input.Pedal(messageTime, channel, down))
  }
}
