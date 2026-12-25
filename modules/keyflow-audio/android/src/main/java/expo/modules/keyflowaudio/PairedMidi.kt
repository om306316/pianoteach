package expo.modules.keyflowaudio

import android.Manifest
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.pm.PackageManager
import android.media.midi.MidiDeviceInfo
import android.os.Build

@Suppress("DEPRECATION")
internal fun MidiDeviceInfo.bluetoothDevice(): BluetoothDevice? {
  if (type != MidiDeviceInfo.TYPE_BLUETOOTH) return null
  return if (Build.VERSION.SDK_INT >= 33)
    properties.getParcelable(MidiDeviceInfo.PROPERTY_BLUETOOTH_DEVICE, BluetoothDevice::class.java)
  else properties.getParcelable(MidiDeviceInfo.PROPERTY_BLUETOOTH_DEVICE)
}

// Only queried by the explicit paired-device commands. Neither discovery nor
// a Bluetooth hardware address is needed on the JS side.
internal class PairedMidi(private val context: Context) {
  private val candidates = mutableMapOf<String, BluetoothDevice>()
  private var sequence = 0L

  private fun bonded(): Set<BluetoothDevice> {
    if (Build.VERSION.SDK_INT >= 31 &&
      context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
      clear()
      error("Allow Nearby devices access to use a paired Bluetooth keyboard.")
    }
    check(context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) {
      "Bluetooth Low Energy is unavailable on this device."
    }
    val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
    check(adapter != null && adapter.isEnabled) { "Turn on Bluetooth and try again." }
    return adapter.bondedDevices.orEmpty()
  }

  private fun eligible(device: BluetoothDevice) = device.bondState == BluetoothDevice.BOND_BONDED &&
    (device.type == BluetoothDevice.DEVICE_TYPE_LE || device.type == BluetoothDevice.DEVICE_TYPE_DUAL)

  fun list(registered: Set<BluetoothDevice>): List<Map<String, Any>> {
    clear()
    return bonded().filter { it !in registered && eligible(it) }
      .map { device -> device to device.name?.takeIf { it.isNotBlank() } }
      .sortedBy { it.second }
      .mapIndexed { index, (device, name) ->
        val id = "paired:${++sequence}"
        candidates[id] = device
        mapOf("id" to id, "name" to (name ?: "Paired BLE device ${index + 1}"))
      }
  }

  fun select(id: String): BluetoothDevice {
    val remote = candidates[id]
    check(remote != null && remote in bonded() && eligible(remote)) {
      "Keyboard is no longer paired. Refresh the paired devices and try again."
    }
    return remote
  }

  fun clear() = candidates.clear()
}
