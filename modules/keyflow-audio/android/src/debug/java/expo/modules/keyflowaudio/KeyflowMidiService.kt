package expo.modules.keyflowaudio

import android.media.midi.MidiDeviceService
import android.media.midi.MidiReceiver

class KeyflowMidiService : MidiDeviceService() {
  override fun onGetInputPortReceivers(): Array<MidiReceiver> = arrayOf(object : MidiReceiver() {
    override fun onSend(msg: ByteArray, offset: Int, count: Int, timestamp: Long) {
      outputPortReceivers[0].send(msg, offset, count, timestamp)
    }

    override fun onFlush() = outputPortReceivers[0].flush()
  })
}
