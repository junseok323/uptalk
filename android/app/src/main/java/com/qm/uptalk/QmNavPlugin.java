package com.qm.uptalk;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 내비 앱 열기. 펼친 폴드·태블릿(adjacent=true)에서는 화면 분할 옆 창으로 띄워
 * 한쪽엔 큐엠톡, 한쪽엔 내비가 보이게 한다. 앱이 없으면 installed:false.
 */
@CapacitorPlugin(name = "QmNav")
public class QmNavPlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url");
        boolean adjacent = Boolean.TRUE.equals(call.getBoolean("adjacent", false));
        JSObject r = new JSObject();
        if (url == null) { call.reject("no url"); return; }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (adjacent) i.addFlags(Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT | Intent.FLAG_ACTIVITY_MULTIPLE_TASK);
        try {
            getActivity().startActivity(i);
            r.put("installed", true);
        } catch (ActivityNotFoundException e) {
            r.put("installed", false);
        } catch (Exception e) {
            // 옆 창을 못 여는 기기면 그냥 연다
            try {
                Intent j = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                j.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(j);
                r.put("installed", true);
            } catch (Exception e2) { r.put("installed", false); }
        }
        call.resolve(r);
    }
}
