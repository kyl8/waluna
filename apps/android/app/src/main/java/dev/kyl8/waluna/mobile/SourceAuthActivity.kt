package dev.kyl8.waluna.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.lifecycle.lifecycleScope
import dev.kyl8.waluna.mobile.core.design.WalunaColors
import dev.kyl8.waluna.mobile.core.design.WalunaTheme
import dev.kyl8.waluna.mobile.core.design.WalunaTypography
import dev.kyl8.waluna.mobile.core.network.WalunaApiClient
import dev.kyl8.waluna.mobile.domain.model.SourceAuthSessionRequest
import dev.kyl8.waluna.mobile.ui.components.WalunaGlyph
import dev.kyl8.waluna.mobile.ui.components.WalunaIcon
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import org.koin.android.ext.android.inject
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

class SourceAuthActivity : ComponentActivity() {
    private val api: WalunaApiClient by inject()
    private var sourceId = ""
    private var sessionSourceId = ""
    private var sourceName = "Source"
    private var startUrl = ""
    private var fallbackLoginUrl = ""
    private var mode by mutableStateOf(MODE_EXTERNAL_CALLBACK)
    private var captureHosts = emptyList<String>()
    private var cookieNamePrefixes = emptyList<String>()
    private var accessTokenParam = DEFAULT_ACCESS_TOKEN_PARAM
    private var refreshTokenParam = DEFAULT_REFRESH_TOKEN_PARAM
    private var pkceAuthorizationUrl = ""
    private var pkceTokenUrl = ""
    private var pkceRedirectUrl = ""
    private var pkceApiKey = ""
    private var switchAccount = false
    private var activePkceSession: SupabasePkceSession? = null
    private var loopbackServer: PkceLoopbackCallbackServer? = null
    private var useEmbeddedWebViewForPkce by mutableStateOf(false)
    private var pkceCompleted by mutableStateOf(false)
    private var isActivityResumed = false
    private var opening by mutableStateOf(false)
    private var pageLoading by mutableStateOf(false)
    private var saving = false
    private var lastRejectedCookie: String? = null
    private var status by mutableStateOf("Preparando o login…")
    private var authWebView: WebView? = null
    private val cookiePollHandler = Handler(Looper.getMainLooper())
    private val cookiePoll = object : Runnable {
        override fun run() {
            val view = authWebView
            val currentUrl = view?.url
            if (!currentUrl.isNullOrBlank()) {
                inspectEmbeddedSession(view, currentUrl)
            }
            if (!saving && authWebView != null) {
                cookiePollHandler.postDelayed(this, COOKIE_POLL_INTERVAL_MS)
            }
        }
    }

    private val embeddedCookieMode: Boolean
        get() = mode == MODE_EMBEDDED_COOKIE

    private val embeddedPkceMode: Boolean
        get() = mode == MODE_EMBEDDED_SUPABASE_PKCE

