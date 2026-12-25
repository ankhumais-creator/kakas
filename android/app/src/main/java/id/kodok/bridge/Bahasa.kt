package id.kodok.bridge

import android.content.Context
import android.content.res.Resources
import java.util.Locale
import java.util.TimeZone

/** Bahasa aplikasi: pilihan pengguna, atau otomatis dari bahasa HP dan zona waktunya. */
object Bahasa {
    private const val PREFS = "bahasa"
    private const val KUNCI = "pilihan"
    private val ZONA_INDONESIA =
        setOf("Asia/Jakarta", "Asia/Pontianak", "Asia/Makassar", "Asia/Ujung_Pandang", "Asia/Jayapura")

    @Volatile
    var inggris = false
        private set

    /** auto, id, atau en. */
    @Volatile
    var pilihan = "auto"
        private set

    val kode: String get() = if (inggris) "en" else "id"

    /** Untuk format tanggal dan angka yang dibaca pengguna. */
    val lokal: Locale get() = if (inggris) Locale.US else Locale.forLanguageTag("id-ID")

    fun muat(context: Context) =
        terapkan(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KUNCI, null) ?: "auto")

    fun simpan(context: Context, baru: String) {
        require(baru in setOf("auto", "id", "en")) { "Unknown language: $baru" }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KUNCI, baru).apply()
        terapkan(baru)
    }

    private fun terapkan(baru: String) {
        pilihan = baru
        inggris = when (baru) {
            "id" -> false
            "en" -> true
            else -> {
                val daftar = Resources.getSystem().configuration.locales
                otomatisInggris((0 until daftar.size()).map { daftar[it].language }, TimeZone.getDefault().id)
            }
        }
    }

    internal fun otomatisInggris(bahasaHp: List<String>, zona: String): Boolean =
        bahasaHp.none { it == "id" || it == "in" } && zona !in ZONA_INDONESIA
}

/** Teks dua bahasa: t("Simpan", "Save"). Dipanggil saat dipakai, jangan disimpan di const atau val tingkat objek. */
fun t(id: String, en: String): String = if (Bahasa.inggris) en else id
