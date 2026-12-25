package id.kodok.bridge.terminal

/** Bagian murni (tanpa Android) dari tab Terminal. */
object TerminalLogic {

    private val SETTING_WRITE = Regex(
        """\bsettings[ \t]+(?:--user[ \t]+\S+[ \t]+)?(?:put|delete)[ \t]+(system|secure|global)[ \t]+([A-Za-z0-9_.-]+)""",
    )

    private const val MAX_CANDIDATES = 50
    private val SHELL_BUILTINS =
        listOf("cd", "export", "for", "if", "while", "kill", "echo", "pwd", "set", "unset", "alias", "type")

    /** Kutip tunggal shell: isinya (spasi, kutip, `$`, bintang) dibaca apa adanya. */
    fun quote(s: String): String = "'" + s.replace("'", "'\\''") + "'"

    private fun wantsCommand(word: String, command: Boolean) = command && '/' !in word

    /** Bagian folder dari [word], termasuk `/` terakhir. */
    private fun dirOf(word: String) = word.substring(0, word.lastIndexOf('/') + 1)

    /** Perintah shell yang mencetak bahan calon Tab; [completionCandidates] yang menyaringnya. */
    fun completionScript(word: String, cwd: String, command: Boolean): String {
        if (wantsCommand(word, command)) return "IFS=:; for d in \$PATH; do ls -1 \"\$d\"; done 2>/dev/null"
        val dir = dirOf(word)
        val name = word.substring(dir.length)
        val prefix = if (name.isEmpty()) "" else quote(name)
        val enter = "cd -- ${quote(cwd)}" + if (dir.isEmpty()) "" else " && cd -- ${quote(dir)}"
        // `print` bawaan mksh: `printf` program luar, kelewat lambat buat folder besar.
        val files = "{ $enter && for f in $prefix*; do [ -e \"\$f\" ] || continue; " +
            "if [ -d \"\$f\" ]; then print -r -- \"\$f/\"; else print -r -- \"\$f\"; fi; done; } 2>/dev/null"
        return if (dir.isEmpty() && '.' in word) "$files; pm list packages 2>/dev/null" else files
    }

    /** Calon pengganti [word] dari keluaran [completionScript]: urut, unik, maksimal 50. */
    fun completionCandidates(output: String, word: String, command: Boolean): List<String> {
        val lines = output.split('\n').map { it.removeSuffix("\r") }.filter { it.isNotEmpty() }
        val all = if (wantsCommand(word, command)) {
            lines + SHELL_BUILTINS
        } else {
            val dir = dirOf(word)
            lines.mapNotNull { line ->
                when {
                    line.startsWith("package:") -> line.removePrefix("package:")
                    line == "./" || line == "../" -> null
                    else -> dir + line
                }
            }
        }
        return all.filter { it.startsWith(word) }.distinct().sorted().take(MAX_CANDIDATES)
    }

    /** Semua (namespace, key) yang diubah `settings put|delete` di [input], tanpa duplikat. */
    fun settingTargets(input: String): List<Pair<String, String>> =
        SETTING_WRITE.findAll(input)
            .map { it.groupValues[1] to it.groupValues[2] }
            .distinct()
            .toList()

    /** Baris pertama ke shell: matikan gema & pengeditan baris, pasang prompt penanda `@@KKS:kode:cwd@@`. */
    fun initLine(cols: Int): String =
        "stty -echo cols ${cols.coerceIn(20, 400)}; set +o emacs +o vi; PS1='@@KKS:\$?:\$PWD@@'; PS2=\n"
}
