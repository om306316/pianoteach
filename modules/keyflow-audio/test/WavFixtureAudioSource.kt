package expo.modules.keyflowaudio.test

import expo.modules.keyflowaudio.core.AudioFrameSource
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import javax.sound.sampled.AudioFileFormat
import javax.sound.sampled.AudioFormat
import javax.sound.sampled.AudioSystem
import kotlin.math.abs

// Host only. Predecode before measuring the detector. No mixer or microphone is opened.
internal class WavFixtureAudioSource(file: File, downmixStereo: Boolean = false) : AudioFrameSource {
  override val sampleRate: Int
  override var endNs = 0L
    private set
  private val pcm: ShortArray
  private var position = 0
  val frameCount get() = pcm.size

  init {
    val header = AudioSystem.getAudioFileFormat(file)
    val format = header.format
    val channels = if (downmixStereo) 2 else 1
    sampleRate = format.sampleRate.toInt()
    require(header.type == AudioFileFormat.Type.WAVE && format.encoding == AudioFormat.Encoding.PCM_SIGNED &&
      !format.isBigEndian && format.channels == channels && format.sampleSizeInBits == 16 && format.frameSize == 2 * channels &&
      sampleRate in listOf(16000, 44100, 48000) && header.frameLength in 1..sampleRate * 10) {
      "${file.name}: expected at most 10 s of $channels-channel PCM16 WAV at a supported capture rate"
    }
    pcm = ShortArray(header.frameLength)
    AudioSystem.getAudioInputStream(file).use { stream ->
      val byteCount = pcm.size * format.frameSize
      val bytes = stream.readNBytes(byteCount)
      require(bytes.size == byteCount) { "Truncated WAV: ${file.name}" }
      val samples = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
      if (downmixStereo) {
        for (i in pcm.indices) pcm[i] = ((samples.get().toInt() + samples.get().toInt()) / 2).toShort()
      } else samples.get(pcm)
    }
  }

  fun peak(frames: Int = frameCount) = (0 until frames).maxOfOrNull { abs(pcm[it].toInt()) } ?: 0

  override fun read(block: ShortArray): Boolean {
    if (position == pcm.size) return false
    val size = minOf(pcm.size - position, block.size)
    pcm.copyInto(block, 0, position, position + size)
    if (size < block.size) block.fill(0, size)
    endNs = (position + block.size) * 1_000_000_000L / sampleRate
    position += size
    return true
  }
}
