package expo.modules.keyflowaudio

import android.content.Context
import android.content.pm.PackageManager
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiManager
import android.media.midi.MidiOutputPort
import android.media.midi.MidiReceiver
import android.os.Build
import android.os.Handler
import expo.modules.keyflowaudio.core.InputBuffer
import expo.modules.keyflowaudio.core.MidiStream
import expo.modules.keyflowaudio.core.MidiTransport

internal open class RealMidiTransport(
  val device: MidiDevice,
  val port: MidiOutputPort,
  input: InputBuffer,
  private val notBeforeNs: Long = Long.MIN_VALUE
) : MidiTransport(input, { AudioMetrics.timestampRepairs.incrementAndGet() }) {
  private var receiver: MidiReceiver? = null

  override fun subscribe(stream: MidiStream) {
    val reader = object : MidiReceiver() {
      override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
        if (timestamp < notBeforeNs) return
        stream.feed(msg, offset, count, timestamp, System.nanoTime())
      }

      override fun onFlush() = stream.reset()
    }
    receiver = reader
    port.connect(reader)
  }

  override fun unsubscribe() {
    receiver?.let { cleanup { port.disconnect(it) } }
    receiver = null
  }
}

// The control handler owns every handle. Only the receiver runs on the MIDI read thread.
internal open class MidiInput(
  context: Context,
  private val handler: Handler,
  protected val input: InputBuffer,
  private val changed: (String?) -> Unit
) {
  private val manager by lazy {
    if (context.packageManager.hasSystemFeature(PackageManager.FEATURE_MIDI))
      context.getSystemService(MidiManager::class.java) else null
  }
  private class Opening(val info: MidiDeviceInfo, val port: Int, val complete: (String?) -> Unit)
  private var opening: Opening? = null
  protected var current: RealMidiTransport? = null
    private set
  private var callback: MidiManager.DeviceCallback? = null
  private var watching = false
  private val timeout = Runnable { finish(null, "Opening MIDI timed out. Check the cable and retry.") }

  protected val selected get() = opening?.info ?: current?.device?.info
  protected open fun selectable(info: MidiDeviceInfo) = true
  protected open fun transport(device: MidiDevice, port: MidiOutputPort) = RealMidiTransport(device, port, input)
  open val exclusive get() = false

  private fun service() = checkNotNull(manager) { "Android MIDI is unavailable on this device." }

  @Suppress("DEPRECATION")
  private fun inventory(service: MidiManager): List<MidiDeviceInfo> =
    if (Build.VERSION.SDK_INT >= 33)
      service.getDevicesForTransport(MidiManager.TRANSPORT_MIDI_BYTE_STREAM).toList()
    else service.devices.toList()

  private fun outputs(info: MidiDeviceInfo) =
    info.ports.filter { it.type == MidiDeviceInfo.PortInfo.TYPE_OUTPUT }

  private fun describe(info: MidiDeviceInfo): Map<String, Any> {
    val properties = info.properties
    val name = properties.getString(MidiDeviceInfo.PROPERTY_NAME)?.takeIf { it.isNotBlank() }
      ?: properties.getString(MidiDeviceInfo.PROPERTY_PRODUCT)?.takeIf { it.isNotBlank() }
      ?: "MIDI device ${info.id}"
    val transport = when (info.type) {
      MidiDeviceInfo.TYPE_USB -> "usb"
      MidiDeviceInfo.TYPE_BLUETOOTH -> "bluetooth"
      MidiDeviceInfo.TYPE_VIRTUAL -> "virtual"
      else -> "other"
    }
    return mapOf(
      "id" to info.id.toString(), "name" to name, "transport" to transport,
      "ports" to outputs(info).map {
        mapOf("number" to it.portNumber, "name" to it.name.orEmpty().ifBlank { "Output ${it.portNumber + 1}" })
      }
    )
  }

  fun devices(): List<Map<String, Any>> {
    val service = manager ?: return emptyList()
    return inventory(service)
      .filter(::selectable)
      .sortedWith(compareBy<MidiDeviceInfo> { it.type != MidiDeviceInfo.TYPE_USB }.thenBy { it.id })
      .map(::describe)
  }

  open fun addStatus(status: MutableMap<String, Any>) {
    current?.let {
      status["connected"] = describe(it.device.info)
      status["port"] = it.port.portNumber
    }
  }

  @Suppress("DEPRECATION")
  private fun register(service: MidiManager) {
    if (callback != null) return
    inventory(service)
    val listener = object : MidiManager.DeviceCallback() {
      override fun onDeviceAdded(device: MidiDeviceInfo) {
        if (callback === this) changed(null)
      }

      override fun onDeviceRemoved(device: MidiDeviceInfo) {
        if (callback !== this) return
        if (selected?.id == device.id) {
          val reason = "MIDI device disconnected. Reconnect and select its output again."
          disconnect(reason)
          changed(reason)
        } else changed(null)
      }
    }
    if (Build.VERSION.SDK_INT >= 33) {
      service.registerDeviceCallback(MidiManager.TRANSPORT_MIDI_BYTE_STREAM, { handler.post(it) }, listener)
    } else {
      service.registerDeviceCallback(listener, handler)
    }
    callback = listener
  }

  private fun unregisterIfIdle() {
    if (watching || opening != null || current != null) return
    val listener = callback ?: return
    callback = null
    cleanup { manager?.unregisterDeviceCallback(listener) }
  }

  fun watch(enabled: Boolean) {
    watching = enabled
    if (!enabled) return unregisterIfIdle()
    manager?.let { service ->
      if (callback == null) {
        register(service)
        // A device could have changed between initial enumeration and registration.
        changed(null)
      }
    }
  }

  fun connect(id: String, port: Int, complete: (String?) -> Unit) {
    check(!exclusive) { "Stop the current input session before connecting a MIDI device." }
    open(port, complete) { devices ->
      checkNotNull(devices.find { it.id.toString() == id && selectable(it) }) {
        "MIDI device is no longer available. Refresh and select it again."
      }
    }
  }

  protected fun open(
    port: Int,
    complete: (String?) -> Unit,
    select: (List<MidiDeviceInfo>) -> MidiDeviceInfo
  ) {
    val service = service()
    register(service)
    val info = try {
      val selected = select(inventory(service))
      check(outputs(selected).any { it.portNumber == port }) { "Select a valid MIDI output port." }
      selected
    } catch (error: Exception) {
      unregisterIfIdle()
      throw error
    }
    if (current?.device?.info?.id == info.id && current?.port?.portNumber == port) {
      complete(null)
      return
    }
    if (opening != null || current != null) {
      closeSession("Another MIDI port was selected.")
      changed(null)
    }
    val request = Opening(info, port, complete)
    opening = request
    handler.postDelayed(timeout, 5000)
    try {
      // Dispatch explicitly so a late open after the handler quits still closes the device.
      service.openDevice(info, { device ->
        if (!handler.post { opened(request, device) }) cleanup { device?.close() }
      }, null)
    } catch (_: Exception) {
      finish(null, "Cannot open MIDI device. Check its connection.")
    }
  }

  private fun opened(request: Opening, device: MidiDevice?) {
    if (opening !== request) {
      cleanup { device?.close() }
      return
    }
    if (device == null) return finish(null, "MIDI device failed to open. Reconnect and retry.")
    var port: MidiOutputPort? = null
    val connection = try {
      check(device.info.id == request.info.id)
      port = checkNotNull(device.openOutputPort(request.port))
      transport(device, port).also { it.connect() }
    } catch (_: Exception) {
      cleanup { port?.close() }
      cleanup { device.close() }
      return finish(null, "MIDI connection failed. Check the selected ports and retry.")
    }
    finish(connection, null)
  }

  private fun finish(connection: RealMidiTransport?, error: String?) {
    val request = opening ?: return
    handler.removeCallbacks(timeout)
    opening = null
    current = connection
    request.complete(error)
    unregisterIfIdle()
  }

  private fun closeSession(reason: String) {
    val pending = opening
    opening = null
    handler.removeCallbacks(timeout)
    pending?.complete(reason)
    val connection = current ?: return
    current = null
    connection.disconnect()
    cleanup { connection.port.close() }
    cleanup { connection.device.close() }
  }

  open fun disconnect(reason: String = "MIDI connection cancelled.") {
    closeSession(reason)
    unregisterIfIdle()
  }
}
