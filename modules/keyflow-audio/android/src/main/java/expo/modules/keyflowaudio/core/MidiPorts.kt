package expo.modules.keyflowaudio.core

import java.io.Closeable

// Owned by the control handler. The Android open callback and MIDI reader
// may run on other threads, including after a replacement or shutdown.
internal class MidiPorts<Info : Any, Receiver : MidiTransport>(
  private val post: (Runnable) -> Boolean,
  private val schedule: (Runnable, Long) -> Boolean,
  private val cancel: (Runnable) -> Unit,
  private val cleanupFailed: () -> Unit
) {
  private inner class Opening(
    val paired: ((Info) -> Boolean)?,
    val complete: (String?) -> Unit
  ) {
    val timeout = Runnable {
      if (opening === this) disconnect(
        if (paired == null) "Opening MIDI timed out. Check the device and retry."
        else "No Bluetooth MIDI input. Reconnect and play a key on the keyboard."
      )
    }
  }

  private var opening: Opening? = null
  private var device: Closeable? = null
  private var port: Closeable? = null
  private var receiver: Receiver? = null
  var selected: Info? = null
    private set
  val busy get() = opening != null || receiver != null
  val verifyingBluetooth get() = opening?.paired != null
  val current get() = if (opening == null) receiver else null

  // A paired device has no MidiDeviceInfo until Android creates its proxy.
  fun matches(info: Info): Boolean = selected?.let { it == info } ?: (opening?.paired?.invoke(info) == true)

  fun removed(info: Info, changed: (String?) -> Unit) {
    if (!matches(info)) return changed(null)
    val reason = "MIDI device disconnected. Reconnect and select its output again."
    val connected = current != null
    disconnect(reason)
    // A pending open already publishes its failure via complete().
    if (connected) changed(reason)
  }

  private inline fun cleanup(action: () -> Unit) {
    try {
      action()
    } catch (_: Exception) {
      cleanupFailed()
    }
  }

  fun <Device : Closeable, Port : Closeable> open(
    known: Info?,
    paired: ((Info) -> Boolean)?,
    start: ((Device?) -> Unit) -> Unit,
    info: (Device) -> Info,
    openPort: (Device) -> Port?,
    transport: (Device, Port) -> Receiver,
    complete: (String?) -> Unit
  ) {
    check(!busy)
    val request = Opening(paired, complete)
    opening = request
    selected = known

    fun confirm() {
      if (opening !== request) return
      opening = null
      cancel(request.timeout)
      complete(null)
    }

    fun opened(handle: Device?) {
      if (opening !== request || device != null) {
        if (handle !== device) cleanup { handle?.close() }
        return
      }
      if (handle == null) return disconnect("MIDI device failed to open. Reconnect and retry.")
      device = handle
      try {
        val actual = info(handle)
        check(matches(actual))
        selected = actual
        val output = checkNotNull(openPort(handle))
        port = output
        val reader = transport(handle, output)
        receiver = reader
        // Android can expose a BLE MIDI proxy before discovering the remote
        // service. A port alone is not proof that a bonded device speaks MIDI.
        if (paired == null) reader.connect()
        else reader.connect {
          if (!post(Runnable { confirm() })) return@connect
        }
      } catch (_: Exception) {
        return disconnect("MIDI connection failed. Check the selected ports and retry.")
      }
      if (paired == null) confirm()
    }

    if (!schedule(request.timeout, if (paired == null) 5_000L else 20_000L)) {
      return disconnect("MIDI session ended.")
    }
    try {
      start { handle ->
        if (!post(Runnable { opened(handle) })) cleanup { handle?.close() }
      }
    } catch (_: Exception) {
      if (opening === request) disconnect("Cannot open MIDI device. Check its connection.")
    }
  }

  fun disconnect(reason: String) {
    val request = opening
    opening = null
    selected = null
    if (request != null) cancel(request.timeout)
    cleanup { receiver?.disconnect() }
    receiver = null
    cleanup { port?.close() }
    port = null
    cleanup { device?.close() }
    device = null
    request?.complete?.invoke(reason)
  }
}
