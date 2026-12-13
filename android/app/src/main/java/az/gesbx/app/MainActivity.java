package az.gesbx.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final int WEBRTC_PERMISSION_REQUEST = 1001;
    private static final int GEO_PERMISSION_REQUEST = 1002;

    private PermissionRequest pendingWebRtc;
    private GeolocationPermissions.Callback pendingGeo;
    private String pendingGeoOrigin;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PlayIntegrityPlugin.class);
        registerPlugin(NativeSharePlugin.class);
        registerPlugin(CallAudioPlugin.class);
        registerPlugin(PushBridgePlugin.class);
        registerPlugin(NativeDownloadsPlugin.class);
        super.onCreate(savedInstanceState);
        createPushNotificationChannels();
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        applyIncomingCallWindow(getIntent());
        loadNotificationRoute(getIntent());
        getWindow().setStatusBarColor(Color.parseColor("#020617"));
        getWindow().setNavigationBarColor(Color.parseColor("#020617"));
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        WindowInsetsControllerCompat insets = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        insets.setAppearanceLightStatusBars(false);
        insets.setAppearanceLightNavigationBars(false);
    }

    private void createPushNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        NotificationChannel social = new NotificationChannel(
            "gesbx_social_v2", "GESBX mesaj və bildirişlər", NotificationManager.IMPORTANCE_HIGH
        );
        social.setDescription("Yeni mesajlar, izləyicilər, bəyənmələr və rəylər");
        social.enableVibration(true);
        NotificationChannel calls = new NotificationChannel(
            "gesbx_calls_v2", "GESBX gələn zənglər", NotificationManager.IMPORTANCE_HIGH
        );
        calls.setDescription("GESBX səsli və video zəngləri");
        calls.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
        calls.enableVibration(true);
        manager.createNotificationChannel(social);
        manager.createNotificationChannel(calls);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        applyIncomingCallWindow(intent);
        loadNotificationRoute(intent);
    }

    private void applyIncomingCallWindow(Intent intent) {
        boolean incomingCall = intent != null && intent.getBooleanExtra("gesbx_incoming_call", false);
        if (incomingCall) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(true);
                setTurnScreenOn(true);
            } else {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
            }
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(false);
                setTurnScreenOn(false);
            }
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        }
    }

    private void loadNotificationRoute(Intent intent) {
        if (intent == null) return;

        String url = null;
        if (intent.getData() != null && "gesbx.vercel.app".equals(intent.getData().getHost())) {
            url = intent.getData().toString();
        } else {
            // FCM system-rendered notifications deliver custom data fields as
            // Activity extras when tapped. Preserve the call session identifier
            // so the web ZIM listener can match the invitation after app startup.
            String route = intent.getStringExtra("route");
            if (route != null && route.startsWith("/") && !route.startsWith("//")) {
                Uri.Builder destination = Uri.parse("https://gesbx.vercel.app" + route).buildUpon();
                String type = intent.getStringExtra("type");
                if ("call".equals(type)) {
                    String callRef = intent.getStringExtra("targetId");
                    String eventId = intent.getStringExtra("eventId");
                    String callerName = intent.getStringExtra("senderName");
                    String callType = intent.getStringExtra("callType");
                    if (callRef != null && !callRef.trim().isEmpty()) {
                        destination.appendQueryParameter("gesbx_call_id", callRef);
                    }
                    if (eventId != null) destination.appendQueryParameter("gesbx_call_event", eventId);
                    intent.putExtra("gesbx_incoming_call", true);
                    intent.putExtra("gesbx_caller_name", callerName == null ? "İstifadəçi" : callerName);
                    intent.putExtra("gesbx_call_type", callType == null ? "voice" : callType);
                    applyIncomingCallWindow(intent);
                }
                url = destination.build().toString();
            }
        }
        if (url == null) return;

        final String targetUrl = url;
        getWindow().getDecorView().post(() -> {
            Bridge bridge = getBridge();
            if (bridge != null && bridge.getWebView() != null) bridge.getWebView().loadUrl(targetUrl);
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        NativeDownloadsPlugin.resumePendingInstall(this);
    }

    @Override
    public void onStart() {
        super.onStart();
        configureWebView();
    }

    private void configureWebView() {
        Bridge bridge = getBridge();
        if (bridge == null) return;
        WebView webView = bridge.getWebView();
        if (webView == null) return;

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setGeolocationEnabled(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setBackgroundColor(Color.parseColor("#020617"));

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            cookies.setAcceptThirdPartyCookies(webView, true);
        }

        webView.setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> handleWebRtcRequest(request));
            }

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                handleGeoPrompt(origin, callback);
            }
        });
    }

    private void handleWebRtcRequest(PermissionRequest request) {
        pendingWebRtc = request;
        List<String> needed = new ArrayList<>();
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)
                    && ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                    != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.RECORD_AUDIO);
            }
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)
                    && ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
                    != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.CAMERA);
            }
        }
        if (needed.isEmpty()) {
            request.grant(request.getResources());
            pendingWebRtc = null;
            return;
        }
        ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), WEBRTC_PERMISSION_REQUEST);
    }

    private void handleGeoPrompt(String origin, GeolocationPermissions.Callback callback) {
        boolean fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        if (fine || coarse) {
            callback.invoke(origin, true, false);
            return;
        }
        pendingGeo = callback;
        pendingGeoOrigin = origin;
        ActivityCompat.requestPermissions(
                this,
                new String[] {
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION
                },
                GEO_PERMISSION_REQUEST);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == WEBRTC_PERMISSION_REQUEST && pendingWebRtc != null) {
            boolean granted = grantResults.length > 0;
            for (int result : grantResults) {
                if (result != PackageManager.PERMISSION_GRANTED) granted = false;
            }
            if (granted) {
                pendingWebRtc.grant(pendingWebRtc.getResources());
            } else {
                pendingWebRtc.deny();
            }
            pendingWebRtc = null;
        }
        if (requestCode == GEO_PERMISSION_REQUEST && pendingGeo != null) {
            boolean granted = false;
            for (int result : grantResults) {
                if (result == PackageManager.PERMISSION_GRANTED) granted = true;
            }
            pendingGeo.invoke(pendingGeoOrigin, granted, false);
            pendingGeo = null;
            pendingGeoOrigin = null;
        }
    }
}
