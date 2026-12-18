package com.qm.uptalk;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** 자동으로 받은 새 화면이 3번 연속 제대로 뜨지 않으면 앱에 들어 있던 원래 화면으로 되돌린다 */
    private void guardHotUi() {
        android.content.SharedPreferences up = getSharedPreferences(QmUpdatePlugin.PREFS, 0);
        android.content.SharedPreferences cap = getSharedPreferences(com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, 0);
        String path = cap.getString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, null);
        if (path == null) return;
        boolean bad = !new java.io.File(path, "index.html").exists();
        if (!up.getBoolean("ui_ok", false)) {
            int tries = up.getInt("ui_tries", 0) + 1;
            up.edit().putInt("ui_tries", tries).apply();
            if (tries > 3) bad = true;
        }
        if (bad) {
            cap.edit().remove(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH).apply();
            up.edit().remove("ui_build").putBoolean("ui_ok", true).putInt("ui_tries", 0).apply();
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(QmWidgetPlugin.class);
        registerPlugin(QmNotifyPlugin.class);
        registerPlugin(QmUpdatePlugin.class);
        registerPlugin(QmSharePlugin.class);
        registerPlugin(QmClipPlugin.class);
        registerPlugin(QmNavPlugin.class);
        registerPlugin(QmPhotoPlugin.class);
        guardHotUi();
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // 앱을 내려놓아도 메시지 알림이 오도록 연결 유지 서비스 시작
        try {
            androidx.core.content.ContextCompat.startForegroundService(this, new android.content.Intent(this, KeepAliveService.class));
        } catch (Exception ignored) {}
        if (savedInstanceState == null) QmSharePlugin.handle(this, getIntent());
    }

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        QmSharePlugin.handle(this, intent);
    }
}
