package app.keyflow.score

import expo.modules.kotlin.exception.CodedException
import java.io.File
import java.net.URI
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference
import javax.net.ssl.HttpsURLConnection

private const val MAX_PAGE_BYTES = 8 * 1024 * 1024

internal class Recognition {
  private val cancelled = AtomicBoolean(true)
  private val connection = AtomicReference<HttpsURLConnection?>()

  fun begin() {
    cancelled.set(false)
  }

  fun cancel() {
    cancelled.set(true)
    connection.getAndSet(null)?.let { request ->
      Thread({ request.disconnect() }, "KeyFlow-cancel").start()
    }
  }

  private fun checkActive() {
    if (cancelled.get()) throw CodedException("ERR_CANCELLED", "Recognition cancelled.", null)
  }

  fun submit(origin: String, token: String, limit: Int, result: File, render: () -> File) {
    val endpoint = URI(origin)
    require(endpoint.scheme == "https" && !endpoint.host.isNullOrBlank() && endpoint.userInfo == null)
    require(endpoint.rawPath.isNullOrEmpty() && endpoint.query == null && endpoint.fragment == null)
    require(token.matches(Regex("[!-~]{32,512}")) && limit in 1..MAX_PAGE_BYTES)
    checkActive()
    val png = render()
    try {
      checkActive()
      if (png.length() !in 1L..MAX_PAGE_BYTES.toLong()) {
        throw CodedException("ERR_PAGE_SIZE", "Use a smaller scan or desktop export.", null)
      }
      val request = endpoint.resolve("/v1/recognize").toURL().openConnection() as HttpsURLConnection
      connection.set(request)
      try {
        request.requestMethod = "POST"
        request.instanceFollowRedirects = false
        request.useCaches = false
        request.connectTimeout = 15000
        request.readTimeout = 200000
        request.doOutput = true
        request.setFixedLengthStreamingMode(png.length())
        request.setRequestProperty("Authorization", "Bearer $token")
        request.setRequestProperty("Content-Type", "image/png")
        request.setRequestProperty("Accept-Encoding", "identity")
        checkActive()
        request.outputStream.use { output -> png.inputStream().use { it.copyTo(output) } }
        checkActive()
        val status = request.responseCode
        if (status != 200) throw CodedException("ERR_OMR_$status", "Recognition host rejected the page.", null)
        val type = request.contentType?.substringBefore(';')?.trim()
        if (type !in setOf("application/vnd.recordare.musicxml", "application/vnd.recordare.musicxml+xml")) {
          throw CodedException("ERR_OMR_RESPONSE", "Expected a MusicXML score.", null)
        }
        val length = request.contentLength
        if (length !in 1..limit) throw CodedException("ERR_DOCUMENT_SIZE", "Invalid score length.", null)
        if (request.inputStream.use { it.copyBounded(result, limit) } != length) {
          throw CodedException("ERR_OMR_RESPONSE", "Incomplete score.", null)
        }
        checkActive()
      } finally {
        connection.compareAndSet(request, null)
        request.disconnect()
      }
    } finally {
      png.delete()
    }
  }
}
