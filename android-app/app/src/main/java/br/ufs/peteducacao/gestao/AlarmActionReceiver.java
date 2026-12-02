package br.ufs.peteducacao.gestao;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Ação restrita a uma ocorrência; não utiliza nem guarda a senha da conta. */
public class AlarmActionReceiver extends BroadcastReceiver {
    static PendingIntent pending(Context context, String slotId, String token, String action) {
        Intent intent = new Intent(context, AlarmActionReceiver.class);
        intent.setData(Uri.parse("petgestao://alarm/" + slotId + "/" + token + "/" + action));
        intent.putExtra("slotId", slotId);
        intent.putExtra("token", token);
        intent.putExtra("action", action);
        return PendingIntent.getBroadcast(context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static boolean isActive(Context context, String slotId, String token) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL("https://pet-gestao.pet-educacao.workers.dev/api/v1/personal-reminders/alarm-action");
            connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(2500);
            connection.setReadTimeout(2500);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            byte[] bytes = new JSONObject().put("slotId", slotId).put("token", token)
                    .put("action", "check").toString().getBytes(StandardCharsets.UTF_8);
            try (java.io.OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            if (connection.getResponseCode() != 200) return false;
            try (java.io.InputStream input = connection.getInputStream()) {
                java.io.ByteArrayOutputStream result = new java.io.ByteArrayOutputStream();
                byte[] buffer = new byte[512];
                int read;
                while ((read = input.read(buffer)) != -1 && result.size() < 4096) result.write(buffer, 0, read);
                return new JSONObject(result.toString("UTF-8")).optBoolean("active", false);
            }
        } catch (Exception ignored) {
            // Não mostrar um aviso possivelmente cancelado; o próximo ciclo tenta de novo.
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
    @Override public void onReceive(Context context, Intent intent) {
        String slotId = intent.getStringExtra("slotId"), token = intent.getStringExtra("token"),
                action = intent.getStringExtra("action");
        if (slotId == null || token == null || !slotId.matches("[a-fA-F0-9-]{36}") ||
            !token.matches("[a-fA-F0-9-]{36}") ||
            (!"confirm".equals(action) && !"snooze".equals(action))) return;
        PendingResult pending = goAsync();
        new Thread(() -> {
            boolean ok = false;
            HttpURLConnection connection = null;
            try {
                URL url = new URL("https://pet-gestao.pet-educacao.workers.dev/api/v1/personal-reminders/alarm-action");
                connection = (HttpURLConnection) url.openConnection();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(3000);
                connection.setReadTimeout(4000);
                connection.setRequestMethod("POST");
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                byte[] bytes = new JSONObject().put("slotId", slotId).put("token", token)
                        .put("action", action).toString().getBytes(StandardCharsets.UTF_8);
                try (java.io.OutputStream out = connection.getOutputStream()) { out.write(bytes); }
                int code = connection.getResponseCode();
                ok = code >= 200 && code < 300;
                if (ok) {
                    NotificationManager manager = context.getSystemService(NotificationManager.class);
                    if (manager != null) manager.cancel("personal_alarm_" + slotId, 1);
                }
            } catch (Exception ignored) {
                // Mantém a notificação para nova tentativa quando a rede voltar.
            } finally {
                if (connection != null) connection.disconnect();
                final String message = ok ? ("confirm".equals(action) ? "Lembrete confirmado." : "Adiado por 5 minutos.") : "Não foi possível concluir. Tente novamente.";
                new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(context, message, Toast.LENGTH_SHORT).show());
                pending.finish();
            }
        }).start();
    }
}
