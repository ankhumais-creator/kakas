package id.kodok.bridge.adb

import android.content.Context
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.io.File
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.cert.Certificate
import java.security.cert.CertificateFactory
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Date

class AdbKeyManager(context: Context) {

    private val keyDir = File(context.filesDir, "adb_keys").apply { mkdirs() }
    private val privFile = File(keyDir, "adb_rsa.pk8")
    private val certFile = File(keyDir, "adb_cert.der")

    @Volatile
    private var cachedPrivateKey: PrivateKey? = null

    @Volatile
    private var cachedCertificate: Certificate? = null

    fun shortFingerprint(): String {
        val certBytes = ensureKeys().second.encoded
        val digest = MessageDigest.getInstance("SHA-256").digest(certBytes)
        return "%02x%02x".format(digest[0].toInt() and 0xff, digest[1].toInt() and 0xff)
    }

    @Synchronized
    fun ensureKeys(): Pair<PrivateKey, Certificate> {
        val pk = cachedPrivateKey
        val cert = cachedCertificate
        if (pk != null && cert != null) return pk to cert

        if (privFile.exists() && certFile.exists()) {
            try {
                val loadedPk = KeyFactory.getInstance("RSA")
                    .generatePrivate(PKCS8EncodedKeySpec(privFile.readBytes()))
                val loadedCert = certFile.inputStream().use { stream ->
                    CertificateFactory.getInstance("X.509").generateCertificate(stream)
                }
                cachedPrivateKey = loadedPk
                cachedCertificate = loadedCert
                return loadedPk to loadedCert
            } catch (_: Exception) {
                privFile.delete()
                certFile.delete()
            }
        }

        val kpg = KeyPairGenerator.getInstance("RSA")
        kpg.initialize(2048, SecureRandom())
        val pair = kpg.generateKeyPair()

        val now = System.currentTimeMillis()
        val notBefore = Date(now - 86_400_000L)
        val notAfter = Date(now + 10L * 365L * 86_400_000L)
        val subject = X500Name("CN=Kodok-Bridge")
        val serial = BigInteger(64, SecureRandom()).abs().max(BigInteger.ONE)

        val certBuilder = JcaX509v3CertificateBuilder(
            subject,
            serial,
            notBefore,
            notAfter,
            subject,
            pair.public,
        )
        val signer = JcaContentSignerBuilder("SHA256withRSA").build(pair.private)
        val holder = certBuilder.build(signer)
        val x509 = JcaX509CertificateConverter().getCertificate(holder)

        writeAtomically(privFile, pair.private.encoded, ownerOnly = true)
        writeAtomically(certFile, x509.encoded, ownerOnly = false)

        cachedPrivateKey = pair.private
        cachedCertificate = x509
        return pair.private to x509
    }

    private fun writeAtomically(target: File, bytes: ByteArray, ownerOnly: Boolean) {
        val tmp = File(keyDir, "${target.name}.tmp")
        try {
            tmp.writeBytes(bytes)
            if (ownerOnly) {
                tmp.setReadable(false, false)
                tmp.setReadable(true, true)
                tmp.setWritable(false, false)
                tmp.setWritable(true, true)
            }
            if (!tmp.renameTo(target)) {
                target.writeBytes(bytes)
                if (ownerOnly) {
                    target.setReadable(false, false)
                    target.setReadable(true, true)
                    target.setWritable(false, false)
                    target.setWritable(true, true)
                }
            }
        } finally {
            if (tmp.exists()) tmp.delete()
        }
    }
}
