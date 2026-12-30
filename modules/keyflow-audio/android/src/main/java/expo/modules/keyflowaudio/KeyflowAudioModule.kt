package expo.modules.keyflowaudio

import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import expo.modules.keyflowaudio.core.InputBuffer
import expo.modules.keyflowaudio.core.ScorePlan
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.typedarray.Float64Array
import java.nio.ByteOrder

private const val INPUT = "onInputReady"
private const val STATUS = "onStatus"

class KeyflowAudioModule : Module() {
  private val control = HandlerThread("KeyFlow-sessions")
  private lateinit var handler: Handler
  internal lateinit var midi: MidiSession
    private set
  private lateinit var microphone: Microphone
  private lateinit var output: AudioOutput
  private val midiEvents = InputBuffer(::ready) { overflow(it, true) }
  private val micEvents = InputBuffer(::ready) { overflow(it, false) }
  private var observingInput = false
  private var observingStatus = false
  private var lastError: String? = null
  @Volatile private var foreground = false
  @Volatile private var receivedLifecycleEvent = false
  @Volatile private var destroyed = false
  internal val canReceiveMidi get() = foreground && !destroyed && observingInput && !microphone.active

  override fun definition() = ModuleDefinition {
    Name("KeyflowAudio")
    Events(INPUT, STATUS)
    additionalMidiMethods(this@KeyflowAudioModule)

    OnCreate {
      val context = checkNotNull(appContext.reactContext).let { it.applicationContext ?: it }
      control.start()
      handler = Handler(control.looper)
      midi = MidiSession(context, handler, midiEvents, ::publish)
      microphone = Microphone(context, handler, micEvents, ::publish)
      output = AudioOutput(context, handler, ::publish)
      // A lazily created module may have missed host resume. Never let this
      // initial snapshot overwrite a newer pause or destroy.
      val activity = appContext.currentActivity
      activity?.runOnUiThread {
        if (!destroyed && !receivedLifecycleEvent && appContext.currentActivity === activity) {
          val lifecycleState = (activity as? LifecycleOwner)?.lifecycle?.currentState
          if (lifecycleState == Lifecycle.State.RESUMED) resumeAudio()
        }
      }
    }
    OnStartObserving(INPUT) { observe(INPUT, true) }
    OnStopObserving(INPUT) { observe(INPUT, false) }
    OnStartObserving(STATUS) { observe(STATUS, true) }
    OnStopObserving(STATUS) { observe(STATUS, false) }
    OnActivityEntersForeground { resumeAudio() }
    OnActivityEntersBackground { suspendAudio() }
    OnActivityDestroys { suspendAudio() }
    OnDestroy {
      destroyed = true
      suspendAudio()
      control.quitSafely()
    }

    Function("nowMs") { System.nanoTime() / 1_000_000.0 }
    Function("readInput") { readInput() }
    Function("diagnostics") { AudioMetrics.snapshot() }
    if (BuildConfig.PLAYBACK_METRICS) {
      Function("recordTileWindow") { bodies: Int -> Log.d("KeyFlowTiles", "recorded=$bodies") }
    }
    AsyncFunction("devices") { promise: Promise ->
      submit(promise, "E_MIDI") { promise.resolve(midi.devices()) }
    }
    AsyncFunction("pairedBluetoothDevices") { promise: Promise ->
      submit(promise, "E_MIDI") {
        requireForeground()
        promise.resolve(midi.pairedBluetoothDevices())
      }
    }
    AsyncFunction("status") { promise: Promise ->
      submit(promise, "E_AUDIO") { promise.resolve(status()) }
    }
    AsyncFunction("connect") { id: String, port: Int, promise: Promise ->
      submit(promise, "E_MIDI") {
        requireForeground()
        midi.connect(id, port, connectionResult(promise))
      }
    }
    AsyncFunction("connectBluetooth") { id: String, promise: Promise ->
      submit(promise, "E_MIDI") {
        requireForeground()
        midi.connectBluetooth(id, connectionResult(promise))
      }
    }
    AsyncFunction("disconnect") { promise: Promise ->
      submit(promise, "E_MIDI") {
        disconnectMidi()
        promise.resolve()
      }
    }
    AsyncFunction("startMicrophone") { promise: Promise ->
      submit(promise, "E_MICROPHONE") {
        requireForeground()
        check(!midi.exclusive) { "Stop the current input session before starting the microphone." }
        microphone.start { foreground && !destroyed }
        publish(null)
        promise.resolve()
      }
    }
    AsyncFunction("stopMicrophone") { promise: Promise ->
      submit(promise, "E_MICROPHONE") {
        microphone.stop()
        publish(null)
        promise.resolve()
      }
    }
    Function("play") { note: Int, velocity: Int, durationMs: Double ->
      requireForeground()
      output.play(note, velocity, durationMs)
    }
    Function("startScore") { rows: Float64Array, start: Double, end: Double, position: Double, loop: Boolean,
                             beats: Float64Array, metronome: Boolean ->
      require(rows.length in ScorePlan.STRIDE..(ScorePlan.STRIDE * ScorePlan.MAX_NOTES) && beats.length in 4..440_004)
      // The borrowed JS buffer must never escape this synchronous call.
      fun copy(view: Float64Array) = DoubleArray(view.length).also {
        view.toDirectBuffer().order(ByteOrder.nativeOrder()).asDoubleBuffer().get(it)
      }
      val plan = ScorePlan(copy(rows), start, end, position, loop, copy(beats))
      synchronized(output) {
        requireForeground()
        output.startScore(plan, metronome).toDouble()
      }
    }
    Function("scoreElapsedMs") { generation: Double, stop: Boolean ->
      output.scoreElapsedMs(generation.toLong(), stop)
    }
    Function("setScoreClick") { generation: Double, enabled: Boolean ->
      output.setScoreClick(generation.toLong(), enabled)
    }
    Function("scoreTouch") { generation: Double, note: Int, velocity: Int ->
      if (velocity > 0) requireForeground()
      output.scoreTouch(generation.toLong(), note, velocity)
    }
    Function("sustain") { generation: Double, note: Int? ->
      output.sustain(generation.toLong(), note)
    }
    Function("stop") { note: Int -> output.play(note, 0, 0.0) }
    Function("playBacking") { note: Int, velocity: Int, durationMs: Double ->
      requireForeground()
      require(durationMs > 0)
      output.play(note, velocity, durationMs, backing = true)
    }
    Function("stopBacking") { output.stopBacking() }
    Function("click") { accent: Boolean ->
      requireForeground()
      output.click(accent)
    }
    Function("silence") { output.silence() }
  }

