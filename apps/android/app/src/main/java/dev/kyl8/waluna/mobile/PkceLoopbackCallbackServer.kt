package dev.kyl8.waluna.mobile

import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.net.URI
import java.util.concurrent.atomic.AtomicBoolean

/**
 * RFC 8252 loopback HTTP callback listener for Supabase PKCE OAuth on Android.
 *
 * Binds only to loopback traffic on the manifest's `redirectUrl` port (e.g. `localhost:3000`),
 * allowing real Chrome Custom Tabs to complete Discord OAuth natively (no WebView black screen)
 * and deliver `?code=...` directly back to the app.
 */
internal class PkceLoopbackCallbackServer private constructor(
    private val serverSocket: ServerSocket,
    private val redirectUrl: String,
    private val expectedPath: String,
    private val deepLinkReturnUrl: String,
    private val onCallback: (SupabasePkceCallbackMatch) -> Unit,
) {
    val boundPort: Int = serverSocket.localPort
    private val closed = AtomicBoolean(false)
    private var workerThread: Thread? = null

    fun start() {
        val thread = Thread({ serveLoop() }, "waluna-pkce-loopback-$boundPort").apply {
            isDaemon = true
        }
        workerThread = thread
        thread.start()
    }

    fun close() {
        if (!closed.compareAndSet(false, true)) return
        runCatching { serverSocket.close() }
        workerThread?.interrupt()
        workerThread = null
    }

    private fun serveLoop() {
        while (!closed.get()) {
            val client = try {
                serverSocket.accept()
            } catch (_: SocketException) {
                break
            } catch (_: Throwable) {
                if (closed.get()) break else continue
            }
            val shouldStop = runCatching { handleClient(client) }.getOrDefault(false)
            if (shouldStop) {
                close()
                break
            }
        }
    }

    private fun handleClient(client: Socket): Boolean {
        client.use { socket ->
            // Strictly reject any non-loopback peer (accepts IPv4 127.0.0.1 and IPv6 ::1).
            if (!socket.inetAddress.isLoopbackAddress) {
                return false
            }
            socket.soTimeout = 5_000
            val reader = BufferedReader(InputStreamReader(socket.getInputStream(), Charsets.UTF_8))
            val requestLine = reader.readLine() ?: return false
            // Drain remaining HTTP headers cleanly before writing response.
            while (true) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) break
            }

            val parts = requestLine.split(' ')
            if (parts.size < 2) {
                writeResponse(socket, "400 Bad Request", "text/plain; charset=utf-8", "Bad Request")
                return false
            }
            val target = parts[1]
            val targetPath = target.substringBefore('?')

            if (targetPath == "/favicon.ico") {
                writeNoContent(socket)
                return false
            }

            if (targetPath != expectedPath) {
                writeResponse(socket, "404 Not Found", "text/plain; charset=utf-8", "Not Found")
                return false
            }

            val expectedUri = URI(redirectUrl)
            val scheme = expectedUri.scheme ?: "http"
            val host = expectedUri.host ?: "localhost"
            val reconstructed = "$scheme://$host:$boundPort$target"
            val matched = SupabasePkceFlow.matchCallback(redirectUrl, reconstructed)

            if (matched != null && (!matched.code.isNullOrBlank() || !matched.error.isNullOrBlank() || !matched.accessToken.isNullOrBlank())) {
                val isError = !matched.error.isNullOrBlank()
                writeResponse(
                    socket,
                    "200 OK",
                    "text/html; charset=utf-8",
                    buildReturnHtml(
                        returnUrl = "$deepLinkReturnUrl?pkce_done=1",
                        heading = if (isError) "Autorização cancelada" else "Login concluído",
                        body = if (isError) {
                            "Volte ao Waluna para tentar novamente."
                        } else {
                            "Voltando automaticamente para o Waluna..."
                        },
                        forwardFragment = false,
                    ),
                )
                onCallback(matched)
                return true
            }

            // If query had no code (e.g. implicit #access_token fragment not sent over HTTP),
            // forward the fragment from the browser directly into waluna:// deep-link.
            writeResponse(
                socket,
                "200 OK",
                "text/html; charset=utf-8",
                buildReturnHtml(
                    returnUrl = deepLinkReturnUrl,
                    heading = "Concluindo login",
                    body = "Redirecionando de volta para o Waluna...",
                    forwardFragment = true,
                ),
            )
            return false
        }
    }

    private fun writeNoContent(socket: Socket) {
        val raw = "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n"
        socket.getOutputStream().apply {
            write(raw.toByteArray(Charsets.US_ASCII))
            flush()
        }
    }

    private fun writeResponse(socket: Socket, status: String, contentType: String, body: String) {
        val bytes = body.toByteArray(Charsets.UTF_8)
        val headers = buildString {
            append("HTTP/1.1 ").append(status).append("\r\n")
            append("Content-Type: ").append(contentType).append("\r\n")
            append("Content-Length: ").append(bytes.size).append("\r\n")
            append("Cache-Control: no-store\r\n")
            append("Connection: close\r\n\r\n")
        }
        socket.getOutputStream().apply {
            write(headers.toByteArray(Charsets.US_ASCII))
            write(bytes)
            flush()
        }
    }

    private fun buildReturnHtml(
        returnUrl: String,
        heading: String,
        body: String,
        forwardFragment: Boolean,
    ): String {
        val scriptTarget = if (forwardFragment) {
            "var target = '$returnUrl' + (window.location.hash || '?pkce_done=1');"
        } else {
            "var target = '$returnUrl';"
        }
        return """<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Waluna</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:24px;box-sizing:border-box}
  .card{width:100%;max-width:340px;background:#121216;border-radius:20px;padding:28px 22px;text-align:center}
  h1{margin:0 0 8px;font-size:18px;font-weight:600}
  p{margin:0 0 20px;font-size:14px;color:#a1a1aa;line-height:1.45}
  a{display:inline-block;background:#f4f4f5;color:#09090b;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:999px}
</style>
</head>
<body>
  <div class="card">
    <h1>$heading</h1>
    <p>$body</p>
    <a id="back" href="$returnUrl">Voltar para o Waluna</a>
  </div>
  <script>
    (function(){
      $scriptTarget
      var link = document.getElementById('back');
      if (link) link.href = target;
      setTimeout(function(){ window.location.replace(target); }, 120);
    })();
  </script>
</body>
</html>"""
    }

    companion object {
        fun tryStart(
            redirectUrl: String,
            deepLinkReturnUrl: String,
            onCallback: (SupabasePkceCallbackMatch) -> Unit,
            overridePort: Int? = null,
        ): PkceLoopbackCallbackServer? {
            val uri = runCatching { URI(redirectUrl) }.getOrNull() ?: return null
            if (!uri.scheme.equals("http", ignoreCase = true)) return null
            val host = uri.host?.lowercase() ?: return null
            if (host !in setOf("localhost", "127.0.0.1", "[::1]")) return null
            val port = overridePort ?: uri.port
            if (port != 0 && port !in 1024..65535) return null
            val path = uri.path?.takeIf(String::isNotBlank) ?: "/"

            val socket = runCatching {
                ServerSocket().apply {
                    reuseAddress = true
                    bind(InetSocketAddress(port), 10)
                }
            }.getOrNull() ?: return null

            val effectiveRedirectUrl = if (overridePort != null && socket.localPort != uri.port) {
                "http://$host:${socket.localPort}$path"
            } else {
                redirectUrl
            }

            return PkceLoopbackCallbackServer(
                serverSocket = socket,
                redirectUrl = effectiveRedirectUrl,
                expectedPath = path,
                deepLinkReturnUrl = deepLinkReturnUrl,
                onCallback = onCallback,
            ).also { it.start() }
        }
    }
}
