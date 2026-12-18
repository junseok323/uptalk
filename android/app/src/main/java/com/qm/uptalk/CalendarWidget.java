package com.qm.uptalk;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 큐엠톡 홈 화면 위젯: 오늘부터 한 달 일정과 내 업무 (크기를 키우면 더 많이 보인다).
 * 데이터는 앱이 QmWidgetPlugin 으로 넘겨준 요약(SharedPreferences)을 쓴다.
 * 날짜가 바뀌면 주기적 갱신(30분) 때 '오늘'이 다시 계산된다.
 */
public class CalendarWidget extends AppWidgetProvider {

    static final String PREFS = "qm_widget";
    static final String KEY = "data";
    private static final String[] WD = { "일", "월", "화", "수", "목", "금", "토" };

    static void refreshAll(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, CalendarWidget.class));
        for (int id : ids) draw(ctx, m, id);
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
        for (int id : ids) draw(ctx, m, id);
        // 날씨는 30분마다 새로 받는다 (앱이 알려 준 마지막 위치 기준)
        PendingResult pr = goAsync();
        new Thread(() -> { try { if (fetchWeather(ctx)) refreshAll(ctx); } finally { pr.finish(); } }).start();
    }

    static final String WX_TOGGLE = "com.qm.uptalk.WX_TOGGLE";

    /** 날씨를 누르면 앱을 열지 않고 위젯 안에서 7일 예보를 펼치고 닫는다 */
    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (WX_TOGGLE.equals(intent.getAction())) {
            android.content.SharedPreferences p = ctx.getSharedPreferences(PREFS, 0);
            boolean open = !p.getBoolean("wx_open", false);
            p.edit().putBoolean("wx_open", open).putLong("wx_open_at", System.currentTimeMillis()).apply();
            refreshAll(ctx);
            if (open) {
                PendingResult pr = goAsync();
                new Thread(() -> { try { if (fetchWeather(ctx)) refreshAll(ctx); } finally { pr.finish(); } }).start();
            }
            return;
        }
        super.onReceive(ctx, intent);
    }

    private static PendingIntent wxToggle(Context ctx) {
        Intent i = new Intent(ctx, CalendarWidget.class).setAction(WX_TOGGLE);
        return PendingIntent.getBroadcast(ctx, 7, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** 펼친 7일 예보 (가로 한 줄). 그릴 게 없으면 false */
    private static boolean drawForecast(Context ctx, RemoteViews v) {
        android.content.SharedPreferences p = ctx.getSharedPreferences(PREFS, 0);
        if (!p.getBoolean("wx_open", false)) return false;
        // 펼쳐 둔 채 잊어도 10분 뒤엔 일정으로 돌아온다
        if (System.currentTimeMillis() - p.getLong("wx_open_at", 0) > 10 * 60 * 1000L) { p.edit().putBoolean("wx_open", false).apply(); return false; }
        String pkg = ctx.getPackageName();
        RemoteViews strip = new RemoteViews(pkg, R.layout.widget_wx_strip);
        int n = 0;
        try {
            JSONObject d = new JSONObject(p.getString("wx_daily", "{}"));
            JSONArray time = d.getJSONArray("time"), code = d.getJSONArray("weather_code"),
                hi = d.getJSONArray("temperature_2m_max"), lo = d.getJSONArray("temperature_2m_min");
            JSONArray rain = d.optJSONArray("precipitation_probability_max");
            String today = ds(Calendar.getInstance());
            for (int i = 0; i < time.length() && n < 7; i++) {
                String day = time.getString(i);
                if (day.compareTo(today) < 0) continue;
                Calendar c = Calendar.getInstance();
                c.setTime(new SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(day));
                RemoteViews dv = new RemoteViews(pkg, R.layout.widget_wx_day);
                boolean isToday = day.equals(today);
                dv.setTextViewText(R.id.wd_day, isToday ? "오늘" : WD[c.get(Calendar.DAY_OF_WEEK) - 1]);
                dv.setTextColor(R.id.wd_day, isToday ? 0xFFFFC000 : dayColor(day, new java.util.HashSet<>()));
                dv.setTextViewText(R.id.wd_icon, wxIcon(code.optInt(i, 3)));
                int pop = rain == null || rain.isNull(i) ? -1 : rain.optInt(i, -1);
                dv.setTextViewText(R.id.wd_rain, pop < 0 ? "" : pop + "%");
                dv.setTextColor(R.id.wd_rain, pop >= 50 ? 0xFF4A8FE7 : 0xFF777777);
                dv.setTextViewText(R.id.wd_max, Math.round(hi.optDouble(i, 0)) + "°");
                dv.setTextViewText(R.id.wd_min, Math.round(lo.optDouble(i, 0)) + "°");
                strip.addView(R.id.w_strip, dv);
                n++;
            }
        } catch (Exception ignored) {}
        if (n == 0) {
            RemoteViews dh = new RemoteViews(pkg, R.layout.widget_day);
            dh.setTextViewText(R.id.w_day, "날씨를 불러오는 중이에요");
            dh.setTextColor(R.id.w_day, 0xFFAAAAAA);
            dh.setOnClickPendingIntent(R.id.w_day, wxToggle(ctx));
            v.addView(R.id.w_rows, dh);
        } else {
            strip.setOnClickPendingIntent(R.id.w_strip, wxToggle(ctx));
            v.addView(R.id.w_rows, strip);
            RemoteViews hint = new RemoteViews(pkg, R.layout.widget_day);
            hint.setTextViewText(R.id.w_day, "주간 날씨 · % 는 강수확률 · 날씨를 다시 누르면 일정으로");
            hint.setTextColor(R.id.w_day, 0xFF777777);
            hint.setOnClickPendingIntent(R.id.w_day, wxToggle(ctx));
            v.addView(R.id.w_rows, hint);
        }
        return true;
    }

    /** Open-Meteo (키 없는 무료 날씨). 위치는 앱이 저장해 둔 lat/lng */
    static boolean fetchWeather(Context ctx) {
        android.content.SharedPreferences p = ctx.getSharedPreferences(PREFS, 0);
        float lat = p.getFloat("lat", 999), lng = p.getFloat("lng", 999);
        if (lat == 999) return false;
        if (System.currentTimeMillis() - p.getLong("wx_at", 0) < 20 * 60 * 1000 && p.getString("wx_daily", "").contains("precipitation")) return false;
        try {
            java.net.HttpURLConnection c = (java.net.HttpURLConnection) new java.net.URL(
                "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lng + "&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=7&timezone=auto").openConnection();
            c.setConnectTimeout(10000); c.setReadTimeout(10000);
            String body = new java.util.Scanner(c.getInputStream(), "UTF-8").useDelimiter("\\A").next();
            JSONObject all = new JSONObject(body), cur = all.getJSONObject("current");
            JSONObject daily = all.optJSONObject("daily");
            p.edit().putString("wx_daily", daily == null ? "" : daily.toString()).putFloat("wx_t", (float) cur.getDouble("temperature_2m")).putInt("wx_c", cur.getInt("weather_code"))
                .putLong("wx_at", System.currentTimeMillis()).apply();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    static String wxIcon(int c) {
        if (c == 0) return "☀";
        if (c <= 2) return "⛅";
        if (c == 3) return "☁";
        if (c == 45 || c == 48) return "🌫";
        if (c >= 71 && c <= 77 || c == 85 || c == 86) return "❄";
        if (c >= 95) return "⛈";
        if (c >= 51) return "🌧";
        return "☁";
    }

    private static void drawWeather(Context ctx, RemoteViews v) {
        android.content.SharedPreferences p = ctx.getSharedPreferences(PREFS, 0);
        long at = p.getLong("wx_at", 0);
        if (at == 0 || System.currentTimeMillis() - at > 6 * 3600 * 1000L) { v.setViewVisibility(R.id.w_wx, android.view.View.GONE); return; }
        String place = p.getString("place", "");
        v.setViewVisibility(R.id.w_wx, android.view.View.VISIBLE);
        v.setTextViewText(R.id.w_wx_icon, wxIcon(p.getInt("wx_c", 3)));
        v.setTextViewText(R.id.w_wx_temp, Math.round(p.getFloat("wx_t", 0)) + "°");
        v.setTextViewText(R.id.w_wx_place, place);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager m, int id, Bundle opts) {
        draw(ctx, m, id);
    }

    private static String ds(Calendar c) {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(c.getTime());
    }

    private static String label(String d, String today, String tomorrow) {
        try {
            Calendar c = Calendar.getInstance();
            c.setTime(new SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(d));
            String base = (c.get(Calendar.MONTH) + 1) + "/" + c.get(Calendar.DAY_OF_MONTH) + " (" + WD[c.get(Calendar.DAY_OF_WEEK) - 1] + ")";
            if (d.equals(today)) return "오늘 " + base;
            if (d.equals(tomorrow)) return "내일 " + base;
            return base;
        } catch (Exception e) {
            return d;
        }
    }

    /** 일요일·공휴일 빨강, 토요일 파랑 */
    private static int dayColor(String d, java.util.Set<String> hols) {
        if (hols.contains(d)) return 0xFFE5534B;
        try {
            Calendar c = Calendar.getInstance();
            c.setTime(new SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(d));
            int w = c.get(Calendar.DAY_OF_WEEK);
            if (w == Calendar.SUNDAY) return 0xFFE5534B;
            if (w == Calendar.SATURDAY) return 0xFF4A8FE7;
        } catch (Exception ignored) {}
        return 0xFFAAAAAA;
    }

    private static PendingIntent open(Context ctx, String path, int code) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("qmtalk://" + path), ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static int color(String s, int def) {
        try { return Color.parseColor(s); } catch (Exception e) { return def; }
    }

    static void draw(Context ctx, AppWidgetManager m, int id) {
        String pkg = ctx.getPackageName();
        RemoteViews v = new RemoteViews(pkg, R.layout.widget_calendar);
        Calendar now = Calendar.getInstance();
        String today = ds(now);
        Calendar t2 = (Calendar) now.clone(); t2.add(Calendar.DAY_OF_MONTH, 1);
        String tomorrow = ds(t2);
        Calendar end = (Calendar) now.clone(); end.add(Calendar.DAY_OF_MONTH, 31);
        String last = ds(end);

        v.setTextViewText(R.id.w_title, (now.get(Calendar.MONTH) + 1) + "월 " + now.get(Calendar.DAY_OF_MONTH) + "일 (" + WD[now.get(Calendar.DAY_OF_WEEK) - 1] + ")");
        v.setOnClickPendingIntent(R.id.w_head, open(ctx, "cal/" + today, 1));
        // 글자가 없는 빈 곳을 눌러도 캘린더로
        v.setOnClickPendingIntent(R.id.w_root, open(ctx, "cal/" + today, 1));
        v.setOnClickPendingIntent(R.id.w_rows, open(ctx, "cal/" + today, 1));
        v.setOnClickPendingIntent(R.id.w_add, open(ctx, "add/" + today, 2));
        v.removeAllViews(R.id.w_rows);
        drawWeather(ctx, v);
        v.setOnClickPendingIntent(R.id.w_wx, wxToggle(ctx));
        if (drawForecast(ctx, v)) {
            v.setViewVisibility(R.id.w_me, android.view.View.GONE);
            v.setViewVisibility(R.id.w_empty, android.view.View.GONE);
            m.updateAppWidget(id, v);
            return;
        }

        // 위젯 높이에 맞춰 몇 줄 보일지
        Bundle o = m.getAppWidgetOptions(id);
        int h = o != null ? o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 180) : 180;
        int maxRows = Math.max(2, (h - 72) / 26);

        int rows = 0;
        try {
            JSONObject data = new JSONObject(ctx.getSharedPreferences(PREFS, 0).getString(KEY, "{}"));
            if (!data.has("events")) {
                v.setTextViewText(R.id.w_empty, "큐엠톡을 한 번 열면 일정이 보여요");
                v.setViewVisibility(R.id.w_empty, android.view.View.VISIBLE);
                m.updateAppWidget(id, v);
                return;
            }
            // 진행 중이거나 다가오는 일정: 하루짜리는 그날, 여러 날짜는 오늘(또는 시작일)에 표시
            JSONArray evs = data.optJSONArray("events");
            List<String[]> list = new ArrayList<>(); // {sortKey, day, time, title, color, date}
            java.util.Set<String> hols = new java.util.HashSet<>();
            for (int i = 0; evs != null && i < evs.length(); i++) if (evs.getJSONObject(i).optInt("h") == 1) hols.add(evs.getJSONObject(i).optString("d"));
            for (int i = 0; evs != null && i < evs.length(); i++) {
                JSONObject e = evs.getJSONObject(i);
                String d = e.optString("d"), ed = e.optString("e", d);
                if (ed.isEmpty() || ed.compareTo(d) < 0) ed = d;
                if (ed.compareTo(today) < 0 || d.compareTo(last) > 0) continue;
                String day = d.compareTo(today) < 0 ? today : d;
                String time = e.optString("t", "");
                String span = ed.compareTo(d) > 0 ? "~" + ed.substring(5).replace('-', '/') : "";
                list.add(new String[] { day + " " + (time.isEmpty() ? "00" : "1" + time), day, time.isEmpty() ? (span.isEmpty() ? "종일" : span) : time, e.optString("title"), e.optString("c", "#FFC000"), d });
            }
            Collections.sort(list, (a, b) -> a[0].compareTo(b[0]));
            // 내가 참석자인 오늘 일정: "김준석님, 오늘 계측기 설치입니다"
            List<String> mine = new ArrayList<>();
            for (int i = 0; evs != null && i < evs.length(); i++) {
                JSONObject e = evs.getJSONObject(i);
                String d = e.optString("d"), ed = e.optString("e", d);
                if (e.optInt("m") == 1 && d.compareTo(today) <= 0 && ed.compareTo(today) >= 0) mine.add(e.optString("title"));
            }
            String me = data.optString("me", "");
            if (!mine.isEmpty()) {
                String what = mine.get(0) + (mine.size() > 1 ? " 외 " + (mine.size() - 1) + "건" : "");
                v.setTextViewText(R.id.w_me, (me.isEmpty() ? "" : me + "님, ") + "오늘 " + what + "입니다");
                v.setViewVisibility(R.id.w_me, android.view.View.VISIBLE);
                v.setOnClickPendingIntent(R.id.w_me, open(ctx, "cal/" + today, 5));
                maxRows = Math.max(2, maxRows - 1);
            } else v.setViewVisibility(R.id.w_me, android.view.View.GONE);
            JSONArray tasks = data.optJSONArray("tasks");
            int nTasks = tasks == null ? 0 : tasks.length();
            int evRows = nTasks > 0 ? Math.max(1, maxRows - Math.min(nTasks, 2) - 1) : maxRows;

            String prev = null;
            int code = 10;
            for (String[] r : list) {
                if (rows >= evRows) break;
                if (!r[1].equals(prev)) {
                    if (rows + 1 >= evRows) break;
                    RemoteViews dh = new RemoteViews(pkg, R.layout.widget_day);
                    dh.setTextViewText(R.id.w_day, label(r[1], today, tomorrow));
                    dh.setTextColor(R.id.w_day, r[1].equals(today) ? 0xFFFFC000 : dayColor(r[1], hols));
                    v.addView(R.id.w_rows, dh);
                    prev = r[1];
                    rows++;
                }
                RemoteViews row = new RemoteViews(pkg, R.layout.widget_row);
                row.setInt(R.id.w_bar, "setBackgroundColor", color(r[4], 0xFFFFC000));
                row.setTextViewText(R.id.w_time, r[2]);
                row.setTextViewText(R.id.w_text, r[3]);
                row.setOnClickPendingIntent(R.id.w_row, open(ctx, "cal/" + r[1], code++));
                v.addView(R.id.w_rows, row);
                rows++;
            }
            if (list.isEmpty()) {
                RemoteViews dh = new RemoteViews(pkg, R.layout.widget_day);
                dh.setTextViewText(R.id.w_day, "한 달 안에 일정이 없어요");
                dh.setTextColor(R.id.w_day, 0xFFAAAAAA);
                v.addView(R.id.w_rows, dh);
                rows++;
            }
            if (nTasks > 0) {
                RemoteViews dh = new RemoteViews(pkg, R.layout.widget_day);
                dh.setTextViewText(R.id.w_day, "내 업무 " + nTasks + "건");
                dh.setTextColor(R.id.w_day, 0xFFAAAAAA);
                dh.setOnClickPendingIntent(R.id.w_day, open(ctx, "tasks", 3));
                v.addView(R.id.w_rows, dh);
                for (int i = 0; i < nTasks && rows < maxRows; i++) {
                    JSONObject t = tasks.getJSONObject(i);
                    RemoteViews row = new RemoteViews(pkg, R.layout.widget_row);
                    row.setInt(R.id.w_bar, "setBackgroundColor", t.optBoolean("u") ? 0xFFE5484D : 0xFF888888);
                    row.setTextViewText(R.id.w_time, t.optString("due", ""));
                    row.setTextViewText(R.id.w_text, t.optString("title"));
                    row.setOnClickPendingIntent(R.id.w_row, open(ctx, "tasks", 4));
                    v.addView(R.id.w_rows, row);
                    rows++;
                }
            }
            v.setViewVisibility(R.id.w_empty, android.view.View.GONE);
        } catch (Exception e) {
            v.setTextViewText(R.id.w_empty, "일정을 불러오지 못했어요");
            v.setViewVisibility(R.id.w_empty, android.view.View.VISIBLE);
        }
        m.updateAppWidget(id, v);
    }
}
