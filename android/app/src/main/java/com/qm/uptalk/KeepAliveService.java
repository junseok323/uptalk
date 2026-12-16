package com.qm.uptalk;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * 앱을 내려놓아도 메시지 연결이 끊기지 않게 하는 서비스.
 * 안드로이드는 화면에서 내려간 앱을 몇 초 뒤 얼려 버려서, 이게 없으면 새 메시지 알림이 오지 않는다.
 * 알림창에 '새 메시지를 기다리는 중' 이 조용히(소리·진동 없이) 표시된다.
 */
public class KeepAliveService extends Service {
    static final String CHANNEL = "qm_bg";

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "메시지 연결 유지", NotificationManager.IMPORTANCE_MIN);
            ch.setDescription("앱을 내려놓아도 새 메시지 알림을 받도록 연결을 유지해요. 이 알림은 숨겨도 돼요.");
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
        }
        android.app.Notification n = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_uptalk)
            .setColor(0xFFFFC000)
            .setContentTitle("큐엠톡")
            .setContentText("새 메시지를 기다리는 중")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setContentIntent(QmNotifyPlugin.openIntent(this, "", 2))
            .build();
        try {
            ServiceCompat.startForeground(this, 7, n,
                Build.VERSION.SDK_INT >= 34 ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE : 0);
        } catch (Exception e) {
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
