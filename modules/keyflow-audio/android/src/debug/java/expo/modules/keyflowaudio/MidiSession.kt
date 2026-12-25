package expo.modules.keyflowaudio

import android.content.Context
import android.media.midi.MidiDevice
import android.media.midi.MidiDeviceInfo
import android.media.midi.MidiInputPort
import android.media.midi.MidiOutputPort
import android.os.Handler
import expo.modules.keyflowaudio.core.FakeMidiTransport
import expo.modules.keyflowaudio.core.InputBuffer
import expo.modules.keyflowaudio.core.MAX_PACKET_BYTES
import expo.modules.keyflowaudio.core.MidiStream
import expo.modules.keyflowaudio.core.midiPacket

// The service can still be forwarding an earlier session's packet when the port reopens.
private class VirtualMidiTransport(device: MidiDevice, port: MidiOutputPort, input: InputBuffer) :
  RealMidiTransport(device, port, input, notBeforeNs = System.nanoTime()) {
  private var sender: MidiInputPort? = null

  override fun subscribe(stream: MidiStream) {
    super.subscribe(stream)
    sender = checkNotNull(device.openInputPort(0))
  }

  fun send(packet: ByteArray, timestamp: Long) {
    checkNotNull(sender) { "The MIDI loopback is not open." }.send(packet, 0, packet.size, timestamp)
  }

  override fun unsubscribe() {
    cleanup { sender?.close() }
    sender = null
    super.unsubscribe()
  }
}

internal class MidiSession(
  context: Context,
  handler: Handler,
  input: InputBuffer,
  changed: (String?) -> Unit
) : MidiInput(context, handler, input, changed) {
  private val fake = FakeMidiTransport(input) { AudioMetrics.timestampRepairs.incrementAndGet() }
  private val virtual get() = current as? VirtualMidiTransport

  private fun isLoopback(info: MidiDeviceInfo) = info.type == MidiDeviceInfo.TYPE_VIRTUAL &&
    info.isPrivate && info.properties.getString(MidiDeviceInfo.PROPERTY_NAME) == "KeyFlow MIDI Lab"

  override fun selectable(info: MidiDeviceInfo) = !isLoopback(info)
  override fun transport(device: MidiDevice, port: MidiOutputPort) =
    if (isLoopback(device.info)) VirtualMidiTransport(device, port, input) else super.transport(device, port)
  override val exclusive get() = fake.active || selected?.let(::isLoopback) == true

  override fun addStatus(status: MutableMap<String, Any>) {
    when {
      fake.active -> status["simulation"] = "fake"
      virtual != null -> status["simulation"] = "virtual"
      !exclusive -> super.addStatus(status)
    }
  }

  fun start(route: String, complete: (String?) -> Unit) {
    check(selected == null && !fake.active) { "Disconnect the current MIDI input first." }
    when (route) {
      "fake" -> {
        fake.connect()
        complete(null)
      }
      "virtual" -> open(0, complete) { devices ->
        checkNotNull(devices.singleOrNull(::isLoopback)) { "Private Android MIDI loopback is unavailable." }
      }
      else -> error("Select fake or virtual MIDI input.")
    }
  }

  fun send(bytes: List<Int>) {
    val packet = checkNotNull(midiPacket(bytes)) { "Send 1–$MAX_PACKET_BYTES unsigned MIDI bytes." }
    val timestamp = System.nanoTime()
    if (fake.active) {
      fake.send(packet, timestamp)
    } else {
      checkNotNull(virtual) { "The MIDI loopback is not open." }.send(packet, timestamp)
    }
  }

  override fun disconnect(reason: String) {
    if (fake.active) return fake.disconnect()
    super.disconnect(reason)
  }
}
