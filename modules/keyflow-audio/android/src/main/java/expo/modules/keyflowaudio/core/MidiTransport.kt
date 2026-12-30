package expo.modules.keyflowaudio.core

internal abstract class MidiTransport(
  private val input: InputBuffer,
  private val repairedTimestamp: () -> Unit = {}
) {
  var active = false
    private set

  fun connect(firstInput: (() -> Unit)? = null) {
    if (active) disconnect()
    try {
      val emit = input.attach()
      var confirm = firstInput
      subscribe(MidiStream(repairedTimestamp) { event ->
        confirm?.invoke()
        confirm = null
        emit(event)
      })
      active = true
    } catch (failure: Exception) {
      detach()
      throw failure
    }
  }

  fun disconnect() {
    if (!active) return
    active = false
    detach()
  }

  private fun detach() {
    // Invalidate this stream before closing a port that can still call its receiver.
    input.clear()
    unsubscribe()
  }

  protected abstract fun subscribe(stream: MidiStream)
  protected abstract fun unsubscribe()
}
