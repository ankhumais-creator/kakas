package id.kodok.bridge

import id.kodok.bridge.adb.LocalAdbMdns
import id.kodok.bridge.adb.PairingLogic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

class PairingLogicTest {

    @Test
    fun sanitizePairingCode_stripsSpacesAndDashes() {
        assertEquals("123456", PairingLogic.sanitizePairingCode("123 456"))
        assertEquals("654321", PairingLogic.sanitizePairingCode(" 654-321 \n"))
    }

    @Test
    fun resolveEffectivePort_prefersLiveMdnsPortOverStaleIntentPort() {
        assertEquals(41234, PairingLogic.resolveEffectivePort(41234, 38000))
        assertEquals(38000, PairingLogic.resolveEffectivePort(-1, 38000))
        assertEquals(-1, PairingLogic.resolveEffectivePort(-1, 0))
        assertEquals(-1, PairingLogic.resolveEffectivePort(70000, -1))
    }

    @Test
    fun buildHostCandidates_ordersLoopbackStripsZoneAndDeduplicates() {
        assertEquals(
            listOf("127.0.0.1", "192.168.101.7"),
            PairingLogic.buildHostCandidates("192.168.101.7", preferLoopbackFirst = true),
        )
        assertEquals(
            listOf("192.168.101.7", "127.0.0.1"),
            PairingLogic.buildHostCandidates("192.168.101.7", preferLoopbackFirst = false),
        )
        assertEquals(
            listOf("127.0.0.1"),
            PairingLogic.buildHostCandidates("127.0.0.1", preferLoopbackFirst = true),
        )
        assertEquals(
            listOf("127.0.0.1", "fe80::1"),
            PairingLogic.buildHostCandidates("fe80::1%wlan0", preferLoopbackFirst = false),
        )
    }

    @Test
    fun pickMatchingLocalHost_filtersRemoteAndPrefersIpv4() {
        val localIps = setOf("127.0.0.1", "192.168.101.15", "fe80::abcd%wlan0")

        assertNull(
            PairingLogic.pickMatchingLocalHost(
                listOf("192.168.101.2"),
                localIps,
            ),
        )
        assertEquals(
            "fe80::abcd",
            PairingLogic.pickMatchingLocalHost(
                listOf("fe80::abcd%wlan0"),
                localIps,
            ),
        )
        assertEquals(
            "192.168.101.15",
            PairingLogic.pickMatchingLocalHost(
                listOf("fe80::abcd%wlan0", "192.168.101.15"),
                localIps,
            ),
        )
    }

    @Test
    fun nonThrowingExecutor_swallowsRejectedExecutionOnTerminatedPool() {
        val pool = ScheduledThreadPoolExecutor(1)
        pool.shutdownNow()
        val safeExecutor = LocalAdbMdns.createNonThrowingExecutor(pool)

        // Must NOT throw RejectedExecutionException when NSD callback fires after pool termination
        safeExecutor.execute { }
    }

    @Test
    fun nonThrowingExecutor_swallowsCallbackExceptionsAndRunsValidWork() {
        val pool = ScheduledThreadPoolExecutor(1)
        try {
            val safeExecutor = LocalAdbMdns.createNonThrowingExecutor(pool)
            val errDone = CountDownLatch(1)
            safeExecutor.execute {
                errDone.countDown()
                throw IllegalStateException("simulated callback error")
            }
            assertTrue(errDone.await(2, TimeUnit.SECONDS))

            val okDone = CountDownLatch(1)
            safeExecutor.execute {
                okDone.countDown()
            }
            assertTrue(okDone.await(2, TimeUnit.SECONDS))
        } finally {
            pool.shutdownNow()
        }
    }

    @Test
    fun normalizeServiceType_normalizesDotAndPrefix() {
        assertEquals("_adb-tls-connect._tcp", LocalAdbMdns.normalizeServiceType("_adb-tls-connect._tcp."))
        assertEquals("_adb-tls-pairing._tcp", LocalAdbMdns.normalizeServiceType("adb-tls-pairing"))
    }
}