  private fun requireForeground() {
    check(foreground && !destroyed) { "Return to KeyFlow before starting audio." }
  }

  private fun connectionResult(promise: Promise): (String?) -> Unit = { failure ->
    val reason = failure ?: if (foreground && !destroyed) null else "MIDI session ended."
    if (reason == null) promise.resolve() else promise.reject("E_MIDI_OPEN", reason, null)
    publish(reason)
  }

  private fun readInput(): List<Map<String, Any>> {
    if (!foreground) return emptyList()
    val notes = midiEvents.drain()
    val pitches = micEvents.drain()
    val events = when {
      pitches.isEmpty() -> notes
      notes.isEmpty() -> pitches
      else -> (notes + pitches).sortedBy { it.timeNs }
    }
    return events.map { it.payload() }
  }

  internal fun submit(promise: Promise, code: String, action: () -> Unit) {
    val task = Runnable {
      if (destroyed) {
        promise.reject(code, "Audio session ended.", null)
      } else try {
        action()
      } catch (error: Exception) {
        val message = when (error) {
          is SecurityException -> "Android denied access. Check permissions and retry."
          is IllegalStateException -> error.message
          else -> null
        }
        promise.reject(code, message ?: "Audio operation failed. Check the device and retry.", null)
      }
    }
    if (destroyed || !handler.post(task)) promise.reject(code, "Audio session ended.", null)
  }

  private fun status() = buildMap<String, Any> {
    put("microphone", microphone.active)
    microphone.signal()?.let { put("microphoneSignal", it) }
    midi.addStatus(this)
    lastError?.let { put("error", it) }
  }

  internal fun disconnectMidi() {
    if (midi.exclusive) output.silence()
    midi.disconnect()
    publish(null)
  }

  internal fun publish(reason: String?) {
    if (reason != null && midi.exclusive) midi.disconnect(reason)
    lastError = reason
    if (reason != null) output.silence()
    if (observingStatus && !destroyed) sendEvent(STATUS, status())
  }

  private fun ready() {
    if (!destroyed && foreground) handler.post {
      if (!destroyed && foreground && observingInput) sendEvent(INPUT)
    }
  }

  private fun overflow(token: Long, isMidi: Boolean) {
    handler.post {
      val buffer = if (isMidi) midiEvents else micEvents
      if (!buffer.hasFailed(token)) return@post
      AudioMetrics.inputOverflows.incrementAndGet()
      if (isMidi) midi.disconnect() else microphone.stop()
      publish("Too many pending input events. Restart the input and try again.")
    }
  }

  private fun observe(name: String, enabled: Boolean) {
    handler.post {
      if (name == INPUT) observingInput = enabled else observingStatus = enabled
      if (!observingInput && midi.exclusive) disconnectMidi()
      if (!observingInput && microphone.active) {
        microphone.stop()
        publish(null)
      }
      refreshObservers()
    }
  }

  private fun refreshObservers() {
    if (destroyed || !foreground) return
    midiEvents.observe(observingInput)
    micEvents.observe(observingInput)
    if (observingStatus || observingInput) {
      try {
        midi.watch(true)
      } catch (_: Exception) {
        publish("Cannot monitor Android MIDI devices. Refresh and retry.")
      }
    } else releaseSessions()
  }

  private fun releaseSessions() {
    cleanup { midi.watch(false) }
    cleanup { midi.disconnect() }
    cleanup { microphone.stop() }
    output.silence()
  }

  private fun resumeAudio() {
    if (destroyed) return
    receivedLifecycleEvent = true
    foreground = true
    handler.post { refreshObservers() }
  }

  private fun suspendAudio() {
    receivedLifecycleEvent = true
    foreground = false
    midiEvents.observe(false)
    micEvents.observe(false)
    output.silence()
    handler.post {
      releaseSessions()
      publish(null)
    }
  }
}
