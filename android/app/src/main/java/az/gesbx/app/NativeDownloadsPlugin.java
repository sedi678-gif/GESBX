package az.gesbx.app;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Environment;
import android.provider.Settings;
import android.webkit.URLUtil;

import androidx.core.content.ContextCompat;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.JSObject;

@CapacitorPlugin(name = "NativeDownloads")
public final class NativeDownloadsPlugin extends Plugin {
    private static volatile long activeDownloadId = -1L;
    private static volatile Uri pendingInstallUri;
    private BroadcastReceiver downloadReceiver;

    @Override
    public void load() {
        super.load();
        downloadReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
                long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                if (id != activeDownloadId) return;
                DownloadManager manager = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
                if (manager == null) return;
                DownloadManager.Query query = new DownloadManager.Query().setFilterById(id);
                try (android.database.Cursor cursor = manager.query(query)) {
                    if (cursor == null || !cursor.moveToFirst()) return;
                    int statusColumn = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                    if (statusColumn < 0 || cursor.getInt(statusColumn) != DownloadManager.STATUS_SUCCESSFUL) return;
                    Uri uri = manager.getUriForDownloadedFile(id);
                    if (uri != null) openInstallerOrSettings(getActivity(), uri);
                } catch (Exception error) {
                    android.util.Log.e("GESBX", "APK download completion failed", error);
                }
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        ContextCompat.registerReceiver(getContext(), downloadReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @PluginMethod
    public void downloadApk(PluginCall call) {
        String url = call.getString("url", "").trim();
        String requestedName = call.getString("fileName", "GESBX.apk");
        if (url.isEmpty() || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("APK yükləmə bağlantısı etibarlı deyil.");
            return;
        }
        String name = requestedName == null ? "GESBX.apk" : requestedName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!name.toLowerCase().endsWith(".apk")) name += ".apk";
        try {
            DownloadManager manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) {
                call.reject("Android yükləmə xidməti əlçatan deyil.");
                return;
            }
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
            request.setTitle(name);
            request.setDescription("GESBX APK faylı Yükləmələr qovluğuna endirilir");
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setAllowedOverMetered(true);
            request.setAllowedOverRoaming(false);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            activeDownloadId = manager.enqueue(request);
            JSObject result = new JSObject();
            result.put("downloadId", activeDownloadId);
            result.put("fileName", name);
            result.put("folder", "Downloads");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("APK Yükləmələr qovluğuna endirilə bilmədi.", error);
        }
    }

    private static void openInstallerOrSettings(android.app.Activity activity, Uri uri) {
        if (activity == null) return;
        pendingInstallUri = uri;
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O
                && !activity.getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(settings);
            return;
        }
        launchInstaller(activity, uri);
    }

    private static void launchInstaller(android.app.Activity activity, Uri uri) {
        try {
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(uri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(install);
            pendingInstallUri = null;
        } catch (Exception error) {
            android.util.Log.e("GESBX", "Could not open Android package installer", error);
        }
    }

    public static void resumePendingInstall(android.app.Activity activity) {
        Uri uri = pendingInstallUri;
        if (uri == null || activity == null) return;
        if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O
                || activity.getPackageManager().canRequestPackageInstalls()) {
            launchInstaller(activity, uri);
        }
    }
}