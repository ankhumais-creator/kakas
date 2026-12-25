package id.kodok.bridge

import id.kodok.bridge.terminal.TerminalLogic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TerminalLogicTest {

    @Test
    fun settingTargets_putDeleteAndUser() {
        assertEquals(
            listOf("system" to "font_scale"),
            TerminalLogic.settingTargets("settings put system font_scale 1.3"),
        )
        assertEquals(
            listOf("secure" to "icon_blacklist"),
            TerminalLogic.settingTargets("settings delete secure icon_blacklist"),
        )
        assertEquals(
            listOf("global" to "mobile_data_always_on"),
            TerminalLogic.settingTargets("settings --user 0 put global mobile_data_always_on 0"),
        )
    }

    @Test
    fun settingTargets_manyAtOnceWithoutDuplicates() {
        val input = "settings put secure a.b-c 1; settings put secure d 2 && cmd settings put global e 3\n" +
            "settings delete secure a.b-c"
        assertEquals(
            listOf("secure" to "a.b-c", "secure" to "d", "global" to "e"),
            TerminalLogic.settingTargets(input),
        )
    }

    @Test
    fun settingTargets_ignoresOtherText() {
        assertEquals(emptyList<Pair<String, String>>(), TerminalLogic.settingTargets("pm list packages -d"))
        assertEquals(emptyList<Pair<String, String>>(), TerminalLogic.settingTargets("settings get system font_scale"))
        assertEquals(emptyList<Pair<String, String>>(), TerminalLogic.settingTargets("settings put foo bar 1"))
    }

    @Test
    fun quote_keepsShellCharactersLiteral() {
        assertEquals("'a b'", TerminalLogic.quote("a b"))
        assertEquals("""'it'\''s "x" ${'$'}HOME *'""", TerminalLogic.quote("""it's "x" ${'$'}HOME *"""))
    }

    @Test
    fun completionScript_picksCommandOrFileMode() {
        val commands = TerminalLogic.completionScript("se", "/sdcard", command = true)
        assertTrue(commands.contains("for d in \$PATH"))

        val files = TerminalLogic.completionScript("Folder Ku/it's", "/sdcard/a b", command = false)
        assertTrue(files.contains("cd -- '/sdcard/a b' && cd -- 'Folder Ku/' && for f in 'it'\\''s'*; do"))
        assertFalse(files.contains("pm list packages"))

        // Kata perintah yang berisi `/` diperlakukan sebagai berkas; titik tanpa `/` juga mencari paket.
        assertTrue(TerminalLogic.completionScript("./a", "/", command = true).contains("cd -- './'"))
        assertTrue(TerminalLogic.completionScript("com.mi", "/", command = false).endsWith("pm list packages 2>/dev/null"))
        assertTrue(TerminalLogic.completionScript("", "/", command = false).contains("for f in *; do"))
    }

    @Test
    fun completionCandidates_commandsIncludeBuiltins() {
        assertEquals(
            listOf("echo", "egrep", "env", "export"),
            TerminalLogic.completionCandidates("env\negrep\nls\negrep\n", "e", command = true),
        )
    }

    @Test
    fun completionCandidates_filesPackagesAndLimit() {
        assertEquals(
            listOf("dir/a b.txt", "dir/a/"),
            TerminalLogic.completionCandidates("a/\r\na b.txt\nz\n", "dir/a", command = false),
        )
        assertEquals(
            listOf("com.mi.log", "com.miui.analytics"),
            TerminalLogic.completionCandidates(
                "com.mi.log\npackage:com.miui.analytics\npackage:com.android.shell",
                "com.mi",
                command = false,
            ),
        )
        assertEquals(listOf(".config/"), TerminalLogic.completionCandidates("./\n../\n.config/", ".", command = false))
        val many = (1..80).joinToString("\n") { "f%03d".format(it) }
        val result = TerminalLogic.completionCandidates(many, "f", command = false)
        assertEquals(50, result.size)
        assertEquals("f001", result.first())
    }

    @Test
    fun initLine_keepsShellVariablesLiteralAndClampsCols() {
        val line = TerminalLogic.initLine(48)
        assertTrue(line.startsWith("stty -echo cols 48;"))
        assertTrue(line.contains("PS1='@@KKS:\$?:\$PWD@@'"))
        assertTrue(line.endsWith("PS2=\n"))
        assertTrue(TerminalLogic.initLine(1).contains("cols 20;"))
        assertTrue(TerminalLogic.initLine(9999).contains("cols 400;"))
    }
}
