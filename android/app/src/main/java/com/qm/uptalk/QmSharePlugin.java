package com.qm.uptalk;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import com.getcapacitor.JSArray;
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
import java.util.ArrayList;
import org.json.JSONObject;
import androidx.core.content.FileProvider;

/**
 * 다른 앱의 '공유' 목록에서 큐엠톡을 고르면 (캡처, 사진, 파일, 글)
 * 받은 파일을 앱 캐시에 복사해 두고, 화면 코드가 take() 로 가져가서 보낼 방을 고르게 한다.
 * 거꾸로 send() 는 큐엠톡의 글·사진·파일을 카톡(없으면 공유 목록)으로 내보낸다.
 */
@CapacitorPlugin(name = "QmShare")
public class QmSharePlugin extends Plugin {

    static JSObject pending; // { text, files: [{ path, name, type, size }] }
    static QmSharePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    private static String nameOf(ContentResolver cr, Uri u) {
        try (Cursor c = cr.query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) { String n = c.getString(0); if (n != null) return n; }
        } catch (Exception ignored) {}
        String p = u.getLastPathSegment();
        return p == null ? "file" : p.replaceAll(".*/", "");
    }

    /** MainActivity 가 받은 인텐트를 넘겨준다. 공유가 아니면 false */
    static String link; // 위젯·알림에서 받은 qmtalk:// 주소 (화면이 놓쳤을 때를 대비)

    static boolean handle(Context ctx, Intent intent) {
        if (intent == null) return false;
        String a = intent.getAction();
        if (Intent.ACTION_VIEW.equals(a) && intent.getData() != null && "qmtalk".equals(intent.getData().getScheme())) {
            // 최근 앱 목록에서 다시 열면 예전 인텐트가 또 온다: 사진 바로가기는 다시 카메라를 열지 않는다
            if ("photo".equals(intent.getData().getHost()) && (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return true;
            link = intent.getData().toString();
            if (instance != null) instance.notifyListeners("link", new JSObject(), true);
            return true;
        }
        if (!Intent.ACTION_SEND.equals(a) && !Intent.ACTION_SEND_MULTIPLE.equals(a)) return false;
        ArrayList<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(a)) {
            Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else {
            ArrayList<Uri> l = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) uris.addAll(l);
        }
        final ArrayList<Uri> all = uris;
        new Thread(() -> {
            JSObject p = new JSObject();
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (text != null) p.put("text", text.toString());
            JSArray files = new JSArray();
            File dir = new File(ctx.getCacheDir(), "shared");
            dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();
            ContentResolver cr = ctx.getContentResolver();
            int i = 0;
            for (Uri u : all) {
                if (i >= 20) break;
                try {
                    String name = nameOf(cr, u).replaceAll("[\\\\/:*?\"<>|]", "_");
                    File out = new File(dir, (i++) + "_" + name);
                    try (InputStream in = cr.openInputStream(u); FileOutputStream os = new FileOutputStream(out)) {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                    }
                    JSObject f = new JSObject();
                    f.put("path", out.getAbsolutePath());
                    f.put("name", name);
                    String t = cr.getType(u);
                    f.put("type", t != null ? t : intent.getType());
                    f.put("size", out.length());
                    files.put(f);
                } catch (Exception ignored) {}
            }
            p.put("files", files);
            if (files.length() == 0 && text == null) return;
            pending = p;
            if (instance != null) instance.notifyListeners("shared", new JSObject(), true);

        }).start();
        return true;
    }

    /** 받아 둔 qmtalk:// 주소 가져가기 (한 번만) */
    @PluginMethod
    public void takeLink(PluginCall call) {
        JSObject r = new JSObject();
        if (link != null) { r.put("url", link); link = null; }
        call.resolve(r);
    }

    /** 받아 둔 공유 가져가기 (한 번만) */
    @PluginMethod
    public void take(PluginCall call) {
        JSObject r = new JSObject();
        if (pending != null) { r.put("share", pending); pending = null; }
        call.resolve(r);
    }

    /**
     * 큐엠톡 → 다른 앱으로 내보내기 (native 18+).
     * { text, files: [{ url, name, type }], pkg } : 파일은 받아서 캐시에 두고 FileProvider 로 넘긴다.
     * pkg(예: com.kakao.talk) 앱으로 바로 열고, 그 앱이 없으면 공유 목록을 띄운다. 결과 { app: "pkg" | "chooser" }
     */
    @PluginMethod
    public void send(PluginCall call) {
        final String text = call.getString("text");
        final String pkg = call.getString("pkg");
        final JSArray list = call.getArray("files", new JSArray());
        new Thread(() -> {
            try {
                Context ctx = getContext();
                File dir = new File(ctx.getCacheDir(), "out");
                dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                ArrayList<Uri> uris = new ArrayList<>();
                String type = null;
                for (int i = 0; i < list.length() && i < 20; i++) {
                    JSONObject f = list.getJSONObject(i);
                    String name = f.optString("name", "file").replaceAll("[\\\\/:*?\"<>|]", "_");
                    if (name.isEmpty()) name = "file";
                    File out = new File(dir, i + "_" + name);
                    HttpURLConnection c = (HttpURLConnection) new URL(f.getString("url")).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(30000);
                    try (InputStream in = c.getInputStream(); FileOutputStream os = new FileOutputStream(out)) {
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                    } finally { c.disconnect(); }
                    uris.add(FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", out));
                    String t = f.optString("type", "");
                    if (t.isEmpty()) t = "application/octet-stream";
                    // 여러 파일이 섞이면 image/* 나 */* 로
                    if (type == null) type = t;
                    else if (!type.equals(t)) type = type.startsWith("image/") && t.startsWith("image/") ? "image/*" : "*/*";
                }
                Intent i;
                if (uris.isEmpty()) {
                    i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                } else if (uris.size() == 1) {
                    i = new Intent(Intent.ACTION_SEND);
                    i.setType(type);
                    i.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                } else {
                    i = new Intent(Intent.ACTION_SEND_MULTIPLE);
                    i.setType(type);
                    i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                }
                if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
                if (!uris.isEmpty()) {
                    ClipData clip = ClipData.newRawUri("", uris.get(0));
                    for (int k = 1; k < uris.size(); k++) clip.addItem(new ClipData.Item(uris.get(k)));
                    i.setClipData(clip);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                }
                final Intent base = i;
                getActivity().runOnUiThread(() -> {
                    JSObject r = new JSObject();
                    if (pkg != null && !pkg.isEmpty()) {
                        try {
                            Intent direct = new Intent(base);
                            direct.setPackage(pkg);
                            getActivity().startActivity(direct);
                            r.put("app", pkg);
                            call.resolve(r);
                            return;
                        } catch (ActivityNotFoundException ignored) {}
                    }
                    try {
                        getActivity().startActivity(Intent.createChooser(base, "보낼 앱 고르기"));
                        r.put("app", "chooser");
                        call.resolve(r);
                    } catch (Exception e) { call.reject(e.getMessage()); }
                });
            } catch (Exception e) {
                call.reject("내보낼 파일을 받지 못했어요: " + e.getMessage());
            }
        }).start();
    }
}
