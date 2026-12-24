package az.gesbx.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.android.play.core.integrity.IntegrityManagerFactory;
import com.google.android.play.core.integrity.StandardIntegrityManager;

@CapacitorPlugin(name = "PlayIntegrity")
public final class PlayIntegrityPlugin extends Plugin {
    private static final long CLOUD_PROJECT_NUMBER = 810938425668L;
    private StandardIntegrityManager.StandardIntegrityTokenProvider tokenProvider;

    @PluginMethod
    public synchronized void checkAccount(PluginCall call) {
        String uid = call.getString("uid", "");
        android.content.SharedPreferences prefs = getContext().getSharedPreferences("gesbx_account", 0);
        String owner = prefs.getString("owner", "");
        boolean allowed = owner.isEmpty() || owner.equals(uid);
        if (allowed && owner.isEmpty() && !uid.isEmpty() && Boolean.TRUE.equals(call.getBoolean("bind", false))) {
            if (!prefs.edit().putString("owner", uid).commit()) {
                call.reject("Hesab cihazda saxlanmadı.");
                return;
            }
        }
        JSObject result = new JSObject();
        result.put("allowed", allowed);
        result.put("bound", !owner.isEmpty());
        result.put("debug", (getContext().getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        call.resolve(result);
    }

    // Scoped to this app signing key and Android user. Never expose the raw ID.
    @PluginMethod
    public void deviceKey(PluginCall call) {
        try {
            String id = android.provider.Settings.Secure.getString(
                getContext().getContentResolver(), android.provider.Settings.Secure.ANDROID_ID);
            if (id == null || id.isEmpty() || "9774d56d682e549c".equalsIgnoreCase(id)) {
                call.reject("Cihaz tanınmadı.");
                return;
            }
            byte[] digest = java.security.MessageDigest.getInstance("SHA-256")
                .digest(("az.gesbx.app:v1:" + id).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            JSObject result = new JSObject();
            result.put("key", android.util.Base64.encodeToString(digest,
                android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP | android.util.Base64.NO_PADDING));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Cihaz yoxlanmadı.", error);
        }
    }

    @PluginMethod
    public void requestToken(PluginCall call) {
        String requestHash = call.getString("requestHash", "").trim();
        if (requestHash.length() < 16 || requestHash.length() > 500) {
            call.reject("Etibarlı Play Integrity requestHash tələb olunur.");
            return;
        }

        if (tokenProvider != null) {
            requestFromProvider(call, requestHash);
            return;
        }

        try {
            StandardIntegrityManager manager = IntegrityManagerFactory.createStandard(getContext());
            StandardIntegrityManager.PrepareIntegrityTokenRequest prepareRequest =
                StandardIntegrityManager.PrepareIntegrityTokenRequest.builder()
                    .setCloudProjectNumber(CLOUD_PROJECT_NUMBER)
                    .build();
            manager.prepareIntegrityToken(prepareRequest)
                .addOnSuccessListener(provider -> {
                    tokenProvider = provider;
                    requestFromProvider(call, requestHash);
                })
                .addOnFailureListener(error -> call.reject("Play Integrity hazırlana bilmədi.", error));
        } catch (Exception error) {
            call.reject("Play Integrity başladılmadı.", error);
        }
    }

    private void requestFromProvider(PluginCall call, String requestHash) {
        try {
            StandardIntegrityManager.StandardIntegrityTokenRequest tokenRequest =
                StandardIntegrityManager.StandardIntegrityTokenRequest.builder()
                    .setRequestHash(requestHash)
                    .build();
            Task<StandardIntegrityManager.StandardIntegrityToken> task = tokenProvider.request(tokenRequest);
            task.addOnSuccessListener(result -> {
                JSObject response = new JSObject();
                response.put("token", result.token());
                call.resolve(response);
            });
            task.addOnFailureListener(error -> {
                tokenProvider = null;
                call.reject("Play Integrity hökmü alınmadı.", error);
            });
        } catch (Exception error) {
            tokenProvider = null;
            call.reject("Play Integrity sorğusu uğursuz oldu.", error);
        }
    }
}
