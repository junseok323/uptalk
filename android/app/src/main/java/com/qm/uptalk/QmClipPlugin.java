package com.qm.uptalk;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/** 클립보드 읽기: 글자 또는 캡처한 사진 (WebView 입력창은 사진 붙여넣기를 못 해서 직접 읽는다) */
@CapacitorPlugin(name = "QmClip")
public class QmClipPlugin extends Plugin {

    @PluginMethod
    public void read(PluginCall call) {
        Context ctx = getContext();
        getActivity().runOnUiThread(() -> {
            ClipboardManager cm = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
            JSObject r = new JSObject();
            ClipData clip = cm == null ? null : cm.getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) { call.resolve(r); return; }
            ClipData.Item it = clip.getItemAt(0);
            Uri uri = it.getUri();
            String type = uri == null ? null : ctx.getContentResolver().getType(uri);
            if (uri != null && type != null && type.startsWith("image/")) {
                new Thread(() -> {
                    try (InputStream in = ctx.getContentResolver().openInputStream(uri)) {
                        String ext = type.contains("png") ? ".png" : type.contains("gif") ? ".gif" : type.contains("webp") ? ".webp" : ".jpg";
                        File f = new File(ctx.getCacheDir(), "paste-" + System.currentTimeMillis() + ext);
                        try (OutputStream out = new FileOutputStream(f)) {
                            byte[] b = new byte[65536]; int n;
                            while ((n = in.read(b)) > 0) out.write(b, 0, n);
                        }
                        r.put("path", f.getAbsolutePath());
                        r.put("type", type);
                        r.put("name", "붙여넣은 사진" + ext);
                    } catch (Exception e) { /* 못 읽으면 빈 결과 */ }
                    call.resolve(r);
                }).start();
                return;
            }
            CharSequence t = it.coerceToText(ctx);
            if (t != null && t.length() > 0) r.put("text", t.toString());
            call.resolve(r);
        });
    }
}
