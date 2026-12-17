package com.qm.uptalk;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 앱이 일정/업무 요약을 넘겨주면 저장하고 홈 화면 위젯을 다시 그린다. */
@CapacitorPlugin(name = "QmWidget")
public class QmWidgetPlugin extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        String data = call.getString("data", "{}");
        android.content.SharedPreferences.Editor e = getContext().getSharedPreferences(CalendarWidget.PREFS, 0).edit().putString(CalendarWidget.KEY, data);
        Double lat = call.getDouble("lat"), lng = call.getDouble("lng");
        if (lat != null && lng != null) e.putFloat("lat", lat.floatValue()).putFloat("lng", lng.floatValue());
        e.apply();
        CalendarWidget.refreshAll(getContext());
        android.content.Context ctx = getContext();
        if (lat != null) new Thread(() -> { if (CalendarWidget.fetchWeather(ctx)) CalendarWidget.refreshAll(ctx); }).start();
        call.resolve();
    }

    /** 위젯이 홈 화면에 이미 있는지, 바로 추가할 수 있는지 */
    @PluginMethod
    public void status(PluginCall call) {
        AppWidgetManager m = AppWidgetManager.getInstance(getContext());
        ComponentName cn = new ComponentName(getContext(), CalendarWidget.class);
        JSObject r = new JSObject();
        r.put("placed", m.getAppWidgetIds(cn).length > 0);
        r.put("canPin", Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && m.isRequestPinAppWidgetSupported());
        call.resolve(r);
    }

    /** 홈 화면에 위젯 추가 창 띄우기 (런처가 '추가' 확인을 받는다) */
    @PluginMethod
    public void pin(PluginCall call) {
        AppWidgetManager m = AppWidgetManager.getInstance(getContext());
        boolean ok = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && m.isRequestPinAppWidgetSupported()
            && m.requestPinAppWidget(new ComponentName(getContext(), CalendarWidget.class), null, null);
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }
}
