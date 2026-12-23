package id.kodok.bridge.adb

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import androidx.annotation.RequiresApi
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executor
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.ThreadFactory
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class LocalAdbMdns(
    context: Context,
    serviceType: String,
    private val onTrace: (String) -> Unit = {},
    /** Dipanggil untuk SEMUA layanan yang ter-resolve (juga milik HP lain), sebelum filter lokal. */
    private val onAnyResolved: ((serviceName: String, hosts: List<String>, port: Int, isLocal: Boolean) -> Unit)? = null,
    private val onPortChanged: (host: String?, port: Int) -> Unit,
) {
    private val nsdManager = context.getSystemService(Context.NSD_SERVICE) as NsdManager
    private val fullServiceType = normalizeServiceType(serviceType)
    private val callbackExecutor: Executor = createNonThrowingExecutor(sharedExecutor)

    private val lock = Any()
    @Volatile
    private var running = false
    @Volatile
    private var registered = false
    @Volatile
    private var activeServiceName: String? = null

    private val serviceCallbacks = ConcurrentHashMap<String, NsdManager.ServiceInfoCallback>()
    private val legacyQueue = ArrayDeque<NsdServiceInfo>()
    private val pendingRetries = mutableListOf<ScheduledFuture<*>>()
    private var legacyResolving = false

    private val discoveryListener = object : NsdManager.DiscoveryListener {
        override fun onDiscoveryStarted(regType: String) {
            val shouldStopImmediately = synchronized(lock) {
                if (!running) {
                    registered = false
                    true
                } else {
                    registered = true
                    false
                }
            }
            if (shouldStopImmediately) {
                runCatching { nsdManager.stopServiceDiscovery(this) }
            }
        }

        override fun onDiscoveryStopped(serviceType: String) {
            synchronized(lock) {
                registered = false
            }
        }

        override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
            synchronized(lock) {
                registered = false
            }
            onTrace("mDNS start fail ($fullServiceType): err=$errorCode")
        }

        override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {
            synchronized(lock) {
                registered = false
            }
        }

        override fun onServiceFound(serviceInfo: NsdServiceInfo) {
            if (!running) return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                registerApi34Callback(serviceInfo)
            } else {
                enqueueLegacyResolve(serviceInfo)
            }
        }

        override fun onServiceLost(serviceInfo: NsdServiceInfo) {
            val lostName = serviceInfo.serviceName ?: return
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                serviceCallbacks.remove(lostName)?.let { cb ->
                    runCatching { nsdManager.unregisterServiceInfoCallback(cb) }
                }
            }
            if (lostName == activeServiceName) {
                activeServiceName = null
                onPortChanged(null, -1)
            }
        }
    }

    fun start() {
        synchronized(lock) {
            if (running) return
            running = true
        }
        runCatching {
            nsdManager.discoverServices(
                fullServiceType,
                NsdManager.PROTOCOL_DNS_SD,
                discoveryListener,
            )
        }.onFailure { err ->
            onTrace("mDNS discoverServices err: ${err.message}")
        }
    }

    fun stop() {
        val shouldStopDiscovery: Boolean
        val retriesToCancel: List<ScheduledFuture<*>>
        synchronized(lock) {
            if (!running && !registered && serviceCallbacks.isEmpty() && pendingRetries.isEmpty()) return
            running = false
            shouldStopDiscovery = registered
            registered = false
            legacyQueue.clear()
            legacyResolving = false
            retriesToCancel = pendingRetries.toList()
            pendingRetries.clear()
        }
        for (future in retriesToCancel) {
            runCatching { future.cancel(false) }
        }
        if (shouldStopDiscovery) {
            runCatching { nsdManager.stopServiceDiscovery(discoveryListener) }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            val callbacks = serviceCallbacks.entries.toList()
            for ((name, cb) in callbacks) {
                serviceCallbacks.remove(name, cb)
                runCatching { nsdManager.unregisterServiceInfoCallback(cb) }
            }
        }
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun registerApi34Callback(serviceInfo: NsdServiceInfo) {
        val name = serviceInfo.serviceName ?: return
        lateinit var callback: NsdManager.ServiceInfoCallback
        callback = object : NsdManager.ServiceInfoCallback {
            override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {
                serviceCallbacks.remove(name, this)
                onTrace("mDNS info reg fail $name: err=$errorCode")
            }

            override fun onServiceUpdated(updated: NsdServiceInfo) {
                if (!running) return
                val hosts = updated.hostAddresses.mapNotNull { it.hostAddress }
                evaluateResolvedService(updated.serviceName ?: name, hosts, updated.port)
            }

            override fun onServiceLost() {
                if (name == activeServiceName) {
                    activeServiceName = null
                    onPortChanged(null, -1)
                }
            }

            override fun onServiceInfoCallbackUnregistered() {
                serviceCallbacks.remove(name, this)
            }
        }

        val inserted = synchronized(lock) {
            if (!running || serviceCallbacks.containsKey(name)) {
                false
            } else {
                serviceCallbacks.putIfAbsent(name, callback) == null
            }
        }
        if (!inserted) return

        val regResult = runCatching {
            nsdManager.registerServiceInfoCallback(serviceInfo, callbackExecutor, callback)
        }
        if (regResult.isFailure) {
            serviceCallbacks.remove(name, callback)
            onTrace("mDNS reg callback err $name: ${regResult.exceptionOrNull()?.message}")
            return
        }

        val stoppedDuringRegister = synchronized(lock) { !running }
        if (stoppedDuringRegister) {
            serviceCallbacks.remove(name, callback)
            runCatching { nsdManager.unregisterServiceInfoCallback(callback) }
        }
    }

    private fun enqueueLegacyResolve(serviceInfo: NsdServiceInfo) {
        val toResolve: NsdServiceInfo? = synchronized(lock) {
            if (!running) return
            legacyQueue.addLast(serviceInfo)
            if (legacyResolving) {
                null
            } else {
                legacyResolving = true
                legacyQueue.removeFirstOrNull()
            }
        }
        if (toResolve != null) {
            resolveLegacyWithRetry(toResolve, retriesLeft = 3)
        }
    }

    @Suppress("DEPRECATION")
    private fun resolveLegacyWithRetry(serviceInfo: NsdServiceInfo, retriesLeft: Int) {
        if (!running) {
            synchronized(lock) { legacyResolving = false }
            return
        }
        nsdManager.resolveService(
            serviceInfo,
            object : NsdManager.ResolveListener {
                override fun onResolveFailed(failedInfo: NsdServiceInfo, errorCode: Int) {
                    if (running && errorCode == NsdManager.FAILURE_ALREADY_ACTIVE && retriesLeft > 0) {
                        val future = runCatching {
                            sharedExecutor.schedule(
                                { resolveLegacyWithRetry(failedInfo, retriesLeft - 1) },
                                150,
                                TimeUnit.MILLISECONDS,
                            )
                        }.getOrNull()
                        if (future != null) {
                            val cancelled = synchronized(lock) {
                                if (running) {
                                    pendingRetries.removeAll { it.isDone || it.isCancelled }
                                    pendingRetries.add(future)
                                    false
                                } else {
                                    true
                                }
                            }
                            if (cancelled) {
                                runCatching { future.cancel(false) }
                            } else {
                                return
                            }
                        }
                    }
                    onTrace("mDNS resolve fail ${failedInfo.serviceName}: err=$errorCode")
                    drainNextLegacy()
                }

                override fun onServiceResolved(resolved: NsdServiceInfo) {
                    if (running) {
                        val hosts = listOfNotNull(resolved.host?.hostAddress)
                        evaluateResolvedService(resolved.serviceName ?: "", hosts, resolved.port)
                    }
                    drainNextLegacy()
                }
            },
        )
    }

    private fun drainNextLegacy() {
        val next: NsdServiceInfo? = synchronized(lock) {
            if (!running || legacyQueue.isEmpty()) {
                legacyResolving = false
                null
            } else {
                legacyQueue.removeFirstOrNull()
            }
        }
        if (next != null) {
            resolveLegacyWithRetry(next, retriesLeft = 3)
        }
    }

    private fun evaluateResolvedService(serviceName: String, hosts: List<String>, port: Int) {
        val localIps = getLocalInterfaceIps()
        val matchedHost = PairingLogic.pickMatchingLocalHost(hosts, localIps)
        onAnyResolved?.let { cb ->
            runCatching { cb(serviceName, hosts, port, matchedHost != null) }
        }
        if (matchedHost == null) {
            onTrace("mDNS skip remote $serviceName (${hosts.firstOrNull() ?: "?"}:$port)")
            return
        }
        if (port !in 1..65535) return

        if (isLocalPortBound(PairingLogic.LOOPBACK_HOST, port) || isLocalPortBound(matchedHost, port)) {
            activeServiceName = serviceName
            onTrace("mDNS local $serviceName ($matchedHost:$port)")
            onPortChanged(matchedHost, port)
        }
    }

    private fun getLocalInterfaceIps(): Set<String> {
        val result = HashSet<String>()
        runCatching {
            val ifaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching
            while (ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    addrs.nextElement().hostAddress?.let { result.add(it) }
                }
            }
        }
        return result
    }

    private fun isLocalPortBound(host: String, port: Int): Boolean {
        return try {
            ServerSocket().use { sock ->
                sock.reuseAddress = false
                sock.bind(InetSocketAddress(InetAddress.getByName(host), port), 1)
            }
            false
        } catch (_: java.net.BindException) {
            true
        } catch (_: Exception) {
            false
        }
    }

    companion object {
        private val threadIndex = AtomicInteger(1)
        private val sharedExecutor = ScheduledThreadPoolExecutor(
            2,
            ThreadFactory { r ->
                Thread(r, "kodok-mdns-${threadIndex.getAndIncrement()}").apply {
                    isDaemon = true
                }
            },
            ThreadPoolExecutor.DiscardPolicy(),
        ).apply {
            removeOnCancelPolicy = true
        }

        internal fun createNonThrowingExecutor(delegate: Executor): Executor = Executor { command ->
            try {
                delegate.execute {
                    try {
                        command.run()
                    } catch (_: Throwable) {
                        // Guard NSD callbacks against throwing uncaught exceptions
                    }
                }
            } catch (_: Throwable) {
                // Never propagate RejectedExecutionException back to ConnectivityThread
            }
        }

        fun normalizeServiceType(raw: String): String {
            val trimmed = raw.trim().trimEnd('.')
            return if (trimmed.startsWith("_")) trimmed else "_$trimmed._tcp"
        }
    }
}
