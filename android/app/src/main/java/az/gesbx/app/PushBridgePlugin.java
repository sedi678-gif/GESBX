package az.gesbx.app;

import android.Manifest;
import android.os.Build;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.Context;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.messaging.FirebaseMessaging;
import androidx.core.app.NotificationManagerCompat;

@CapacitorPlugin(
    name = "PushBridge",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class PushBridgePlugin extends Plugin {
    @PluginMethod
    public void requestPermission(PluginCall call) {
        boolean runtimeGranted = Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        boolean notificationsEnabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        if (runtimeGranted) {
            JSObject result = new JSObject();
            result.put("granted", runtimeGranted && notificationsEnabled);
            result.put("notificationsEnabled", notificationsEnabled);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        boolean runtimeGranted = Build.VERSION.SDK_INT < 33 ||
            getPermissionState("notifications") == com.getcapacitor.PermissionState.GRANTED;
        boolean notificationsEnabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        JSObject result = new JSObject();
        result.put("granted", runtimeGranted && notificationsEnabled);
        result.put("notificationsEnabled", notificationsEnabled);
        call.resolve(result);
    }


    // Read notification state without triggering another Android permission prompt.
    @PluginMethod
    public void checkPermission(PluginCall call) {
        boolean runtimeGranted = Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
        boolean notificationsEnabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        JSObject result = new JSObject();
        result.put("granted", runtimeGranted && notificationsEnabled);
        result.put("notificationsEnabled", notificationsEnabled);
        call.resolve(result);
    }

    @PluginMethod
    public void requestFullScreenPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 34) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        NotificationManager manager = (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null && manager.canUseFullScreenIntent()) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        Intent settings = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
        settings.setData(Uri.parse("package:" + getContext().getPackageName()));
        getActivity().startActivity(settings);
        JSObject result = new JSObject();
        result.put("granted", false);
        result.put("openedSettings", true);
        call.resolve(result);
    }


    @PluginMethod
    public void cancelCallNotification(PluginCall call) {
        String eventId = call.getString("eventId", "");
        if (eventId != null && !eventId.isEmpty()) {
            NotificationManagerCompat.from(getContext()).cancel(Math.abs(eventId.hashCode()));
        }
        call.resolve();
    }


    @PluginMethod
    public void clearCallWindow(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                getActivity().setShowWhenLocked(false);
                getActivity().setTurnScreenOn(false);
            }
            getActivity().getWindow().clearFlags(
                android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                    | android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            );
        });
        call.resolve();
    }

    @PluginMethod
    public void getToken(PluginCall call) {
        FirebaseMessaging.getInstance().getToken()
            .addOnSuccessListener(token -> {
                JSObject result = new JSObject();
                result.put("token", token);
                call.resolve(result);
            })
            .addOnFailureListener(error -> call.reject("FCM_TOKEN_UNAVAILABLE", error));
    }
}
