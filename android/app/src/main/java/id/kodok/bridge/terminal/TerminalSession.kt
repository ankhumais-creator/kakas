package id.kodok.bridge.terminal

import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.t
import io.github.muntashirakon.adb.AdbStream
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.IOException
import java.io.InputStreamReader
import java.util.concurrent.atomic.AtomicBoolean

/** Satu sesi shell interaktif di atas satu [AdbStream]. Isi masukan/keluaran tidak pernah ditulis ke log. */
class TerminalSession(
    val id: String,
    val targetId: String,
    private val stream: AdbStream,
    scope: CoroutineScope,
    onOutput: (String) -> Unit,
    onExit: () -> Unit,
) {
    private val pending = StringBuilder()
    private val closed = AtomicBoolean(false)

    @Volatile
    private var ended = false

    init {
        scope.launch(Dispatchers.IO) {
            try {
                // Reader menahan potongan karakter multi-byte sampai utuh.
                val reader = InputStreamReader(stream.openInputStream(), Charsets.UTF_8)
                val chars = CharArray(4096)
                while (true) {
                    val n = reader.read(chars)
                    if (n < 0) break
                    synchronized(pending) {
                        pending.append(chars, 0, n)
                        if (pending.length > MAX_PENDING) pending.delete(0, pending.length - MAX_PENDING)
                    }
                }
            } catch (_: Exception) {
                // stream ditutup atau koneksi putus
            } finally {
                ended = true
            }
        }
        scope.launch {
            do {
                delay(SEND_INTERVAL_MS)
                val last = ended // dibaca sebelum menguras, supaya sisa terakhir ikut terkirim
                val chunk = synchronized(pending) { pending.toString().also { pending.setLength(0) } }
                if (chunk.isNotEmpty()) onOutput(chunk)
            } while (!last)
            onExit()
        }
    }

    suspend fun write(data: String) = withContext(Dispatchers.IO) {
        try {
            val out = stream.openOutputStream()
            out.write(data.toByteArray(Charsets.UTF_8))
            out.flush()
        } catch (e: IOException) {
            throw IllegalStateException(MSG_CLOSED, e)
        }
    }

    fun close() {
        if (closed.compareAndSet(false, true)) {
            KodokAdbManager.closeAsync { stream.close() }
        }
    }

    companion object {
        val MSG_CLOSED get() = t("Sesi terminal sudah ditutup.", "The terminal session has closed.")
        private const val MAX_PENDING = 200_000
        private const val SEND_INTERVAL_MS = 60L
    }
}
