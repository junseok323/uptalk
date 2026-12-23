package com.qm.uptalk;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Arrays;

/**
 * 바탕화면(홈 화면) 바로가기: [재하시험 사진] [계측기기 사진]. 누르면 qmtalk://photo/종류 로 앱이 열리고 화면이 바로 카메라를 띄운다.
 * 큐엠톡 아이콘을 길게 눌렀을 때 나오는 메뉴에도 같은 두 개를 넣는다.
 * id(photo_load, photo_gear)는 이미 바탕화면에 놓인 바로가기와 이어져 있으니 바꾸지 않는다.
 */
@CapacitorPlugin(name = "QmShortcut")
public class QmShortcutPlugin extends Plugin {

    private static final String[] KINDS = { "load", "gear" };

    private static ShortcutInfoCompat make(Context ctx, String kind) {
        boolean load = "load".equals(kind);
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("qmtalk://photo/" + kind), ctx, MainActivity.class);
        String label = load ? "재하시험 사진" : "계측기기 사진";
        return new ShortcutInfoCompat.Builder(ctx, "photo_" + kind)
            .setShortLabel(label)
            .setLongLabel(label + " 찍기")
            .setIcon(IconCompat.createWithResource(ctx, load ? R.mipmap.ic_photo_load : R.mipmap.ic_photo_gear))
            .setIntent(i)
            .build();
    }

    @Override
    public void load() {
        try {
            ShortcutManagerCompat.setDynamicShortcuts(getContext(), Arrays.asList(make(getContext(), "load"), make(getContext(), "gear")));
        } catch (Exception ignored) {}
    }

    /** 바탕화면에 바로 추가할 수 있는 폰인지, 이미 추가한 것은 무엇인지 */
    @PluginMethod
    public void status(PluginCall call) {
        JSArray pinned = new JSArray();
        for (ShortcutInfoCompat s : ShortcutManagerCompat.getShortcuts(getContext(), ShortcutManagerCompat.FLAG_MATCH_PINNED)) {
            for (String k : KINDS) if (s.getId().equals("photo_" + k)) pinned.put(k);
        }
        JSObject r = new JSObject();
        r.put("canPin", ShortcutManagerCompat.isRequestPinShortcutSupported(getContext()));
        r.put("pinned", pinned);
        call.resolve(r);
    }

    /** 바탕화면에 추가 창 띄우기 (폰이 '추가' 확인을 받는다) */
    @PluginMethod
    public void pin(PluginCall call) {
        String kind = call.getString("kind", "");
        if (!Arrays.asList(KINDS).contains(kind)) { call.reject("kind"); return; }
        boolean ok = false;
        try { ok = ShortcutManagerCompat.requestPinShortcut(getContext(), make(getContext(), kind), null); } catch (Exception ignored) {}
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }
}
