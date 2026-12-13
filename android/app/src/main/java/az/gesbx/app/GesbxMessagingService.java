package az.gesbx.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class GesbxMessagingService extends FirebaseMessagingService {
    private static final String SOCIAL_CHANNEL = "gesbx_social_v2";
    private static final String CALL_CHANNEL = "gesbx_calls_v2";

    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        getSharedPreferences("gesbx_push", MODE_PRIVATE).edit().putString("fcm_token", token).apply();
    }

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Map<String, String> data = remoteMessage.getData();
        if (data == null || data.isEmpty()) return;

        String type = value(data, "type", "message");
        boolean call = "call".equals(type);
        String title = value(data, "title", "GESBX");
        String body = value(data, "body", "Yeni bildirişiniz var.");
        String route = value(data, "route", call ? "/messages" : "/notifications");
        if (!route.startsWith("/") || route.startsWith("//")) route = call ? "/messages" : "/notifications";
        String eventId = value(data, "eventId", String.valueOf(System.currentTimeMillis()));

        createChannels();
        Intent open = new Intent(this, MainActivity.class);
        open.setAction(Intent.ACTION_VIEW);
        open.setData(Uri.parse("https://gesbx.vercel.app" + route));
        open.putExtra("gesbx_notification_type", type);
        open.putExtra("gesbx_notification_event", eventId);
        if (call) {
            open.putExtra("gesbx_incoming_call", true);
            open.putExtra("gesbx_caller_name", value(data, "senderName", "İstifadəçi"));
            open.putExtra("gesbx_call_type", value(data, "callType", "voice"));
        }
        open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);

        int requestCode = Math.abs(eventId.hashCode());
        PendingIntent contentIntent = PendingIntent.getActivity(
            this, requestCode, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        PendingIntent answerIntent = null;
        PendingIntent rejectIntent = null;
        if (call) {
            String callRef = value(data, "targetId", eventId);
            Intent answer = new Intent(this, MainActivity.class);
            answer.setAction(Intent.ACTION_VIEW);
            answer.setData(Uri.parse("https://gesbx.vercel.app/messages?gesbx_call_action=accept&gesbx_call_id=" + Uri.encode(callRef)));
            answer.putExtra("gesbx_incoming_call", true);
            answer.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            answerIntent = PendingIntent.getActivity(this, requestCode + 1, answer,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

            Intent reject = new Intent(this, MainActivity.class);
            reject.setAction(Intent.ACTION_VIEW);
            reject.setData(Uri.parse("https://gesbx.vercel.app/messages?gesbx_call_action=reject&gesbx_call_id=" + Uri.encode(callRef)));
            reject.putExtra("gesbx_incoming_call", true);
            reject.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            rejectIntent = PendingIntent.getActivity(this, requestCode + 2, reject,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, call ? CALL_CHANNEL : SOCIAL_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_gesbx)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(contentIntent)
            .setAutoCancel(!call)
            .setColor(Color.rgb(34, 211, 238))
            .setPriority(call ? NotificationCompat.PRIORITY_MAX : NotificationCompat.PRIORITY_HIGH)
            .setCategory(call ? NotificationCompat.CATEGORY_CALL : NotificationCompat.CATEGORY_SOCIAL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDefaults(NotificationCompat.DEFAULT_ALL);

        if (call) {
            builder.setOngoing(true)
                .setFullScreenIntent(contentIntent, true)
                .setTimeoutAfter(185_000)
                .addAction(R.drawable.ic_stat_gesbx, "Cavab ver", answerIntent)
                .addAction(R.drawable.ic_stat_gesbx, "Rədd et", rejectIntent);
        }

        try {
            NotificationManagerCompat.from(this).notify(requestCode, builder.build());
        } catch (SecurityException denied) {
            android.util.Log.w("GESBX Push", "Notification permission is not granted", denied);
        }
    }

    private void createChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel social = new NotificationChannel(
            SOCIAL_CHANNEL, "GESBX sosial bildirişləri", NotificationManager.IMPORTANCE_HIGH
        );
        social.setDescription("İzləyici, bəyənmə, rəy və mesaj bildirişləri");
        NotificationChannel calls = new NotificationChannel(
            CALL_CHANNEL, "GESBX gələn zənglər", NotificationManager.IMPORTANCE_HIGH
        );
        calls.setDescription("Gələn səsli və video zənglər");
        calls.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        calls.enableVibration(true);
        manager.createNotificationChannel(social);
        manager.createNotificationChannel(calls);
    }

    private String value(Map<String, String> data, String key, String fallback) {
        String value = data.get(key);
        return value == null || value.trim().isEmpty() ? fallback : value.trim();
    }
}
