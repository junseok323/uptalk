package com.qm.uptalk;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * 자동 업데이트.
 * 1) 화면(웹 화면 index.html 한 파일)은 새로 받아 두었다가 앱이 뒤로 갈 때 바꿔 끼운다. 재설치 없음.
 *    새 화면이 3번 연속 제대로 뜨지 않으면 원래 화면으로 되돌린다(MainActivity).
 * 2) 앱 본체(네이티브)가 바뀐 경우에만 APK 를 받아 설치 창을 띄운다. 설치 버튼 한 번은 안드로이드 규칙상 필요.
 */
@CapacitorPlugin(name = "QmUpdate")
public class QmUpdatePlugin extends Plugin {

    /** 이 APK 의 네이티브 기능 단계. 위젯·알림·업데이트 같은 Java 코드가 바뀌면 올린다. */
    public static final int NATIVE = 11;
    static final String PREFS = "qm_update";

    @PluginMethod
    public void info(PluginCall call) {
        SharedPreferences p = getContext().getSharedPreferences(PREFS, 0);
        JSObject r = new JSObject();
        r.put("native", NATIVE);
        r.put("uiBuild", p.getLong("ui_build", 0));
        r.put("play", BuildConfig.PLAY);
        call.resolve(r);
    }

    private static void download(String url, File out, int min) throws Exception {
        HttpURLConnection c = null;
        for (int hop = 0; hop < 6; hop++) {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) { url = c.getHeaderField("Location"); c.disconnect(); continue; }
            if (code != 200) throw new Exception("HTTP " + code);
            break;
        }
        File tmp = new File(out.getPath() + ".part");
        try (InputStream in = c.getInputStream(); FileOutputStream os = new FileOutputStream(tmp)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
        }
        if (tmp.length() < min) { tmp.delete(); throw new Exception("파일이 너무 작아요"); }
        if (out.exists()) out.delete();
        if (!tmp.renameTo(out)) throw new Exception("저장 실패");
    }

    /** 새 화면 받아 두기 (적용은 apply 또는 다음 실행 때) */
    @PluginMethod
    public void fetchUi(PluginCall call) {
        String url = call.getString("url");
        long build = call.getLong("build", 0L);
        Context ctx = getContext();
        new Thread(() -> {
            try {
                File dir = new File(ctx.getFilesDir(), "ui/" + build);
                dir.mkdirs();
                File f = new File(dir, "index.html");
                download(url, f, 50000);
                byte[] head = new byte[200];
                try (InputStream in = new java.io.FileInputStream(f)) { in.read(head); }
                if (!new String(head, StandardCharsets.UTF_8).toLowerCase().contains("<!doctype html")) throw new Exception("화면 파일이 아니에요");
                ctx.getSharedPreferences(PREFS, 0).edit().putString("ui_ready", dir.getPath()).putLong("ui_ready_build", build).apply();
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        }).start();
    }

    /** 받아 둔 화면으로 바꾸기 (바로 새로고침된다) */
    @PluginMethod
    public void apply(PluginCall call) {
        SharedPreferences p = getContext().getSharedPreferences(PREFS, 0);
        String dir = p.getString("ui_ready", null);
        if (dir == null || !new File(dir, "index.html").exists()) { call.resolve(); return; }
        long build = p.getLong("ui_ready_build", 0);
        p.edit().putLong("ui_build", build).putBoolean("ui_ok", false).putInt("ui_tries", 0).remove("ui_ready").apply();
        getContext().getSharedPreferences(com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME, 0).edit()
            .putString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, dir).apply();
        call.resolve();
        getActivity().runOnUiThread(() -> getBridge().setServerBasePath(dir));
        // 예전 화면 파일 정리
        File root = new File(getContext().getFilesDir(), "ui");
        File[] old = root.listFiles();
        if (old != null) for (File d : old) if (!d.getPath().equals(dir)) { File[] fs = d.listFiles(); if (fs != null) for (File x : fs) x.delete(); d.delete(); }
    }

    /** 화면이 제대로 떴다 (자동 되돌리기 해제) */
    @PluginMethod
    public void ready(PluginCall call) {
        getContext().getSharedPreferences(PREFS, 0).edit().putBoolean("ui_ok", true).putInt("ui_tries", 0).apply();
        call.resolve();
    }

    /** 새 APK 받아서 설치 창 띄우기 */
    @PluginMethod
    public void installApk(PluginCall call) {
        Context ctx = getContext();
        if (BuildConfig.PLAY) { call.reject("플레이 스토어에서 업데이트해 주세요"); return; }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            // 처음 한 번: '이 출처의 앱 허용' 설정을 켜야 한다
            Intent s = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
            s.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(s);
            JSObject r = new JSObject();
            r.put("needPermission", true);
            call.resolve(r);
            return;
        }
        String url = call.getString("url");
        new Thread(() -> {
            try {
                File f = new File(ctx.getCacheDir(), "update.apk");
                download(url, f, 500000);
                Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", f);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                call.resolve(new JSObject());
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        }).start();
    }
}
