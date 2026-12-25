package expo.modules.keyflowaudio

import java.util.concurrent.atomic.AtomicLong

internal object AudioMetrics {
  val timestampRepairs = AtomicLong()
  val inputOverflows = AtomicLong()
  val outputUnderruns = AtomicLong()
  val cleanupFailures = AtomicLong()

  fun snapshot() = mapOf(
    "midiTimestampRepairs" to timestampRepairs.get().toDouble(),
    "inputOverflows" to inputOverflows.get().toDouble(),
    "outputUnderruns" to outputUnderruns.get().toDouble(),
    "cleanupFailures" to cleanupFailures.get().toDouble()
  )
}

// One failed close must never prevent releasing the remaining handles.
internal inline fun cleanup(action: () -> Unit) {
  try {
    action()
  } catch (_: Exception) {
    AudioMetrics.cleanupFailures.incrementAndGet()
  }
}
