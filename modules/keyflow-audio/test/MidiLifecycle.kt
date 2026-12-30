package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.Input
import expo.modules.keyflowaudio.core.InputBuffer
import expo.modules.keyflowaudio.core.MidiPorts
import expo.modules.keyflowaudio.core.MidiStream
import expo.modules.keyflowaudio.core.MidiTransport
import java.io.Closeable

private class Handle(val id: Int, private val closeAction: () -> Unit = {}) : Closeable {
  var closed = 0
  override fun close() {
    closed++
    closeAction()
  }
}

private class TestReader(input: InputBuffer, val detach: () -> Unit) : MidiTransport(input) {
  lateinit var stream: MidiStream
  override fun subscribe(stream: MidiStream) { this.stream = stream }
  override fun unsubscribe() = detach()
  fun send(vararg bytes: Int) {
    stream.feed(ByteArray(bytes.size) { bytes[it].toByte() }, 0, bytes.size, 100, 100)
  }
}

internal fun midiLifecycle(): String {
  val queue = InputBuffer({}, { error("Unexpected overflow") }).apply { observe(true) }
  val callbacks = ArrayDeque<Runnable>()
  val timers = mutableSetOf<Runnable>()
  val completions = mutableListOf<String?>()
  val changes = mutableListOf<String?>()
  val releases = mutableListOf<String>()
  var cleanupFailures = 0
  var accepting = true
  val ports = MidiPorts<Int, TestReader>(
    post = { if (accepting) callbacks.addLast(it); accepting },
    schedule = { timer, _ -> timers.add(timer) },
    cancel = { check(timers.remove(it)) },
    cleanupFailed = { cleanupFailures++ }
  )
  fun drainCallbacks() {
    while (callbacks.isNotEmpty()) callbacks.removeFirst().run()
  }

  lateinit var reader: TestReader
  fun open(id: Int?, failPort: Boolean = false, breakCleanup: Boolean = false): (Handle?) -> Unit {
    lateinit var deliver: (Handle?) -> Unit
    ports.open<Handle, Handle>(
      known = id,
      paired = if (id != null) null else { actual -> actual == 30 },
      start = { deliver = it },
      info = { it.id },
      openPort = { device ->
        if (failPort) null else Handle(device.id) {
          releases += "port"
          if (breakCleanup) error("port close failed")
        }
      },
      transport = { _, _ ->
        TestReader(queue) {
          releases += "receiver"
          if (breakCleanup) error("receiver detach failed")
        }.also { reader = it }
      },
      complete = { completions += it }
    )
    return deliver
  }
  fun remove(id: Int) = ports.removed(id) { changes += it }
  fun expectFailure() {
    check(!ports.busy && ports.current == null && ports.selected == null && timers.isEmpty())
    check(completions.single() != null)
    completions.clear()
  }

  open(1)(null)
  drainCallbacks()
  expectFailure()
  val wrong = Handle(2)
  open(1)(wrong)
  drainCallbacks()
  expectFailure()
  check(wrong.closed == 1)
  val failed = Handle(1)
  open(1, failPort = true)(failed)
  drainCallbacks()
  expectFailure()
  check(failed.closed == 1)

  val stale = open(10)
  val oldTimeout = timers.single()
  remove(10)
  expectFailure()
  check(changes.isEmpty()) // No duplicate status failure on a pending removal.
  val old = Handle(10)
  val live = Handle(10) { releases += "device" }
  open(10, breakCleanup = true)(live)
  oldTimeout.run()
  stale(old)
  drainCallbacks()
  check(completions.single() == null && ports.current === reader)
  check(old.closed == 1 && live.closed == 0)
  remove(11)
  check(changes.single() == null && ports.current === reader)
  reader.send(144, 60, 90)
  val retired = reader
  remove(10)
  ports.disconnect("again")
  check(changes.size == 2 && changes.last() != null && !ports.busy)
  check(releases == listOf("receiver", "port", "device") && cleanupFailures == 2 && live.closed == 1)
  check(queue.drain().isEmpty())
  completions.clear()

  val pending = open(null)
  remove(30)
  expectFailure()
  val late = Handle(30)
  pending(late)
  drainCallbacks()
  check(late.closed == 1 && completions.isEmpty())
  val silent = Handle(30)
  open(null)(silent)
  drainCallbacks()
  check(ports.verifyingBluetooth && ports.current == null && completions.isEmpty())
  reader.send(224, 0, 64)
  drainCallbacks()
  check(ports.current == null && completions.isEmpty())
  timers.single().run()
  expectFailure()
  check(silent.closed == 1)

  val cancelled = Handle(30)
  open(null)(cancelled)
  drainCallbacks()
  reader.send(144, 65, 99)
  ports.disconnect("cancelled")
  expectFailure()
  check(cancelled.closed == 1 && queue.drain().isEmpty())
  val confirmed = Handle(30)
  open(null)(confirmed)
  drainCallbacks() // Includes the previous receiver's queued confirmation.
  check(ports.current == null && completions.isEmpty())
  retired.send(144, 60, 90)
  reader.send(144, 67, 80)
  drainCallbacks()
  check(completions.single() == null && ports.current === reader && timers.isEmpty())
  check((queue.drain().single() as Input.Note).note == 67)
  remove(30)
  check(confirmed.closed == 1 && !ports.busy)

  val shutdown = open(7)
  ports.disconnect("shutdown")
  accepting = false
  val abandoned = Handle(7)
  shutdown(abandoned)
  check(abandoned.closed == 1 && callbacks.isEmpty() && timers.isEmpty())
  return "Failed and late opens closed; one pending rejection; receiver/port/device released independently; " +
    "BLE proxy unconfirmed until a fresh G4 arrived"
}
