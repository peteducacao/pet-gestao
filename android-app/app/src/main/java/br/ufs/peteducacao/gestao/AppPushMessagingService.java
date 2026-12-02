package br.ufs.peteducacao.gestao;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public class AppPushMessagingService extends FirebaseMessagingService {
    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        // A associação à conta depende da sessão autenticada na WebView.
        // O novo token será associado na próxima abertura do aplicativo.
        getSharedPreferences("pet_push", MODE_PRIVATE).edit()
                .putString("latest_token", token).apply();
    }

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        final java.util.Map<String, String> data = remoteMessage.getData();
        String title = data.get("title"), body = data.get("body"), route = data.get("route");
        if (title == null || title.trim().isEmpty()) title = "PET Gestão";
        if (body == null) body = "Você tem uma atualização.";
        if (title.length() > 90) title = title.substring(0, 90);
        if (body.length() > 220) body = body.substring(0, 220);
        if (route == null || !route.matches("^(/inicio|/minhas-pendencias|/meus-lembretes|/atividade/[A-Za-z0-9_-]{1,100})$")) route = null;

        Intent intent = new Intent(this, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP |
                        Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (route != null) intent.putExtra("pet_route", route);
        String slotId = data.get("slotId"), alarmToken = data.get("alarmToken");
        boolean alarm = "personal_alarm".equals(data.get("kind")) && slotId != null && alarmToken != null
                && slotId.matches("[a-fA-F0-9-]{36}") && alarmToken.matches("[a-fA-F0-9-]{36}");
        if ("personal_alarm".equals(data.get("kind"))) {
            // Firebase pode entregar uma mensagem que já perdeu a validade no servidor.
            if (!alarm || !AlarmActionReceiver.isActive(this, slotId, alarmToken)) return;
        }
        int requestCode = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
        PendingIntent pending = PendingIntent.getActivity(this, requestCode, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        MainActivity.configureNotificationChannel(this);
        Notification.Builder builder = new Notification.Builder(this, "pet_gestao_avisos")
                .setSmallIcon(R.drawable.ic_stat_notification)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setColor(Color.rgb(103, 38, 184))
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(pending);
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (alarm) {
            String interval = data.get("alarmMinutes");
            String summary = "Repetir até confirmar";
            if (interval != null && interval.matches("1|2|5|10|15|30")) {
                summary = "A cada " + interval + ("1".equals(interval) ? " minuto" : " minutos");
            }
            builder.setSubText("Modo alarme")
                    .setStyle(new Notification.BigTextStyle().setBigContentTitle(title)
                            .bigText(body).setSummaryText(summary))
                    .setOnlyAlertOnce(false)
                    .setShowWhen(true)
                    .setWhen(System.currentTimeMillis());
            builder.addAction(new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this, android.R.drawable.checkbox_on_background), "Confirmar",
                    AlarmActionReceiver.pending(this, slotId, alarmToken, "confirm")).build());
            builder.addAction(new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this, android.R.drawable.ic_menu_recent_history), "Adiar 5 min",
                    AlarmActionReceiver.pending(this, slotId, alarmToken, "snooze")).build());
            if (manager != null) {
                // Uma nova entrega deve alertar, não apenas atualizar silenciosamente o cartão anterior.
                String tag = "personal_alarm_" + slotId;
                manager.cancel(tag, 1);
                manager.notify(tag, 1, builder.build());
            }
        } else if (manager != null) manager.notify(requestCode, builder.build());
    }
}
