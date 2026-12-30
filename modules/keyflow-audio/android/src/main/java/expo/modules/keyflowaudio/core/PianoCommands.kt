package expo.modules.keyflowaudio.core

// One pending command per pitch and owner, drained under the output lock between blocks.
internal class PianoCommands {
  private val velocity = IntArray(256) { -1 }
  private val duration = DoubleArray(256)
  private var resetBacking = false
  val hasAttack get() = velocity.any { it > 0 }

  fun play(note: Int, value: Int, durationMs: Double, backing: Boolean = false) {
    val slot = if (backing) note + 128 else note
    if (value == 0 && velocity[slot] > 0) {
      // A quick tap can end before the route has started. Preserve its attack.
      duration[slot] = if (duration[slot] == 0.0) 6.0 else minOf(duration[slot], 6.0)
    } else {
      velocity[slot] = value
      duration[slot] = durationMs
    }
  }

  fun stopBacking() {
    velocity.fill(-1, 128)
    resetBacking = true
  }

  fun clear() {
    velocity.fill(-1)
    resetBacking = false
  }

  fun drain(synth: Synth) {
    if (resetBacking) synth.stopBacking()
    for (slot in velocity.indices) {
      if (velocity[slot] >= 0) synth.play(slot % 128, velocity[slot], duration[slot], backing = slot >= 128)
    }
    clear()
  }
}
