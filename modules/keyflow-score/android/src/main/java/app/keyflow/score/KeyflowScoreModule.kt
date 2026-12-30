package app.keyflow.score

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.sqrt

private const val MIB = 1024 * 1024

internal fun InputStream.copyBounded(destination: File, limit: Int): Int {
  val buffer = ByteArray(32 * 1024)
  var total = 0
  destination.outputStream().use { output ->
    while (true) {
      val count = read(buffer)
      if (count < 0) break
      total += count
      if (total > limit) throw CodedException("ERR_DOCUMENT_SIZE", "File exceeds the import limit.", null)
      output.write(buffer, 0, count)
    }
  }
  if (total == 0) throw CodedException("ERR_DOCUMENT_EMPTY", "Empty document.", null)
  return total
}

private class Pick(val source: File) {
  val recognition = Recognition()
  var closed = false

  fun <T> pdf(block: (PdfRenderer) -> T): T =
    ParcelFileDescriptor.open(source, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
      PdfRenderer(descriptor).use(block)
    }

  fun render(page: Int, print: Boolean): File = pdf { renderer ->
    require(page in 1..renderer.pageCount)
    renderer.openPage(page - 1).use { sheet ->
      val width = sheet.width.toDouble()
      val height = sheet.height.toDouble()
      require(width > 0 && height > 0)
      val scale = if (print) {
        minOf(300.0 / 72, 4096.0 / max(width, height), sqrt(9_980_000.0 / (width * height)))
      } else {
        1600.0 / max(width, height)
      }
      val bitmap = Bitmap.createBitmap(
        (width * scale).roundToInt().coerceAtLeast(1),
        (height * scale).roundToInt().coerceAtLeast(1),
        Bitmap.Config.ARGB_8888
      )
      val target = File(source.parentFile, if (print) "upload.png" else "preview-$page.png")
      try {
        bitmap.eraseColor(Color.WHITE)
        val mode = if (print) PdfRenderer.Page.RENDER_MODE_FOR_PRINT else PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY
        sheet.render(bitmap, null, null, mode)
        target.outputStream().use { stream ->
          if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)) throw IOException("Rendering failed")
        }
      } finally {
        bitmap.recycle()
      }
      target
    }
  }
}

class KeyflowScoreModule : Module() {
  private val picks = ConcurrentHashMap<String, Pick>()

  private fun <T> withPick(id: String, work: (Pick) -> T): T {
    val pick = picks[id] ?: throw CodedException("Pick the score again.")
    return synchronized(pick) {
      if (pick.closed) throw CodedException("Score closed.")
      work(pick)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("KeyflowScore")

    AsyncFunction("stage") Coroutine { rawUri: String, kind: String ->
      withContext(Dispatchers.IO) {
        val uri = Uri.parse(rawUri)
        require(uri.scheme == "content")
        val limit = when (kind) {
          "pdf" -> 32 * MIB
          "backup" -> 16 * MIB
          else -> 8 * MIB
        }
        val context = appContext.reactContext ?: throw Exceptions.AppContextLost()
        val id = UUID.randomUUID().toString()
        val dir = File(context.cacheDir, "keyflow-pick-$id")
        if (!dir.mkdir()) throw IOException("Could not create a private import folder.")
        val pick = Pick(File(dir, "source"))
        try {
          context.contentResolver.openInputStream(uri)?.use {
            it.copyBounded(pick.source, limit)
          } ?: throw IOException("Document unavailable")
          val pages = if (kind == "pdf") pick.pdf { it.pageCount } else 0
          if (kind == "pdf" && pages !in 1..256) {
            throw CodedException("ERR_PAGE_COUNT", "Choose a PDF with 1 to 256 pages.", null)
          }
          picks[id] = pick
          mapOf("id" to id, "uri" to Uri.fromFile(pick.source).toString(), "pages" to pages)
        } finally {
          if (!picks.containsKey(id)) dir.deleteRecursively()
        }
      }
    }

    AsyncFunction("preview") Coroutine { id: String, page: Int ->
      withContext(Dispatchers.IO) {
        withPick(id) { pick ->
          val image = pick.render(page, false)
          pick.pdf { pdf ->
            pdf.openPage(page - 1).use {
              mapOf("uri" to Uri.fromFile(image).toString(), "width" to it.width, "height" to it.height, "page" to page)
            }
          }
        }
      }
    }

    Function("beginRecognition") { id: String ->
      checkNotNull(picks[id]) { "Pick the score again." }.recognition.begin()
    }

    AsyncFunction("recognize") Coroutine { id: String, page: Int, origin: String, token: String, limit: Int ->
      withContext(Dispatchers.IO) {
        withPick(id) { pick ->
          val result = File(pick.source.parentFile, "result")
          pick.recognition.submit(origin, token, limit, result) { pick.render(page, true) }
          Uri.fromFile(result).toString()
        }
      }
    }

    Function("cancel") { id: String -> picks[id]?.recognition?.cancel() }

    AsyncFunction("close") Coroutine { id: String ->
      withContext(Dispatchers.IO) {
        picks.remove(id)?.let { pick ->
          pick.recognition.cancel()
          synchronized(pick) {
            pick.closed = true
            if (pick.source.parentFile?.deleteRecursively() != true) throw IOException("Could not clear the temporary score.")
          }
        }
        Unit
      }
    }

    OnCreate {
      // Remove interrupted imports from a previous process, never the student's original.
      val cache = appContext.cacheDirectory
      val pattern = Regex("keyflow-pick-[0-9a-f-]{36}")
      cache.listFiles()?.filter { it.name.matches(pattern) }?.forEach { it.deleteRecursively() }
    }
    OnDestroy {
      picks.values.forEach { it.recognition.cancel() }
    }
  }
}
