package expo.modules.keyflowaudio

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.ModuleDefinitionBuilder

private const val ERROR = "E_MIDI_SIMULATION"

internal fun ModuleDefinitionBuilder.additionalMidiMethods(module: KeyflowAudioModule) {
  AsyncFunction("startSimulation") { route: String, promise: Promise ->
    module.submit(promise, ERROR) {
      check(module.canReceiveMidi) { "Stop the microphone and subscribe to input in the foreground first." }
      module.midi.start(route) { failure ->
        val reason = failure ?: if (module.canReceiveMidi) null else "MIDI session ended."
        if (reason != null) {
          if (module.midi.exclusive) module.disconnectMidi()
          promise.reject(ERROR, reason, null)
        } else {
          module.publish(null)
          promise.resolve()
        }
      }
    }
  }
  AsyncFunction("sendSimulation") { bytes: List<Int>, promise: Promise ->
    module.submit(promise, ERROR) {
      check(module.midi.exclusive) { "Start a MIDI simulation first." }
      try {
        check(module.canReceiveMidi) { "MIDI session ended." }
        module.midi.send(bytes)
      } catch (error: Exception) {
        module.publish("MIDI simulation stopped. Check the packet and restart the input.")
        throw error
      }
      promise.resolve()
    }
  }
  AsyncFunction("stopSimulation") { promise: Promise ->
    module.submit(promise, ERROR) {
      if (module.midi.exclusive) module.disconnectMidi()
      promise.resolve()
    }
  }
}
