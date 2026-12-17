package com.qm.uptalk;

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
import java.util.ArrayList;

/**
 * 다른 앱의 '공유' 목록에서 큐엠톡을 고르면 (캡처, 사진, 파일, 글)
 * 받은 파일을 앱 캐시에 복사해 두고, 화면 코드가 take() 로 가져가서 보낼 방을 고르게 한다.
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
}
