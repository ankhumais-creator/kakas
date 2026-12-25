package id.kodok.bridge

import org.junit.Assert.assertEquals
import org.junit.Test

class BahasaTest {

    @Test
    fun otomatisInggris_bahasaIndonesiaAtauZonaIndonesiaTetapIndonesia() {
        assertEquals(true, Bahasa.otomatisInggris(listOf("en"), "America/New_York"))
        assertEquals(false, Bahasa.otomatisInggris(listOf("en"), "Asia/Jakarta"))
        assertEquals(false, Bahasa.otomatisInggris(listOf("id"), "Europe/London"))
        assertEquals(true, Bahasa.otomatisInggris(listOf("ms"), "Asia/Kuala_Lumpur"))
    }
}
