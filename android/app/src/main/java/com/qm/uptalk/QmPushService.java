package com.qm.uptalk;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * 서버(Supabase Edge Function 'push')가 보낸 새 메시지 푸시를 받는다.
 * 앱을 완전히 닫아도(최근 앱에서 밀어 없애도) 안드로이드가 이 서비스를 깨워 알림을 띄운다.
 * 화면을 보고 있을 때는 앱 안 실시간 연결이 알아서 알리므로 여기서는 건너뛴다.
 */
public class QmPushService extends FirebaseMessagingService {
    /** 앱 화면이 앞에 떠 있는지 (MainActivity 가 알려 준다) */
    static volatile boolean appVisible = false;

    @Override
    public void onMessageReceived(RemoteMessage msg) {
        Map<String, String> d = msg.getData();
        if (d == null || d.isEmpty() || appVisible) return;
        if (QmNotifyPlugin.muted(this, d.get("roomId"))) return;
        QmNotifyPlugin.post(this, d);
    }

    @Override
    public void onNewToken(String token) {
        // 새 주소는 다음에 앱을 열 때 화면 코드가 pushToken() 으로 받아 서버에 올린다
        getSharedPreferences(QmNotifyPlugin.PREFS, 0).edit().putString("fcm_token", token).apply();
    }
}