    private val usesEmbeddedWebView: Boolean
        get() = embeddedCookieMode || (embeddedPkceMode && useEmbeddedWebViewForPkce)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (isPkceDoneUri(intent.data)) {
            setResult(RESULT_OK)
            finish()
            return
        }
        restoreConfiguration(intent)
        if (embeddedPkceMode && activePkceSession == null) {
            activePkceSession = runCatching {
                SupabasePkceFlow.create(
                    authorizationUrl = pkceAuthorizationUrl,
                    tokenUrl = pkceTokenUrl,
                    redirectUrl = pkceRedirectUrl,
                    apiKey = pkceApiKey,
                )
            }.getOrNull()
        }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = finish()
        })
        setContent { AuthContent() }

        if (consumeCallback(intent.data)) return
        if (!configurationIsValid()) {
            status = "A source não forneceu uma configuração de login válida."
            return
        }
        rememberConfiguration()
        if (embeddedPkceMode) {
            val startedLoopback = startPkceLoopbackServer()
            if (!startedLoopback) {
                // Port unavailable: fall back seamlessly to desktop-UA embedded WebView.
                useEmbeddedWebViewForPkce = true
            } else if (savedInstanceState == null) {
                window.decorView.post { openExternalLogin() }
            }
        } else if (!usesEmbeddedWebView && savedInstanceState == null) {
            window.decorView.post { openExternalLogin() }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (isPkceDoneUri(intent.data)) {
            if (pkceCompleted) {
                setResult(RESULT_OK)
                finish()
            } else if (saving) {
                status = "Salvando a sessão no Waluna…"
            }
            return
        }
        consumeCallback(intent.data)
    }

    @Composable
    private fun AuthContent() {
        WalunaTheme {
            Column(
                Modifier.fillMaxSize()
                    .background(WalunaColors.Background)
                    .statusBarsPadding()
                    .navigationBarsPadding(),
            ) {
                AuthHeader()
                if (usesEmbeddedWebView && configurationIsValid()) {
                    EmbeddedBrowser()
                } else {
                    ExternalLoginInstructions()
                }
            }
        }
    }

    @Composable
    private fun AuthHeader() {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(44.dp).clickable { onBackPressedDispatcher.onBackPressed() },
                contentAlignment = Alignment.Center,
            ) {
                WalunaGlyph(WalunaIcon.BACK, Modifier.size(19.dp), WalunaColors.Text)
            }
            Column(Modifier.padding(horizontal = 6.dp).weight(1f)) {
                Text("Login: $sourceName", color = WalunaColors.Text, style = WalunaTypography.CardTitle)
                Text(status, color = WalunaColors.TextFaint, style = WalunaTypography.Meta, maxLines = 2)
            }
            if (pageLoading || saving) {
                CircularProgressIndicator(
                    Modifier.size(20.dp),
                    color = WalunaColors.Text,
                    strokeWidth = 2.dp,
                )
                Spacer(Modifier.size(12.dp))
            }
        }
    }

    @Composable
    private fun EmbeddedBrowser() {
        AndroidView(
            modifier = Modifier.fillMaxSize().background(WalunaColors.Background),
            factory = { context ->
                WebView(context).also { view ->
                    initializeEmbeddedBrowser(view)
                }
            },
        )
    }

    @Composable
    private fun ExternalLoginInstructions() {
        Column(
            Modifier.fillMaxSize().padding(horizontal = 28.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Text(
                "Entre na sua conta",
                color = WalunaColors.Text,
                style = WalunaTypography.Title,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.size(10.dp))
            Text(
                status,
                color = WalunaColors.TextMuted,
                style = WalunaTypography.Body,
                textAlign = TextAlign.Center,
                modifier = Modifier.widthIn(max = 360.dp),
            )
            Spacer(Modifier.size(24.dp))
            Box(
                Modifier.background(WalunaColors.Text, RoundedCornerShape(14.dp))
                    .clickable(enabled = !opening, onClick = ::openExternalLogin)
                    .padding(horizontal = 22.dp, vertical = 13.dp),
                contentAlignment = Alignment.Center,
            ) {
                if (opening) {
                    CircularProgressIndicator(
                        Modifier.size(20.dp),
                        color = WalunaColors.Background,
                        strokeWidth = 2.dp,
                    )
                } else {
                    Text("Abrir login", color = WalunaColors.Background, style = WalunaTypography.CardTitle)
                }
            }
            if (embeddedPkceMode || fallbackLoginUrl.isNotBlank()) {
                Spacer(Modifier.size(12.dp))
                Box(
                    Modifier
                        .background(WalunaColors.SurfaceRaised, RoundedCornerShape(14.dp))
                        .clickable(enabled = !saving) {
                            if (embeddedPkceMode) {
                                loopbackServer?.close()
                                loopbackServer = null
                                useEmbeddedWebViewForPkce = true
                            } else {
                                startUrl = fallbackLoginUrl
                                mode = MODE_EMBEDDED_COOKIE
                            }
                            opening = false
                        }
                        .padding(horizontal = 18.dp, vertical = 11.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        "Usar navegador interno",
                        color = WalunaColors.TextSecondary,
                        style = WalunaTypography.Meta,
                    )
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun initializeEmbeddedBrowser(view: WebView) {
        authWebView = view
        status = "Carregando a página segura da source…"
        pageLoading = true
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        view.setBackgroundColor(Color.rgb(9, 9, 11))
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            useWideViewPort = true
            loadWithOverviewMode = true
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            loadsImagesAutomatically = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            userAgentString = if (embeddedPkceMode) {
                // Desktop Chrome UA prevents Discord OAuth from stalling on mobile app-handoff screen inside WebView.
                DESKTOP_CHROME_UA
            } else {
                userAgentString
                    .replace("; wv", "")
                    .replace("Version/4.0 ", "")
            }
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(view, true)
        }
        view.webChromeClient = WebChromeClient()
        view.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                if (tryInterceptPkceCallback(view, url)) return
                pageLoading = true
                if (!saving) status = "Abrindo login de $sourceName…"
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (tryInterceptPkceCallback(view, url)) return
                pageLoading = false
                if (!saving) {
                    status = "Conclua o login; o Waluna salvará a sessão automaticamente."
                }
                if (embeddedCookieMode) {
                    inspectEmbeddedSession(view, url)
                }
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                if (request.isForMainFrame && tryInterceptPkceCallback(view, request.url.toString())) {
                    return
                }
                super.onReceivedError(view, request, error)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                val urlStr = uri.toString()
                if (tryInterceptPkceCallback(view, urlStr)) return true
                if (uri.scheme.equals("waluna", ignoreCase = true)) {
                    consumeCallback(uri)
                    return true
                }
                // Keep Discord/OAuth inside the WebView instead of crashing on custom app schemes (discord://, intent://)
                val scheme = uri.scheme?.lowercase().orEmpty()
                if (scheme != "http" && scheme != "https") {
                    return true
                }
                return false
            }
        }
        val resolvedUrl = resolvedStartUri()?.toString()
        if (resolvedUrl == null) {
            pageLoading = false
            status = "A source forneceu uma URL de login inválida."
            return
        }
        val cookieManager = CookieManager.getInstance()
        val loadAuthPage = {
            if (!isFinishing && !isDestroyed && authWebView === view) {
                view.loadUrl(resolvedUrl)
                if (embeddedCookieMode) {
                    cookiePollHandler.removeCallbacks(cookiePoll)
                    cookiePollHandler.post(cookiePoll)
                }
            }
        }
        if (switchAccount || embeddedCookieMode) {
            cookieManager.removeAllCookies {
                cookieManager.flush()
                loadAuthPage()
            }
        } else {
            loadAuthPage()
        }
    }

    private fun startPkceLoopbackServer(): Boolean {
        val pkce = activePkceSession ?: return false
        loopbackServer?.close()
        val server = PkceLoopbackCallbackServer.tryStart(
            redirectUrl = pkce.redirectUrl,
            deepLinkReturnUrl = CALLBACK_URL,
            onCallback = { matched ->
                runOnUiThread {
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    handlePkceMatch(pkce, matched)
                }
            },
        ) ?: return false
        loopbackServer = server
        return true
    }

    private fun handlePkceMatch(pkce: SupabasePkceSession, matched: SupabasePkceCallbackMatch) {
        if (saving || pkceCompleted) return
        if (!matched.error.isNullOrBlank()) {
            status = "A autorização foi recusada: ${matched.error}"
            opening = false
            return
        }
        if (!matched.accessToken.isNullOrBlank()) {
            saveSession(
                accessToken = matched.accessToken,
                refreshToken = matched.refreshToken,
            )
            return
        }
        val code = matched.code
        if (code.isNullOrBlank()) {
            status = "O retorno da autorização veio sem código. Tente novamente."
            opening = false
            return
        }
        exchangePkceCode(pkce, code)
    }

    private fun tryInterceptPkceCallback(view: WebView, url: String): Boolean {
        val pkce = activePkceSession ?: return false
        val matched = SupabasePkceFlow.matchCallback(pkce.redirectUrl, url) ?: return false
        view.stopLoading()
        pageLoading = false
        handlePkceMatch(pkce, matched)
        return true
    }

    private fun exchangePkceCode(pkce: SupabasePkceSession, code: String) {
        if (saving) return
        saving = true
        opening = true
        status = "Validando autorização com $sourceName…"
        lifecycleScope.launch {
            val exchanged = withContext(Dispatchers.IO) {
                runCatching { SupabasePkceFlow.exchangeCode(pkce, code) }
            }
            exchanged
                .onSuccess { tokens ->
                    saving = false
                    saveSession(
                        accessToken = tokens.accessToken,
                        refreshToken = tokens.refreshToken,
                        expiresAt = tokens.expiresAtMs,
                    )
                }
                .onFailure { err ->
                    saving = false
                    opening = false
                    status = "Falha ao concluir login: ${err.message.orEmpty()}"
                }
        }
    }

    private fun inspectEmbeddedSession(view: WebView, pageUrl: String) {
        if (saving) return
        // 1) Check URL fragment/query for OAuth tokens on allowed hosts
        if (SourceAuthCookieCapture.isAllowedUrl(pageUrl, captureHosts)) {
            val inlineTokens = SourceAuthCallbackParser.parseTokensFromAnyUrl(
                pageUrl,
                accessTokenParam,
                refreshTokenParam,
            )
            if (!inlineTokens?.accessToken.isNullOrBlank()) {
                saveSession(
                    accessToken = inlineTokens!!.accessToken,
                    refreshToken = inlineTokens.refreshToken,
                )
                return
            }
        }
        // 2) Check cookies on the current URL and every configured captureHost
        val cm = CookieManager.getInstance()
        val urlsToCheck = buildList {
            add(pageUrl)
            for (host in captureHosts) {
                val clean = host.trim().trimStart('.').trimEnd('.')
                if (clean.isNotBlank()) add("https://$clean/")
            }
        }.distinct()
        for (url in urlsToCheck) {
            if (saving) return
            val cookies = cm.getCookie(url).orEmpty()
            if (cookies.isNotBlank()) {
                consumeEmbeddedCookie(url, url, cookies)
                if (saving) return
            }
        }
        // 3) Check browser localStorage (Supabase JS SDK stores sessions in sb-*-auth-token)
        if (SourceAuthCookieCapture.isAllowedUrl(pageUrl, captureHosts)) {
            view.evaluateJavascript(LOCAL_STORAGE_TOKEN_JS) { rawResult ->
                if (saving || rawResult.isNullOrBlank() || rawResult == "null") return@evaluateJavascript
                val decoded = runCatching {
                    kotlinx.serialization.json.Json.decodeFromString<String>(rawResult)
                }.getOrNull() ?: return@evaluateJavascript
                val parsed = runCatching {
                    kotlinx.serialization.json.Json.parseToJsonElement(decoded) as? kotlinx.serialization.json.JsonObject
                }.getOrNull() ?: return@evaluateJavascript
                val access = parsed["accessToken"]?.jsonPrimitive?.contentOrNull?.takeIf(String::isNotBlank)
                val refresh = parsed["refreshToken"]?.jsonPrimitive?.contentOrNull?.takeIf(String::isNotBlank)
                if (access != null && !saving) {
                    saveSession(accessToken = access, refreshToken = refresh)
                }
            }
        }
    }

    private fun consumeEmbeddedCookie(pageUrl: String, senderUrl: String, rawCookie: String) {
        if (saving) return
        val captured = SourceAuthCookieCapture.extract(
            pageUrl,
            senderUrl,
            rawCookie,
            captureHosts,
            cookieNamePrefixes,
        ) ?: return
        if (captured == lastRejectedCookie) return
        saveSession(rawCookie = captured)
    }

    private fun openExternalLogin() {
        if (opening) return
        if (embeddedPkceMode && loopbackServer == null) {
            activePkceSession = runCatching {
                SupabasePkceFlow.create(
                    authorizationUrl = pkceAuthorizationUrl,
                    tokenUrl = pkceTokenUrl,
                    redirectUrl = pkceRedirectUrl,
                    apiKey = pkceApiKey,
                )
            }.getOrNull()
            if (!startPkceLoopbackServer()) {
                useEmbeddedWebViewForPkce = true
                return
            }
        }
        val authUri = resolvedStartUri()
        if (authUri == null) {
            status = "A source forneceu uma URL de login inválida."
            return
        }
        opening = true
        status = "Conclua o login na janela do navegador que foi aberta."
        val opened = runCatching {
            CustomTabsIntent.Builder()
                .setColorScheme(CustomTabsIntent.COLOR_SCHEME_DARK)
                .setShowTitle(true)
                .setShareState(CustomTabsIntent.SHARE_STATE_OFF)
                .build()
                .launchUrl(this, authUri)
        }.isSuccess
        if (!opened) {
            runCatching { startActivity(Intent(Intent.ACTION_VIEW, authUri)) }
                .onFailure {
                    status = "Nenhum navegador compatível foi encontrado."
                    opening = false
                }
        }
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        if (pkceCompleted) {
            setResult(RESULT_OK)
            finish()
            return
        }
        if (!saving && !usesEmbeddedWebView) opening = false
    }

    override fun onPause() {
        isActivityResumed = false
        super.onPause()
    }

    private fun isPkceDoneUri(uri: Uri?): Boolean {
        if (uri == null) return false
        val isCallback = uri.scheme.equals("waluna", ignoreCase = true) &&
            (uri.host.equals("source-auth", ignoreCase = true) || uri.host.equals("auth", ignoreCase = true)) &&
            uri.path == "/callback"
        return isCallback && uri.getQueryParameter("pkce_done") == "1"
    }

    private fun consumeCallback(uri: Uri?): Boolean {
        val callback = SourceAuthCallbackParser.parse(
            uri?.toString(),
            CALLBACK_URL,
            accessTokenParam,
            refreshTokenParam,
        ) ?: return false
        if (!callback.error.isNullOrBlank()) {
            status = "O login foi recusado: ${callback.error}"
            opening = false
            return true
        }
        val accessToken = callback.accessToken
        if (accessToken == null || sessionSourceId.isBlank()) {
            status = "$sourceName retornou sem uma sessão válida. Tente novamente."
            opening = false
            return true
        }
        saveSession(accessToken = accessToken, refreshToken = callback.refreshToken)
        return true
    }

    private fun saveSession(
        rawCookie: String? = null,
        accessToken: String? = null,
        refreshToken: String? = null,
        expiresAt: Long? = null,
    ) {
        if (saving) return
        saving = true
        opening = true
        status = "Login concluído. Salvando a sessão no Waluna…"
        lifecycleScope.launch {
            runCatching {
                val response = api.saveSourceMobileAuth(
                    sessionSourceId,
                    SourceAuthSessionRequest(
                        sourceId = sessionSourceId,
                        rawCookie = rawCookie,
                        accessToken = accessToken,
                        refreshToken = refreshToken,
                        expiresAt = expiresAt,
                    ),
                )
                if (response["ok"]?.jsonPrimitive?.booleanOrNull != true) {
                    throw IllegalStateException(
                        response["error"]?.jsonPrimitive?.contentOrNull
                            ?: "o backend recusou a sessão",
                    )
                }
                val verification = api.testSourceAuth(sessionSourceId)
                if (verification["ok"]?.jsonPrimitive?.booleanOrNull != true) {
                    throw IllegalStateException(
                        verification["error"]?.jsonPrimitive?.contentOrNull
                            ?: "a source não aceitou a sessão capturada",
                    )
                }
            }.onSuccess {
                clearPendingConfiguration()
                loopbackServer?.close()
                loopbackServer = null
                pkceCompleted = true
                setResult(RESULT_OK)
                if (isActivityResumed || usesEmbeddedWebView) {
                    finish()
                } else {
                    status = "Conectado! Voltando para o Waluna…"
                }
            }.onFailure { error ->
                if (!rawCookie.isNullOrBlank()) {
                    lastRejectedCookie = rawCookie
                }
                saving = false
                opening = false
                status = "O login funcionou, mas o Waluna não salvou a sessão: ${error.message.orEmpty()}"
                if (embeddedCookieMode && authWebView != null && !isFinishing && !isDestroyed) {
                    cookiePollHandler.removeCallbacks(cookiePoll)
                    cookiePollHandler.postDelayed(cookiePoll, COOKIE_POLL_INTERVAL_MS)
                }
            }
        }
    }

    private fun restoreConfiguration(intent: Intent) {
        val prefs = getPreferences(Context.MODE_PRIVATE)
        sourceId = intent.getStringExtra(EXTRA_SOURCE_ID)
            ?: prefs.getString(PENDING_SOURCE_ID, null).orEmpty()
        sessionSourceId = intent.getStringExtra(EXTRA_SESSION_SOURCE_ID)
            ?: prefs.getString(PENDING_SESSION_SOURCE_ID, null)
            ?: sourceId
        sourceName = intent.getStringExtra(EXTRA_SOURCE_NAME)
            ?: prefs.getString(PENDING_SOURCE_NAME, null)
            ?: "Source"
        startUrl = intent.getStringExtra(EXTRA_START_URL)
            ?: prefs.getString(PENDING_START_URL, null).orEmpty()
        fallbackLoginUrl = intent.getStringExtra(EXTRA_FALLBACK_LOGIN_URL)
            ?: prefs.getString(PENDING_FALLBACK_LOGIN_URL, null).orEmpty()
        mode = intent.getStringExtra(EXTRA_MODE)
            ?: prefs.getString(PENDING_MODE, null)
            ?: MODE_EXTERNAL_CALLBACK
        captureHosts = intent.getStringArrayListExtra(EXTRA_CAPTURE_HOSTS)
            ?: prefs.getStringSet(PENDING_CAPTURE_HOSTS, emptySet()).orEmpty().toList()
        cookieNamePrefixes = intent.getStringArrayListExtra(EXTRA_COOKIE_NAME_PREFIXES)
            ?: prefs.getStringSet(PENDING_COOKIE_NAME_PREFIXES, emptySet()).orEmpty().toList()
        accessTokenParam = intent.getStringExtra(EXTRA_ACCESS_TOKEN_PARAM)
            ?: prefs.getString(PENDING_ACCESS_TOKEN_PARAM, null)
            ?: DEFAULT_ACCESS_TOKEN_PARAM
        refreshTokenParam = intent.getStringExtra(EXTRA_REFRESH_TOKEN_PARAM)
            ?: prefs.getString(PENDING_REFRESH_TOKEN_PARAM, null)
            ?: DEFAULT_REFRESH_TOKEN_PARAM
        pkceAuthorizationUrl = intent.getStringExtra(EXTRA_PKCE_AUTHORIZATION_URL)
            ?: prefs.getString(PENDING_PKCE_AUTHORIZATION_URL, null).orEmpty()
        pkceTokenUrl = intent.getStringExtra(EXTRA_PKCE_TOKEN_URL)
            ?: prefs.getString(PENDING_PKCE_TOKEN_URL, null).orEmpty()
        pkceRedirectUrl = intent.getStringExtra(EXTRA_PKCE_REDIRECT_URL)
            ?: prefs.getString(PENDING_PKCE_REDIRECT_URL, null).orEmpty()
        pkceApiKey = intent.getStringExtra(EXTRA_PKCE_API_KEY)
            ?: prefs.getString(PENDING_PKCE_API_KEY, null).orEmpty()
        switchAccount = intent.getBooleanExtra(EXTRA_SWITCH_ACCOUNT, false)
    }

    private fun rememberConfiguration() {
        getPreferences(Context.MODE_PRIVATE).edit {
            putString(PENDING_SOURCE_ID, sourceId)
            putString(PENDING_SESSION_SOURCE_ID, sessionSourceId)
            putString(PENDING_SOURCE_NAME, sourceName)
            putString(PENDING_START_URL, startUrl)
            putString(PENDING_FALLBACK_LOGIN_URL, fallbackLoginUrl)
            putString(PENDING_MODE, mode)
            putStringSet(PENDING_CAPTURE_HOSTS, captureHosts.toSet())
            putStringSet(PENDING_COOKIE_NAME_PREFIXES, cookieNamePrefixes.toSet())
            putString(PENDING_ACCESS_TOKEN_PARAM, accessTokenParam)
            putString(PENDING_REFRESH_TOKEN_PARAM, refreshTokenParam)
            putString(PENDING_PKCE_AUTHORIZATION_URL, pkceAuthorizationUrl)
            putString(PENDING_PKCE_TOKEN_URL, pkceTokenUrl)
            putString(PENDING_PKCE_REDIRECT_URL, pkceRedirectUrl)
            putString(PENDING_PKCE_API_KEY, pkceApiKey)
        }
    }

    private fun clearPendingConfiguration() {
        getPreferences(Context.MODE_PRIVATE).edit { clear() }
    }

    private fun configurationIsValid(): Boolean =
        sessionSourceId.isNotBlank() && when {
            embeddedPkceMode -> activePkceSession != null
            embeddedCookieMode -> resolvedStartUri() != null && captureHosts.isNotEmpty() && cookieNamePrefixes.isNotEmpty()
            else -> resolvedStartUri() != null
        }

    private fun resolvedStartUri(): Uri? = runCatching {
        if (embeddedPkceMode) {
            return activePkceSession?.startUrl?.toUri()
        }
        val encodedCallback = URLEncoder.encode(CALLBACK_URL, Charsets.UTF_8.name())
        val resolved = startUrl
            .replace("{callbackUrlEncoded}", encodedCallback)
            .replace("{callbackUrl}", CALLBACK_URL)
        val parsed = URI(resolved)
        require(parsed.scheme.equals("https", ignoreCase = true) && !parsed.host.isNullOrBlank())
        resolved.toUri()
    }.getOrNull()

    override fun onDestroy() {
        loopbackServer?.close()
        loopbackServer = null
        cookiePollHandler.removeCallbacks(cookiePoll)
        authWebView?.apply {
            stopLoading()
            webChromeClient = WebChromeClient()
            webViewClient = WebViewClient()
            loadUrl("about:blank")
            clearHistory()
            removeAllViews()
            destroy()
        }
        authWebView = null
        super.onDestroy()
    }

    companion object {
        const val EXTRA_SOURCE_ID = "source_id"
        const val EXTRA_SESSION_SOURCE_ID = "session_source_id"
        const val EXTRA_SOURCE_NAME = "source_name"
        const val EXTRA_START_URL = "start_url"
        const val EXTRA_FALLBACK_LOGIN_URL = "fallback_login_url"
        const val EXTRA_MODE = "mode"
        const val EXTRA_CAPTURE_HOSTS = "capture_hosts"
        const val EXTRA_COOKIE_NAME_PREFIXES = "cookie_name_prefixes"
        const val EXTRA_ACCESS_TOKEN_PARAM = "access_token_param"
        const val EXTRA_REFRESH_TOKEN_PARAM = "refresh_token_param"
        const val EXTRA_PKCE_AUTHORIZATION_URL = "pkce_authorization_url"
        const val EXTRA_PKCE_TOKEN_URL = "pkce_token_url"
        const val EXTRA_PKCE_REDIRECT_URL = "pkce_redirect_url"
        const val EXTRA_PKCE_API_KEY = "pkce_api_key"
        const val EXTRA_SWITCH_ACCOUNT = "switch_account"

        const val MODE_EMBEDDED_SUPABASE_PKCE = "embedded_supabase_pkce"
        private const val MODE_EXTERNAL_CALLBACK = "external_callback"
        private const val MODE_EMBEDDED_COOKIE = "embedded_cookie"
        private const val DEFAULT_ACCESS_TOKEN_PARAM = "access_token"
        private const val DEFAULT_REFRESH_TOKEN_PARAM = "refresh_token"
        private const val PENDING_SOURCE_ID = "pending_source_id"
        private const val PENDING_SESSION_SOURCE_ID = "pending_session_source_id"
        private const val PENDING_SOURCE_NAME = "pending_source_name"
        private const val PENDING_START_URL = "pending_start_url"
        private const val PENDING_FALLBACK_LOGIN_URL = "pending_fallback_login_url"
        private const val PENDING_MODE = "pending_mode"
        private const val PENDING_CAPTURE_HOSTS = "pending_capture_hosts"
        private const val PENDING_COOKIE_NAME_PREFIXES = "pending_cookie_name_prefixes"
        private const val PENDING_ACCESS_TOKEN_PARAM = "pending_access_token_param"
        private const val PENDING_REFRESH_TOKEN_PARAM = "pending_refresh_token_param"
        private const val PENDING_PKCE_AUTHORIZATION_URL = "pending_pkce_authorization_url"
        private const val PENDING_PKCE_TOKEN_URL = "pending_pkce_token_url"
        private const val PENDING_PKCE_REDIRECT_URL = "pending_pkce_redirect_url"
        private const val PENDING_PKCE_API_KEY = "pending_pkce_api_key"
        private const val CALLBACK_URL = "waluna://source-auth/callback"
        private const val COOKIE_POLL_INTERVAL_MS = 500L
        private const val DESKTOP_CHROME_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36"
        private const val LOCAL_STORAGE_TOKEN_JS = """(function(){try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i)||'';if(k.indexOf('auth-token')===-1&&k.indexOf('supabase')===-1)continue;var raw=localStorage.getItem(k);if(!raw)continue;var obj=JSON.parse(raw);var a=obj&&(obj.access_token||(obj.currentSession&&obj.currentSession.access_token));var r=obj&&(obj.refresh_token||(obj.currentSession&&obj.currentSession.refresh_token));if(a){return JSON.stringify({accessToken:String(a),refreshToken:r?String(r):''});}}}catch(e){}return null;})()"""

        fun createIntent(
            context: Context,
            sourceId: String,
            sessionSourceId: String,
            sourceName: String,
            startUrl: String,
            mode: String,
            captureHosts: List<String>,
            cookieNamePrefixes: List<String>,
            accessTokenParam: String,
            refreshTokenParam: String,
            fallbackLoginUrl: String? = null,
            pkceAuthorizationUrl: String? = null,
            pkceTokenUrl: String? = null,
            pkceRedirectUrl: String? = null,
            pkceApiKey: String? = null,
            switchAccount: Boolean = false,
        ): Intent =
            Intent(context, SourceAuthActivity::class.java)
                .putExtra(EXTRA_SOURCE_ID, sourceId)
                .putExtra(EXTRA_SESSION_SOURCE_ID, sessionSourceId)
                .putExtra(EXTRA_SOURCE_NAME, sourceName)
                .putExtra(EXTRA_START_URL, startUrl)
                .putExtra(EXTRA_FALLBACK_LOGIN_URL, fallbackLoginUrl.orEmpty())
                .putExtra(EXTRA_MODE, mode)
                .putStringArrayListExtra(EXTRA_CAPTURE_HOSTS, ArrayList(captureHosts))
                .putStringArrayListExtra(EXTRA_COOKIE_NAME_PREFIXES, ArrayList(cookieNamePrefixes))
                .putExtra(EXTRA_ACCESS_TOKEN_PARAM, accessTokenParam)
                .putExtra(EXTRA_REFRESH_TOKEN_PARAM, refreshTokenParam)
                .putExtra(EXTRA_PKCE_AUTHORIZATION_URL, pkceAuthorizationUrl.orEmpty())
                .putExtra(EXTRA_PKCE_TOKEN_URL, pkceTokenUrl.orEmpty())
                .putExtra(EXTRA_PKCE_REDIRECT_URL, pkceRedirectUrl.orEmpty())
                .putExtra(EXTRA_PKCE_API_KEY, pkceApiKey.orEmpty())
                .putExtra(EXTRA_SWITCH_ACCOUNT, switchAccount)
    }
}

internal data class SourceAuthCallback(
    val accessToken: String?,
    val refreshToken: String?,
    val error: String?,
)

internal object SourceAuthCallbackParser {
    fun parse(
        rawUrl: String?,
        expectedCallbackUrl: String,
        accessTokenParam: String,
        refreshTokenParam: String,
    ): SourceAuthCallback? {
        val uri = runCatching { URI(rawUrl.orEmpty()) }.getOrNull() ?: return null
        val expected = runCatching { URI(expectedCallbackUrl) }.getOrNull() ?: return null
        val matchesExpected = uri.scheme == expected.scheme &&
            uri.host == expected.host &&
            uri.port == expected.port &&
            uri.path == expected.path
        val matchesAltDeepLink = uri.scheme.equals("waluna", ignoreCase = true) &&
            uri.host.equals("auth", ignoreCase = true) &&
            uri.path == "/callback"
        if (!matchesExpected && !matchesAltDeepLink) return null
        val values = decodeParameters(uri.rawQuery) + decodeParameters(uri.rawFragment)
        return SourceAuthCallback(
            accessToken = (values[accessTokenParam] ?: values["code"])?.takeIf(String::isNotBlank),
            refreshToken = values[refreshTokenParam]?.takeIf(String::isNotBlank),
            error = (values["error_description"] ?: values["error"])?.takeIf(String::isNotBlank),
        )
    }

    fun parseTokensFromAnyUrl(
        rawUrl: String?,
        accessTokenParam: String,
        refreshTokenParam: String,
    ): SourceAuthCallback? {
        val uri = runCatching { URI(rawUrl.orEmpty()) }.getOrNull() ?: return null
        val values = decodeParameters(uri.rawQuery) + decodeParameters(uri.rawFragment)
        val access = values[accessTokenParam]?.takeIf(String::isNotBlank) ?: return null
        return SourceAuthCallback(
            accessToken = access,
            refreshToken = values[refreshTokenParam]?.takeIf(String::isNotBlank),
            error = (values["error_description"] ?: values["error"])?.takeIf(String::isNotBlank),
        )
    }

    private fun decodeParameters(raw: String?): Map<String, String> = raw.orEmpty()
        .split('&')
        .mapNotNull { item ->
            val key = item.substringBefore('=', "")
            if (key.isBlank()) null else {
                val decodedKey = runCatching { URLDecoder.decode(key, Charsets.UTF_8.name()) }.getOrDefault(key)
                val rawValue = item.substringAfter('=', "")
                val decodedValue = runCatching { URLDecoder.decode(rawValue, Charsets.UTF_8.name()) }.getOrDefault(rawValue)
                decodedKey to decodedValue
            }
        }
        .toMap()
}

internal object SourceAuthCookieCapture {
    fun extract(
        pageUrl: String,
        senderUrl: String,
        rawCookie: String,
        captureHosts: List<String>,
        cookieNamePrefixes: List<String>,
    ): String? {
        if (!isAllowedUrl(pageUrl, captureHosts) || !isAllowedUrl(senderUrl, captureHosts)) {
            return null
        }
        val prefixes = cookieNamePrefixes.map(String::trim).filter(String::isNotEmpty)
        if (prefixes.isEmpty()) return null
        val captureAll = "*" in prefixes
        return rawCookie.split(';')
            .map(String::trim)
            .filter { item ->
                val name = item.substringBefore('=', "")
                name.isNotBlank() && (captureAll || prefixes.any(name::startsWith))
            }
            .takeIf(List<String>::isNotEmpty)
            ?.joinToString("; ")
    }

    internal fun isAllowedUrl(rawUrl: String, captureHosts: List<String>): Boolean {
        val uri = runCatching { URI(rawUrl) }.getOrNull() ?: return false
        if (!uri.scheme.equals("https", ignoreCase = true)) return false
        val host = uri.host?.trimEnd('.')?.lowercase() ?: return false
        return captureHosts.any { configured ->
            val allowed = configured.trim().trimStart('.').trimEnd('.').lowercase()
            allowed.isNotBlank() && (host == allowed || host.endsWith(".$allowed"))
        }
    }
}

internal data class SupabasePkceSession(
    val startUrl: String,
    val redirectUrl: String,
    val tokenUrl: String,
    val apiKey: String,
    val verifier: String,
)

internal data class SupabasePkceCallbackMatch(
    val code: String? = null,
    val accessToken: String? = null,
    val refreshToken: String? = null,
    val error: String? = null,
)

internal data class SupabasePkceTokens(
    val accessToken: String,
    val refreshToken: String?,
    val expiresAtMs: Long?,
)

internal object SupabasePkceFlow {
    fun create(
        authorizationUrl: String,
        tokenUrl: String,
        redirectUrl: String,
        apiKey: String,
    ): SupabasePkceSession {
        val authUri = URI(authorizationUrl.trim())
        val tokenUri = URI(tokenUrl.trim())
        val redirectUri = URI(redirectUrl.trim())
        require(authUri.scheme.equals("https", ignoreCase = true) && !authUri.host.isNullOrBlank()) {
            "Endereço de autorização deve usar HTTPS."
        }
        require(tokenUri.scheme.equals("https", ignoreCase = true) && !tokenUri.host.isNullOrBlank()) {
            "Endereço de token deve usar HTTPS."
        }
        require(sameOrigin(authUri, tokenUri)) {
            "Os endereços de autorização e token devem ter a mesma origem."
        }
        val cleanKey = apiKey.trim()
        require(cleanKey.isNotEmpty()) { "API key do provedor ausente." }
        val validRedirect = redirectUri.scheme.equals("https", ignoreCase = true) ||
            (redirectUri.scheme.equals("http", ignoreCase = true) &&
                redirectUri.host?.lowercase() in setOf("localhost", "127.0.0.1", "[::1]"))
        require(validRedirect && !redirectUri.host.isNullOrBlank()) {
            "Endereço de retorno inválido."
        }

        val random = ByteArray(48)
        SecureRandom().nextBytes(random)
        val verifier = Base64.getUrlEncoder().withoutPadding().encodeToString(random)
        val challenge = Base64.getUrlEncoder().withoutPadding().encodeToString(
            MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)),
        )
        val sep = if (authorizationUrl.contains('?')) '&' else '?'
        val encodedRedirect = URLEncoder.encode(redirectUrl.trim(), Charsets.UTF_8.name())
        val startUrl = buildString {
            append(authorizationUrl.trim())
            append(sep)
            append("redirect_to=").append(encodedRedirect)
            append("&code_challenge=").append(challenge)
            append("&code_challenge_method=s256")
        }
        val pkceTokenEndpoint = tokenUrl.trim().substringBefore('?') + "?grant_type=pkce"
        return SupabasePkceSession(
            startUrl = startUrl,
            redirectUrl = redirectUrl.trim(),
            tokenUrl = pkceTokenEndpoint,
            apiKey = cleanKey,
            verifier = verifier,
        )
    }

    fun matchCallback(expectedRedirectUrl: String, candidateUrl: String): SupabasePkceCallbackMatch? {
        val expected = runCatching { URI(expectedRedirectUrl) }.getOrNull() ?: return null
        val candidate = runCatching { URI(candidateUrl) }.getOrNull() ?: return null
        if (!sameOrigin(expected, candidate)) return null
        if ((candidate.path ?: "/") != (expected.path ?: "/")) return null
        val params = decodeQueryOrFragment(candidate.rawQuery) + decodeQueryOrFragment(candidate.rawFragment)
        val error = (params["error_description"] ?: params["error"])?.takeIf(String::isNotBlank)
        if (error != null) return SupabasePkceCallbackMatch(error = error)
        val code = params["code"]?.takeIf(String::isNotBlank)
        if (code != null) return SupabasePkceCallbackMatch(code = code)
        val access = params["access_token"]?.takeIf(String::isNotBlank)
        if (access != null) {
            return SupabasePkceCallbackMatch(
                accessToken = access,
                refreshToken = params["refresh_token"]?.takeIf(String::isNotBlank),
            )
        }
        return SupabasePkceCallbackMatch()
    }

    fun exchangeCode(session: SupabasePkceSession, code: String): SupabasePkceTokens {
        val conn = (URL(session.tokenUrl).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            instanceFollowRedirects = false
            connectTimeout = 15_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("apikey", session.apiKey)
            setRequestProperty("Authorization", "Bearer ${session.apiKey}")
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Accept", "application/json")
        }
        val payload = buildJsonObject {
            put("auth_code", code)
            put("code_verifier", session.verifier)
        }.toString()
        try {
            conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
            val statusCode = conn.responseCode
            val stream = if (statusCode in 200..299) conn.inputStream else conn.errorStream
            val body = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            if (statusCode !in 200..299) {
                throw IllegalStateException("O provedor recusou a sessão (HTTP $statusCode).")
            }
            val obj = Json.parseToJsonElement(body) as? JsonObject
                ?: throw IllegalStateException("O provedor retornou uma sessão inválida.")
            val accessToken = obj["access_token"]?.jsonPrimitive?.contentOrNull?.takeIf(String::isNotBlank)
                ?: throw IllegalStateException("O provedor retornou uma sessão incompleta.")
            val refreshToken = obj["refresh_token"]?.jsonPrimitive?.contentOrNull?.takeIf(String::isNotBlank)
            val expiresAtSec = obj["expires_at"]?.jsonPrimitive?.longOrNull
            val expiresInSec = obj["expires_in"]?.jsonPrimitive?.longOrNull
            val expiresAtMs = when {
                expiresAtSec != null && expiresAtSec > 0 -> expiresAtSec * 1000L
                expiresInSec != null && expiresInSec > 0 -> System.currentTimeMillis() + expiresInSec * 1000L
                else -> null
            }
            return SupabasePkceTokens(
                accessToken = accessToken,
                refreshToken = refreshToken,
                expiresAtMs = expiresAtMs,
            )
        } finally {
            conn.disconnect()
        }
    }

    private fun sameOrigin(a: URI, b: URI): Boolean {
        val schemeA = a.scheme?.lowercase() ?: return false
        val schemeB = b.scheme?.lowercase() ?: return false
        val hostA = a.host?.lowercase() ?: return false
        val hostB = b.host?.lowercase() ?: return false
        return schemeA == schemeB && hostA == hostB && effectivePort(a) == effectivePort(b)
    }

    private fun effectivePort(uri: URI): Int = when {
        uri.port > 0 -> uri.port
        uri.scheme.equals("https", ignoreCase = true) -> 443
        uri.scheme.equals("http", ignoreCase = true) -> 80
        else -> -1
    }

    private fun decodeQueryOrFragment(raw: String?): Map<String, String> = raw.orEmpty()
        .split('&')
        .mapNotNull { item ->
            val key = item.substringBefore('=', "")
            if (key.isBlank()) null else {
                val decodedKey = runCatching { URLDecoder.decode(key, Charsets.UTF_8.name()) }.getOrDefault(key)
                val rawValue = item.substringAfter('=', "")
                val decodedValue = runCatching { URLDecoder.decode(rawValue, Charsets.UTF_8.name()) }.getOrDefault(rawValue)
                decodedKey to decodedValue
            }
        }
        .toMap()
}
