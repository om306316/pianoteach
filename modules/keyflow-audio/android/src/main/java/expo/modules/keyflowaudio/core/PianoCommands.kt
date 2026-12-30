package expo.modules.keyflowaudio.core

// Only live practice commands. Control calls serialize the producer; the audio
// writer owns the read cursor. Never collapse two arrivals into a pitch slot.
internal class PianoCommands {
  private companion object {
    const val STOP_BACKING = -1
    const val LIFT_PEDAL = -2
    const val SUSTAIN_KEY = 256
  }

  private val notes = IntArray(1024)
  private val velocity = IntArray(notes.size)
  private val duration = DoubleArray(notes.size)
  @Volatile private var read = 0L
  @Volatile private var written = 0L
  val pending get() = read != written
  var liveAttacks = 0L
    private set
  var sustainCommands = 0L
    private set

  fun play(note: Int, value: Int, durationMs: Double, backing: Boolean = false) {
    val cursor = written
    check(cursor - read < notes.size) { "Too many pending piano commands. Pause and restart the section." }
    val slot = (cursor % notes.size).toInt()
    notes[slot] = if (backing) note + 128 else note
    velocity[slot] = value
    duration[slot] = durationMs
    written = cursor + 1
  }

  fun stopBacking() = play(STOP_BACKING, 0, 0.0)

  fun sustain(note: Int?) = play(if (note == null) LIFT_PEDAL else SUSTAIN_KEY + note, 0, 0.0)

  fun drain(synth: Synth, playAlong: Boolean = false) {
    val end = written
    var cursor = read
    while (cursor < end) {
      val slot = (cursor % notes.size).toInt()
      val note = notes[slot]
      if (note in 0..127 && velocity[slot] > 0) liveAttacks++
      when {
        note == LIFT_PEDAL -> synth.releaseSustain()
        note >= SUSTAIN_KEY -> {
          synth.sustainKey(note - SUSTAIN_KEY)
          sustainCommands++
        }
        note == STOP_BACKING -> synth.stopBacking()
        playAlong -> synth.touch(note, velocity[slot])
        else -> synth.play(note % 128, velocity[slot], duration[slot], backing = note >= 128)
      }
      read = ++cursor
    }
  }
}
