package com.byteai.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.lifecycleScope
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import com.google.android.material.button.MaterialButton
import java.io.File
import java.io.FileOutputStream
import kotlinx.coroutines.launch
import org.json.JSONObject

class MainActivity : AppCompatActivity() {

    companion object {
        private const val HOME_URL = "https://byte-stud.ai.studio/"
        private const val ALLOWED_HOST = "byte-stud.ai.studio"
        private const val JS_BRIDGE_NAME = "ByteAIAndroid"
        private const val MAX_SPLASH_MS = 1800L
        private const val MAX_DATA_DOWNLOAD_BYTES = 25 * 1024 * 1024
        private const val APK_MIME_TYPE = "application/vnd.android.package-archive"
        private val EXTERNAL_SCHEMES = setOf("http", "https", "mailto", "tel", "sms")
    }

    private lateinit var rootContainer: View
    private lateinit var webView: WebView
    private lateinit var progressBar: ProgressBar
    private lateinit var offlineContainer: LinearLayout
    private lateinit var retryButton: MaterialButton

    private val mainHandler = Handler(Looper.getMainLooper())
    private var keepSplashOnScreen = true
    private var mainFrameLoadFailed = false

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingAudioPermissionRequest: PermissionRequest? = null
    private var pendingDownload: PendingDownload? = null

    private var connectivityManager: ConnectivityManager? = null
    private var networkCallbackRegistered = false
    private lateinit var credentialManager: CredentialManager
    private var isGoogleSignInInProgress = false
    private val pendingApkDownloadIds = mutableSetOf<Long>()
    private var downloadReceiverRegistered = false

