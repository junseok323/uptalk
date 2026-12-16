package com.qm.uptalk;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(QmWidgetPlugin.class);
        registerPlugin(QmNotifyPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // 앱을 내려놓아도 메시지 알림이 오도록 연결 유지 서비스 시작
        try {
            androidx.core.content.ContextCompat.startForegroundService(this, new android.content.Intent(this, KeepAliveService.class));
        } catch (Exception ignored) {}
    }
}
