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

    private final android.os.Handler blankH = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable blankCheck = this::checkBlank;

    /** 받은 화면을 다 읽었는데도 비어 있으면(하얀 화면) 다시 열기를 기다리지 않고 바로 원래 화면으로 되돌린다 */
    private void checkBlank() {
        android.content.SharedPreferences cap = getSharedPreferences(com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, 0);
        String path = cap.getString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, null);
        if (path == null || path.isEmpty() || getBridge() == null) return;
        getBridge().getWebView().evaluateJavascript(
            "document.readyState!=='complete'?'wait':(document.getElementById('root')||{}).childElementCount?'ok':'blank'",
            (r) -> {
                if (isFinishing() || isDestroyed()) return;
                if ("\"wait\"".equals(r)) { blankH.removeCallbacks(blankCheck); blankH.postDelayed(blankCheck, 5000); return; }
                if (!"\"blank\"".equals(r)) return;
                android.content.SharedPreferences up = getSharedPreferences(QmUpdatePlugin.PREFS, 0);
                long build = up.getLong("ui_build", 0);
                int n = up.getLong("ui_bad", 0) == build ? up.getInt("ui_bad_n", 0) + 1 : 1;
                cap.edit().remove(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH).apply();
                up.edit().putLong("ui_bad", build).putInt("ui_bad_n", n).remove("ui_build").remove("ui_ready").putBoolean("ui_ok", true).putInt("ui_tries", 0).apply();
                getBridge().setServerAssetPath(com.getcapacitor.Bridge.DEFAULT_WEB_ASSET_DIR);
            });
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
        registerPlugin(QmShortcutPlugin.class);
        guardHotUi();
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // 앱을 내려놓아도 메시지 알림이 오도록 연결 유지 서비스 시작
        try {
            androidx.core.content.ContextCompat.startForegroundService(this, new android.content.Intent(this, KeepAliveService.class));
        } catch (Exception ignored) {}
        if (savedInstanceState == null) QmSharePlugin.handle(this, getIntent());
        askNoBatteryLimit();
    }

    /**
     * 배터리 최적화에서 빼 달라고 한 번 묻는다 ("백그라운드에서 항상 실행 허용").
     * 이게 켜져 있으면 화면을 끄고 한참 지나면 안드로이드가 앱을 재워서 메시지·사진 연결이 끊긴다.
     * 거절하면 다시 묻지 않는다 (설정 > 앱 > 큐엠톡 > 배터리 에서 바꿀 수 있다).
     */
    private void askNoBatteryLimit() {
        try {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
            if (pm == null || pm.isIgnoringBatteryOptimizations(getPackageName())) return;
            android.content.SharedPreferences up = getSharedPreferences(QmUpdatePlugin.PREFS, 0);
            if (up.getBoolean("asked_battery", false)) return;
            up.edit().putBoolean("asked_battery", true).apply();
            android.content.Intent i = new android.content.Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            i.setData(android.net.Uri.parse("package:" + getPackageName()));
            startActivity(i);
        } catch (Exception ignored) {}
    }

    @Override
    public void onResume() {
        super.onResume();
        QmPushService.appVisible = true;
        blankH.removeCallbacks(blankCheck);
        blankH.postDelayed(blankCheck, 6000);
    }

    @Override
    public void onPause() {
        QmPushService.appVisible = false;
        blankH.removeCallbacks(blankCheck);
        super.onPause();
    }

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        QmSharePlugin.handle(this, intent);
    }
}