    private val downloadCompleteReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != DownloadManager.ACTION_DOWNLOAD_COMPLETE) return
            val downloadId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L)
            if (downloadId == -1L || !pendingApkDownloadIds.remove(downloadId)) return

            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager ?: return
            val query = DownloadManager.Query().setFilterById(downloadId)
            val cursor = runCatching { dm.query(query) }.getOrNull() ?: return
            cursor.use {
                if (!it.moveToFirst()) return
                val statusIndex = it.getColumnIndex(DownloadManager.COLUMN_STATUS)
                val status = if (statusIndex != -1) it.getInt(statusIndex) else -1
                if (status == DownloadManager.STATUS_FAILED) {
                    Toast.makeText(
                        this@MainActivity,
                        R.string.apk_download_failed,
                        Toast.LENGTH_LONG
                    ).show()
                    return
                }
                if (status != DownloadManager.STATUS_SUCCESSFUL) {
                    return
                }

                // Prefer resolving the real downloaded file via FileProvider for Android 10–15 PackageInstaller
                val localUriIdx = it.getColumnIndex(DownloadManager.COLUMN_LOCAL_URI)
                val localUriStr = if (localUriIdx != -1) it.getString(localUriIdx) else null
                val localFile = localUriStr?.let { raw ->
                    runCatching { Uri.parse(raw).path?.let { p -> File(p) } }.getOrNull()
                }
                val targetUri = when {
                    localFile != null && localFile.exists() -> {
                        runCatching {
                            FileProvider.getUriForFile(
                                this@MainActivity,
                                "$packageName.fileprovider",
                                localFile
                            )
                        }.getOrNull() ?: runCatching { dm.getUriForDownloadedFile(downloadId) }.getOrNull()
                    }
                    else -> runCatching { dm.getUriForDownloadedFile(downloadId) }.getOrNull()
                }

                if (targetUri != null) {
                    openApkInstaller(targetUri)
                } else {
                    openDownloadsFolderFallback()
                }
            }
        }
    }

    private data class PendingDownload(
        val url: String,
        val userAgent: String,
        val contentDisposition: String,
        val mimeType: String
    )

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        if (result.resultCode != Activity.RESULT_OK) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }

        val data = result.data
        val uris: Array<Uri>? = when {
            data?.clipData != null -> {
                val clip = data.clipData!!
                Array(clip.itemCount) { index -> clip.getItemAt(index).uri }
            }
            data?.data != null -> arrayOf(data.data!!)
            else -> null
        }
        callback.onReceiveValue(uris)
    }

    private val micPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val request = pendingAudioPermissionRequest
        pendingAudioPermissionRequest = null
        if (request == null) return@registerForActivityResult

        if (granted && isAllowedOrigin(request.origin)) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
        } else {
            request.deny()
            if (!granted) {
                Toast.makeText(this, R.string.mic_denied_message, Toast.LENGTH_SHORT).show()
            }
        }
    }

    private val storagePermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val download = pendingDownload
        pendingDownload = null
        if (download != null && granted) {
            if (download.url.startsWith("data:", ignoreCase = true)) {
                saveDataUriDownload(download)
            } else {
                executeDownload(download)
            }
        } else if (download != null) {
            Toast.makeText(this, R.string.download_failed, Toast.LENGTH_SHORT).show()
        }
    }

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            mainHandler.post {
                if (offlineContainer.visibility == View.VISIBLE && webView.url.isNullOrBlank()) {
                    retryConnection()
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splashScreen = installSplashScreen()
        splashScreen.setKeepOnScreenCondition { keepSplashOnScreen }

        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContentView(R.layout.activity_main)

        rootContainer = findViewById(R.id.rootContainer)
        webView = findViewById(R.id.webView)
        progressBar = findViewById(R.id.progressBar)
        offlineContainer = findViewById(R.id.offlineContainer)
        retryButton = findViewById(R.id.retryButton)

        WindowInsetsControllerCompat(window, rootContainer).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime()
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            windowInsets
        }

        credentialManager = CredentialManager.create(this)
        mainHandler.postDelayed({ keepSplashOnScreen = false }, MAX_SPLASH_MS)

        setupWebView()
        setupBackNavigation()
        registerNetworkCallback()
        registerDownloadCompleteReceiver()

        retryButton.setOnClickListener { retryConnection() }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else if (hasInternetConnection()) {
            showWebView()
            webView.loadUrl(HOME_URL)
        } else {
            keepSplashOnScreen = false
            showOfflineScreen()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = false
            loadWithOverviewMode = true
            useWideViewPort = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = false
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            cacheMode = WebSettings.LOAD_DEFAULT
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                safeBrowsingEnabled = true
            }
        }

        webView.addJavascriptInterface(ByteAIAndroidBridge(), JS_BRIDGE_NAME)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val uri = request?.url ?: return false
                if (isAllowedOrigin(uri)) {
                    return false
                }
                val scheme = uri.scheme?.lowercase() ?: return true
                if (scheme in EXTERNAL_SCHEMES) {
                    openExternalUrl(uri)
                }
                return true
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                mainFrameLoadFailed = false
                progressBar.visibility = View.VISIBLE
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                progressBar.visibility = View.GONE
                keepSplashOnScreen = false
                CookieManager.getInstance().flush()
                if (!mainFrameLoadFailed && hasInternetConnection()) {
                    showWebView()
                }
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    mainFrameLoadFailed = true
                    progressBar.visibility = View.GONE
                    keepSplashOnScreen = false
                    showOfflineScreen()
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                super.onProgressChanged(view, newProgress)
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val allowMultiple =
                    fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                val acceptTypes = fileChooserParams?.acceptTypes
                    ?.flatMap { raw -> raw.split(',') }
                    ?.map { it.trim() }
                    ?.filter { it.isNotEmpty() }
                    ?: emptyList()

                val resolvedMimes = linkedSetOf<String>()
                var hasUnknownExtension = false
                for (entry in acceptTypes) {
                    when {
                        entry.equals(".apk", ignoreCase = true) -> {
                            resolvedMimes.add(APK_MIME_TYPE)
                            resolvedMimes.add("application/octet-stream")
                        }
                        entry.startsWith(".") -> {
                            val ext = entry.removePrefix(".").lowercase()
                            val mapped = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
                            if (mapped != null) {
                                resolvedMimes.add(mapped)
                            } else {
                                hasUnknownExtension = true
                            }
                        }
                        entry.contains('/') -> resolvedMimes.add(entry.lowercase())
                        else -> hasUnknownExtension = true
                    }
                }

                val allowsApk = acceptTypes.any {
                    it.equals(".apk", ignoreCase = true) ||
                        it.equals(APK_MIME_TYPE, ignoreCase = true)
                }

                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple)
                    when {
                        resolvedMimes.isEmpty() || hasUnknownExtension || allowsApk -> {
                            type = "*/*"
                        }
                        resolvedMimes.size == 1 -> {
                            type = resolvedMimes.first()
                        }
                        else -> {
                            type = "*/*"
                            putExtra(Intent.EXTRA_MIME_TYPES, resolvedMimes.toTypedArray())
                        }
                    }
                }

                return try {
                    // Launch ACTION_OPEN_DOCUMENT directly so Android preserves read URI grants and shows local Downloads/APK files cleanly
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: ActivityNotFoundException) {
                    val fallback = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, allowMultiple)
                        type = "*/*"
                    }
                    try {
                        fileChooserLauncher.launch(Intent.createChooser(fallback, null))
                        true
                    } catch (_: ActivityNotFoundException) {
                        this@MainActivity.filePathCallback?.onReceiveValue(null)
                        this@MainActivity.filePathCallback = null
                        Toast.makeText(
                            this@MainActivity,
                            R.string.file_picker_error,
                            Toast.LENGTH_SHORT
                        ).show()
                        false
                    }
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return

                val wantsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                if (!wantsAudio || !isAllowedOrigin(request.origin)) {
                    request.deny()
                    return
                }

                if (ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.RECORD_AUDIO
                    ) == PackageManager.PERMISSION_GRANTED
                ) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    pendingAudioPermissionRequest?.deny()
                    pendingAudioPermissionRequest = request
                    micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                }
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val tempWebView = WebView(this@MainActivity)
                tempWebView.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        popupView: WebView?,
                        request: WebResourceRequest?
                    ): Boolean {
                        val targetUri = request?.url
                        if (targetUri != null) {
                            if (isAllowedOrigin(targetUri)) {
                                webView.loadUrl(targetUri.toString())
                            } else if (targetUri.scheme?.lowercase() in EXTERNAL_SCHEMES) {
                                openExternalUrl(targetUri)
                            }
                        }
                        popupView?.destroy()
                        return true
                    }
                }
                transport.webView = tempWebView
                resultMsg.sendToTarget()
                return true
            }
        }

        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            if (url.isNullOrBlank()) return@setDownloadListener

            val download = PendingDownload(
                url = url,
                userAgent = userAgent ?: "",
                contentDisposition = contentDisposition ?: "",
                mimeType = mimeType ?: "application/octet-stream"
            )

            if (url.startsWith("data:", ignoreCase = true)) {
                saveDataUriDownload(download)
                return@setDownloadListener
            }

            val parsed = Uri.parse(url)
            val scheme = parsed.scheme?.lowercase()
            if (scheme != "https" && scheme != "http") {
                Toast.makeText(this, R.string.download_unsupported, Toast.LENGTH_SHORT).show()
                return@setDownloadListener
            }

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                pendingDownload = download
                storagePermissionLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                return@setDownloadListener
            }

            executeDownload(download)
        }
    }

    private fun executeDownload(download: PendingDownload) {
        try {
            val parsedUrl = Uri.parse(download.url)
            val urlLooksApk = parsedUrl.lastPathSegment?.endsWith(".apk", ignoreCase = true) == true
            val dispositionLooksApk = download.contentDisposition.contains(".apk", ignoreCase = true)
            val rawFileName = URLUtil.guessFileName(
                download.url,
                download.contentDisposition,
                download.mimeType
            )
            val isApk = urlLooksApk ||
                dispositionLooksApk ||
                rawFileName.endsWith(".apk", ignoreCase = true) ||
                download.mimeType.equals(APK_MIME_TYPE, ignoreCase = true)

            var fileName = sanitizeFileName(rawFileName)
            if (isApk && !fileName.endsWith(".apk", ignoreCase = true)) {
                val stem = fileName.substringBeforeLast('.').ifBlank { "byteai-app" }
                fileName = "$stem.apk"
            }
            val effectiveMime = if (isApk) APK_MIME_TYPE else download.mimeType

            val request = DownloadManager.Request(parsedUrl).apply {
                setMimeType(effectiveMime)
                val cookies = CookieManager.getInstance().getCookie(download.url)
                if (!cookies.isNullOrEmpty()) {
                    addRequestHeader("Cookie", cookies)
                }
                if (download.userAgent.isNotEmpty()) {
                    addRequestHeader("User-Agent", download.userAgent)
                }
                setTitle(fileName)
                setDescription(getString(R.string.download_started, fileName))
                setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
            }

            val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
            val downloadId = dm.enqueue(request)
            if (isApk) {
                pendingApkDownloadIds.add(downloadId)
            }
            Toast.makeText(
                this,
                getString(R.string.download_started, fileName),
                Toast.LENGTH_SHORT
            ).show()
        } catch (_: Exception) {
            Toast.makeText(this, R.string.download_failed, Toast.LENGTH_SHORT).show()
        }
    }

    private fun registerDownloadCompleteReceiver() {
        if (downloadReceiverRegistered) return
        val filter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(downloadCompleteReceiver, filter, Context.RECEIVER_EXPORTED)
            } else {
                @Suppress("UnspecifiedRegisterReceiverFlag")
                registerReceiver(downloadCompleteReceiver, filter)
            }
            downloadReceiverRegistered = true
        } catch (_: Exception) {
            downloadReceiverRegistered = false
        }
    }

    private fun openDownloadsFolderFallback() {
        Toast.makeText(this, R.string.apk_open_error, Toast.LENGTH_LONG).show()
        val viewDownloads = Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        runCatching { startActivity(viewDownloads) }
    }

    private fun openApkInstaller(apkUri: Uri) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !packageManager.canRequestPackageInstalls()
        ) {
            Toast.makeText(this, R.string.apk_install_permission, Toast.LENGTH_LONG).show()
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:$packageName")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            runCatching { startActivity(settingsIntent) }
            return
        }

        val installUri = if (apkUri.scheme == "file" && apkUri.path != null) {
            runCatching {
                FileProvider.getUriForFile(
                    this,
                    "$packageName.fileprovider",
                    File(apkUri.path!!)
                )
            }.getOrNull() ?: apkUri
        } else {
            apkUri
        }

        try {
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(installUri, APK_MIME_TYPE)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(installIntent)
        } catch (_: Exception) {
            openDownloadsFolderFallback()
        }
    }

    private fun saveDataUriDownload(download: PendingDownload) {
        try {
            val commaIndex = download.url.indexOf(',')
            if (commaIndex == -1) {
                Toast.makeText(this, R.string.download_unsupported, Toast.LENGTH_SHORT).show()
                return
            }
            val header = download.url.substring(5, commaIndex)
            if (!header.contains(";base64", ignoreCase = true)) {
                Toast.makeText(this, R.string.download_unsupported, Toast.LENGTH_SHORT).show()
                return
            }
            val mimeType = header.substringBefore(';').ifBlank { download.mimeType }
            val encodedPayload = download.url.substring(commaIndex + 1)
            val bytes = Base64.decode(encodedPayload, Base64.DEFAULT)
            if (bytes.size > MAX_DATA_DOWNLOAD_BYTES) {
                Toast.makeText(this, R.string.download_failed, Toast.LENGTH_SHORT).show()
                return
            }

            val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimeType) ?: "bin"
            val rawName = URLUtil.guessFileName(
                "https://$ALLOWED_HOST/download.$ext",
                download.contentDisposition,
                mimeType
            )
            val fileName = sanitizeFileName(rawName)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, fileName)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val uri = contentResolver.insert(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    values
                ) ?: throw IllegalStateException("MediaStore insert returned null")

                contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(bytes)
                }
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                contentResolver.update(uri, values, null, null)
            } else {
                if (ContextCompat.checkSelfPermission(
                        this,
                        Manifest.permission.WRITE_EXTERNAL_STORAGE
                    ) != PackageManager.PERMISSION_GRANTED
                ) {
                    pendingDownload = download
                    storagePermissionLauncher.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                    return
                }
                @Suppress("DEPRECATION")
                val downloadsDir =
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                if (!downloadsDir.exists()) downloadsDir.mkdirs()
                val file = File(downloadsDir, fileName)
                FileOutputStream(file).use { out -> out.write(bytes) }
            }

            Toast.makeText(
                this,
                getString(R.string.download_saved, fileName),
                Toast.LENGTH_SHORT
            ).show()
        } catch (_: Exception) {
            Toast.makeText(this, R.string.download_failed, Toast.LENGTH_SHORT).show()
        }
    }

    private fun sanitizeFileName(rawName: String): String {
        val base = rawName.substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("[\\r\\n\\t\"'<>|:*?]"), "_")
            .trim('.', ' ')
        return base.ifEmpty { "byteai-download" }.take(120)
    }

    private fun isAllowedOrigin(uri: Uri?): Boolean {
        if (uri == null) return false
        val scheme = uri.scheme?.lowercase() ?: return false
        val host = uri.host?.lowercase() ?: return false
        val port = uri.port
        return scheme == "https" && host == ALLOWED_HOST && (port == -1 || port == 443)
    }

    private fun openExternalUrl(uri: Uri) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
            }
            startActivity(intent)
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, R.string.external_link_error, Toast.LENGTH_SHORT).show()
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack() && offlineContainer.visibility != View.VISIBLE) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    private fun hasInternetConnection(): Boolean {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return false
        val activeNetwork = cm.activeNetwork ?: return false
        val capabilities = cm.getNetworkCapabilities(activeNetwork) ?: return false
        return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    private fun registerNetworkCallback() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        connectivityManager = cm
        try {
            val request = NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            cm.registerNetworkCallback(request, networkCallback)
            networkCallbackRegistered = true
        } catch (_: Exception) {
            networkCallbackRegistered = false
        }
    }

    private fun retryConnection() {
        if (!hasInternetConnection()) {
            showOfflineScreen()
            return
        }
        mainFrameLoadFailed = false
        showWebView()
        progressBar.visibility = View.VISIBLE
        if (webView.url.isNullOrBlank()) {
            webView.loadUrl(HOME_URL)
        } else {
            webView.reload()
        }
    }

    private fun showWebView() {
        offlineContainer.visibility = View.GONE
        webView.visibility = View.VISIBLE
    }

    private fun showOfflineScreen() {
        webView.visibility = View.GONE
        offlineContainer.visibility = View.VISIBLE
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    private inner class ByteAIAndroidBridge {
        @JavascriptInterface
        fun signInWithGoogle() {
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                val currentUri = webView.url?.let { runCatching { Uri.parse(it) }.getOrNull() }
                if (!isAllowedOrigin(currentUri)) {
                    Toast.makeText(
                        this@MainActivity,
                        R.string.google_signin_origin_blocked,
                        Toast.LENGTH_LONG
                    ).show()
                    return@post
                }
                startNativeGoogleSignIn()
            }
        }

        @JavascriptInterface
        fun signOut() {
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                val currentUri = webView.url?.let { runCatching { Uri.parse(it) }.getOrNull() }
                if (!isAllowedOrigin(currentUri)) return@post
                lifecycleScope.launch {
                    runCatching {
                        credentialManager.clearCredentialState(ClearCredentialStateRequest())
                    }
                }
            }
        }

        @JavascriptInterface
        fun getAppVersion(): String {
            return JSONObject()
                .put("versionName", BuildConfig.VERSION_NAME)
                .put("versionCode", BuildConfig.VERSION_CODE)
                .put("packageName", BuildConfig.APPLICATION_ID)
                .toString()
        }

        @JavascriptInterface
        fun shareText(title: String?, text: String?): Boolean {
            val content = text?.trim().orEmpty()
            if (content.isEmpty()) return false
            val safeTitle = title?.trim().orEmpty().ifEmpty { "ByteAI" }.take(120)
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                val currentUri = webView.url?.let { runCatching { Uri.parse(it) }.getOrNull() }
                if (!isAllowedOrigin(currentUri)) return@post
                try {
                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_SUBJECT, safeTitle)
                        putExtra(Intent.EXTRA_TITLE, safeTitle)
                        putExtra(Intent.EXTRA_TEXT, content)
                    }
                    startActivity(Intent.createChooser(shareIntent, safeTitle))
                } catch (_: ActivityNotFoundException) {
                    Toast.makeText(this@MainActivity, R.string.external_link_error, Toast.LENGTH_SHORT).show()
                }
            }
            return true
        }

        @JavascriptInterface
        fun openExternalUrl(url: String?) {
            val raw = url?.trim().orEmpty()
            if (raw.isEmpty()) return
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                val currentUri = webView.url?.let { runCatching { Uri.parse(it) }.getOrNull() }
                if (!isAllowedOrigin(currentUri)) return@post
                val uri = runCatching { Uri.parse(raw) }.getOrNull() ?: return@post
                if (uri.scheme?.lowercase() in EXTERNAL_SCHEMES) {
                    openExternalUrl(uri)
                }
            }
        }
    }

    private fun formatCredentialException(e: Throwable): String {
        val className = e::class.java.simpleName.ifBlank { e.javaClass.name }
        val credType = if (e is GetCredentialException) e.type else ""
        val rawMsg = when (e) {
            is GetCredentialException ->
                e.errorMessage?.toString()?.takeIf { it.isNotBlank() }
                    ?: e.message?.takeIf { it.isNotBlank() }
            else -> e.message?.takeIf { it.isNotBlank() }
        }
        val causeMsg = e.cause?.let { cause ->
            val cName = cause::class.java.simpleName.ifBlank { cause.javaClass.name }
            val cText = cause.message?.takeIf { it.isNotBlank() }
            if (cText != null) "$cName: $cText" else cName
        }
        return buildString {
            append(className)
            if (credType.isNotBlank()) append(" [").append(credType).append("]")
            if (!rawMsg.isNullOrBlank()) append(": ").append(rawMsg)
            if (!causeMsg.isNullOrBlank() && (rawMsg == null || !rawMsg.contains(causeMsg))) {
                append(" (cause: ").append(causeMsg).append(")")
            }
        }
    }

    private fun startNativeGoogleSignIn() {
        if (isGoogleSignInInProgress) return
        val webClientId = BuildConfig.GOOGLE_WEB_CLIENT_ID.trim()
        if (webClientId.isEmpty()) {
            deliverGoogleSignInError(
                message = "Missing GOOGLE_WEB_CLIENT_ID (client_type 3 Web client ID).",
                code = "native/missing-client-id",
                showToast = true
            )
            return
        }

        isGoogleSignInInProgress = true
        lifecycleScope.launch {
            try {
                val idToken = requestGoogleIdToken(webClientId)
                deliverGoogleSignInSuccess(idToken)
            } catch (e: GetCredentialCancellationException) {
                deliverGoogleSignInError(
                    message = formatCredentialException(e),
                    code = e.type.ifBlank { "GetCredentialCancellationException" },
                    showToast = true
                )
            } catch (e: NoCredentialException) {
                deliverGoogleSignInError(
                    message = formatCredentialException(e),
                    code = e.type.ifBlank { "NoCredentialException" },
                    showToast = true
                )
            } catch (e: GetCredentialUnsupportedException) {
                deliverGoogleSignInError(
                    message = formatCredentialException(e),
                    code = e.type.ifBlank { "GetCredentialUnsupportedException" },
                    showToast = true
                )
            } catch (e: GetCredentialProviderConfigurationException) {
                deliverGoogleSignInError(
                    message = formatCredentialException(e),
                    code = e.type.ifBlank { "GetCredentialProviderConfigurationException" },
                    showToast = true
                )
            } catch (e: GoogleIdTokenParsingException) {
                deliverGoogleSignInError(
                    message = formatCredentialException(e),
                    code = "GoogleIdTokenParsingException",
                    showToast = true
                )
            } catch (e: GetCredentialException) {
                deliverGoogleSignInError(
                    message = formatCredentialException(e),
                    code = e.type.ifBlank { e::class.java.simpleName },
                    showToast = true
                )
            } catch (e: Throwable) {
                deliverGoogleSignInError(
                    message = formatCredentialException(e),
                    code = e::class.java.simpleName,
                    showToast = true
                )
            } finally {
                isGoogleSignInInProgress = false
            }
        }
    }

    private suspend fun requestGoogleIdToken(webClientId: String): String {
        val signInWithGoogleOption = GetSignInWithGoogleOption.Builder(webClientId).build()
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(signInWithGoogleOption)
            .build()

        val result = credentialManager.getCredential(
            request = request,
            context = this@MainActivity
        )

        val credential = result.credential
        if (credential is CustomCredential &&
            credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
        ) {
            return GoogleIdTokenCredential.createFrom(credential.data).idToken
        }
        throw IllegalStateException("Unexpected credential type: ${credential.type}")
    }

    private fun deliverGoogleSignInSuccess(idToken: String) {
        if (isFinishing || isDestroyed) return
        val currentUri = webView.url?.let { runCatching { Uri.parse(it) }.getOrNull() }
        if (!isAllowedOrigin(currentUri)) {
            Toast.makeText(this, R.string.google_signin_origin_blocked, Toast.LENGTH_LONG).show()
            return
        }
        val payload = JSONObject().put("idToken", idToken).toString()
        webView.evaluateJavascript(
            "window.__byteAINativeGoogleResult && window.__byteAINativeGoogleResult($payload);",
            null
        )
    }

    private fun deliverGoogleSignInError(message: String, code: String, showToast: Boolean) {
        if (isFinishing || isDestroyed) return
        if (showToast) {
            Toast.makeText(this, message, Toast.LENGTH_LONG).show()
        }
        val currentUri = webView.url?.let { runCatching { Uri.parse(it) }.getOrNull() }
        if (!isAllowedOrigin(currentUri)) return
        val payload = JSONObject()
            .put("error", message)
            .put("code", code)
            .toString()
        webView.evaluateJavascript(
            "window.__byteAINativeGoogleResult && window.__byteAINativeGoogleResult($payload);",
            null
        )
    }

    override fun onDestroy() {
        mainHandler.removeCallbacksAndMessages(null)
        if (networkCallbackRegistered) {
            try {
                connectivityManager?.unregisterNetworkCallback(networkCallback)
            } catch (_: Exception) {
                // Ignore if already unregistered
            }
            networkCallbackRegistered = false
        }
        if (downloadReceiverRegistered) {
            try {
                unregisterReceiver(downloadCompleteReceiver)
            } catch (_: Exception) {
                // Ignore if already unregistered
            }
            downloadReceiverRegistered = false
        }
        pendingApkDownloadIds.clear()
        pendingAudioPermissionRequest?.deny()
        pendingAudioPermissionRequest = null
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null

        webView.removeJavascriptInterface(JS_BRIDGE_NAME)
        webView.stopLoading()
        (webView.parent as? android.view.ViewGroup)?.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }
}
