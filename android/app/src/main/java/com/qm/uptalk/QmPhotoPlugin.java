package com.qm.uptalk;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;

/**
 * 현장 사진을 폰 갤러리(사진 앱)에 저장한다: Pictures/큐엠톡/<album>/<name>
 * 안드로이드 10 이상은 권한 없이 저장된다. 그보다 오래된 폰은 ok:false 로 알려 준다.
 */
@CapacitorPlugin(name = "QmPhoto")
public class QmPhotoPlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        String data = call.getString("data");
        String name = call.getString("name", "photo.jpg");
        String album = call.getString("album", "");
        String mime = call.getString("mime", "image/jpeg");
        JSObject r = new JSObject();
        if (data == null) { call.reject("no data"); return; }
        if (Build.VERSION.SDK_INT < 29) {
            r.put("ok", false);
            r.put("error", "안드로이드 10 이상에서만 갤러리에 저장돼요");
            call.resolve(r);
            return;
        }
        ContentResolver cr = getContext().getContentResolver();
        Uri uri = null;
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            ContentValues v = new ContentValues();
            v.put(MediaStore.Images.Media.DISPLAY_NAME, name);
            v.put(MediaStore.Images.Media.MIME_TYPE, mime);
            v.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/큐엠톡" + (album.isEmpty() ? "" : "/" + album));
            v.put(MediaStore.Images.Media.IS_PENDING, 1);
            uri = cr.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            if (uri == null) throw new Exception("insert failed");
            try (OutputStream os = cr.openOutputStream(uri)) {
                if (os == null) throw new Exception("no stream");
                os.write(bytes);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Images.Media.IS_PENDING, 0);
            cr.update(uri, done, null, null);
            r.put("ok", true);
            r.put("uri", uri.toString());
        } catch (Exception e) {
            if (uri != null) try { cr.delete(uri, null, null); } catch (Exception ignored) {}
            r.put("ok", false);
            r.put("error", String.valueOf(e.getMessage()));
        }
        call.resolve(r);
    }
}
