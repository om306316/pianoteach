package expo.modules.keyflowaudio.core

internal sealed class Input(val timeNs: Long) {
  class Note(
    timeNs: Long,
    val on: Boolean,
    val note: Int,
    val velocity: Int,
    val channel: Int? = null,
    val confidence: Double = 1.0,
    val durationNs: Long? = null
  ) : Input(timeNs)

  class Pedal(timeNs: Long, val channel: Int, val down: Boolean) : Input(timeNs)

  fun payload(): Map<String, Any> = buildMap {
    put("timestampMs", timeNs / 1_000_000.0)
    when (this@Input) {
      is Note -> {
        put("eventType", if (on) "note_on" else "note_off")
        put("source", if (channel == null) "microphone" else "midi")
        put("midiNote", note)
        put("velocity", velocity)
        put("confidence", confidence)
        channel?.let { put("channel", it) }
        durationNs?.let { put("durationMs", it / 1_000_000.0) }
      }
      is Pedal -> {
        put("eventType", "pedal")
        put("source", "midi")
        put("channel", channel)
        put("down", down)
      }
    }
  }
}

// Only the empty-to-nonempty transition wakes JS. A single slow consumer cannot
// enqueue one bridge task per note or retain the previous device's events.
internal class InputBuffer(
  private val ready: () -> Unit,
  private val overflow: (Long) -> Unit
) {
  private val pending = ArrayList<Input>(128)
  private var generation = 0L
  private var listening = false
  private var failed = false

  @Synchronized fun observe(enabled: Boolean) {
    listening = enabled
    if (!enabled) pending.clear()
  }

  @Synchronized fun clear() {
    generation++
    pending.clear()
    failed = false
  }

  @Synchronized fun attach(): (Input) -> Unit {
    clear()
    val token = generation
    return { push(token, it) }
  }

  @Synchronized fun hasFailed(token: Long) = generation == token && failed

  @Synchronized fun drain(): List<Input> = pending.toList().also { pending.clear() }

  private fun push(token: Long, input: Input) {
    val full = synchronized(this) {
      if (token != generation || failed || !listening) return
      if (pending.size == 128) {
        pending.clear()
        failed = true
      } else {
        pending.add(input)
        if (pending.size != 1) return
      }
      failed
    }
    if (full) overflow(token) else ready()
  }
}
