package com.qm.uptalk;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.graphics.drawable.IconCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 카카오톡처럼 보이는 메시지 알림.
 * - 방마다 하나의 대화 알림(보낸 사람 이름 + 최근 메시지 여러 줄), 여러 방이면 묶음
 * - 위에서 내려오는 알림(중요도 높음), 진동, 잠금화면 표시
 * - 보낸 사람 첫 글자 동그라미(부서 색), 답장/읽음 버튼
 * - 누르면 qmtalk://room/방ID 로 그 방이 열린다
 * - 메시지는 빨강, 업무·일정은 초록으로 채널과 색을 나눈다 (홈 화면 아이콘 숫자는 폰이 하나로 합쳐 그린다)
 */
@CapacitorPlugin(name = "QmNotify")
public class QmNotifyPlugin extends Plugin {

    // 채널 소리는 만든 뒤 못 바꿔서, 큐엠 목소리 알림음으로 바꾸며 새 채널을 만든다 (예전 qm_msg, qm_task 는 지운다)
    static final String CHANNEL = "qm_msg_voice";
    static final String TASK_CHANNEL = "qm_task_voice";
    static final String[] OLD_CHANNELS = { "qm_msg", "qm_task" };
    static final String PREFS = "qm_notify";
    static final int MSG_COLOR = 0xFFE53935;  // 메시지 알림: 빨강
    static final int TASK_COLOR = 0xFF1E9E4A; // 업무·일정 알림: 초록
    static final String GROUP = "qm_msgs";
    static final String KEY_REPLY = "reply";
    static QmNotifyPlugin instance;
    // 방ID -> 아직 안 본 메시지들
    static final Map<String, List<NotificationCompat.MessagingStyle.Message>> history = new HashMap<>();
    static final Map<String, String> titles = new HashMap<>();
    // 이미 띄운 메시지 (앱 안 실시간 연결과 서버 푸시가 같은 메시지를 두 번 띄우지 않게)
    static final java.util.LinkedHashSet<String> shown = new java.util.LinkedHashSet<>();

    @Override
    public void load() {
        instance = this;
        ensureChannel(getContext());
    }

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        for (String old : OLD_CHANNELS) if (nm.getNotificationChannel(old) != null) nm.deleteNotificationChannel(old);
        if (nm.getNotificationChannel(TASK_CHANNEL) == null) {
            NotificationChannel t = new NotificationChannel(TASK_CHANNEL, "업무·일정 알림", NotificationManager.IMPORTANCE_HIGH);
            t.setDescription("업무 지시, 마감 임박·지남, 일정 알림");
            t.enableVibration(true);
            t.setVibrationPattern(new long[] { 0, 300, 150, 300 });
            t.enableLights(true);
            t.setLightColor(TASK_COLOR);
            t.setLockscreenVisibility(NotificationCompat.VISIBILITY_PRIVATE);
            t.setSound(soundUri(ctx), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
            nm.createNotificationChannel(t);
        }
        if (nm.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "메시지 알림", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("새 메시지, 부르기 알림");
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[] { 0, 180, 120, 180 });
        ch.enableLights(true);
        ch.setLightColor(0xFFFFC000);
        ch.setLockscreenVisibility(NotificationCompat.VISIBILITY_PRIVATE);
        ch.setSound(soundUri(ctx),
            new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT).build());
        nm.createNotificationChannel(ch);
    }

    /** 큐엠 목소리 알림음 (res/raw/qm_baby.ogg) */
    static Uri soundUri(Context ctx) {
        return Uri.parse("android.resource://" + ctx.getPackageName() + "/" + R.raw.qm_baby);
    }

    static int idOf(String key) {
        return 1000 + Math.abs(key.hashCode() % 1000000);
    }

    /** 첫 글자가 들어간 동그라미 (PC 알림과 같은 부서 색) */
    static Bitmap avatar(String initial, String color, String ink) {
        int s = 128;
        Bitmap b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        int bg = 0xFF2A2A2A, fg = 0xFFFFC000;
        try { if (color != null && !color.isEmpty()) bg = Color.parseColor(color); } catch (Exception ignored) {}
        try { if (ink != null && !ink.isEmpty()) fg = Color.parseColor(ink); else if (color != null && !color.isEmpty()) fg = Color.WHITE; } catch (Exception ignored) {}
        p.setColor(bg);
        c.drawCircle(s / 2f, s / 2f, s / 2f, p);
        p.setColor(fg);
        p.setTextSize(s * 0.46f);
        p.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        p.setTextAlign(Paint.Align.CENTER);
        String t = initial == null || initial.isEmpty() ? "Q" : initial.substring(0, Math.min(1, initial.length()));
        Paint.FontMetrics fm = p.getFontMetrics();
        c.drawText(t, s / 2f, s / 2f - (fm.ascent + fm.descent) / 2f, p);
        return b;
    }

    static PendingIntent openIntent(Context ctx, String path, int code) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("qmtalk://" + path), ctx, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @PluginMethod
    public void show(PluginCall call) {
        Map<String, String> d = new HashMap<>();
        for (String k : new String[] { "msgId", "roomId", "view", "title", "body", "sender", "text", "initial", "color", "ink" }) {
            String v = call.getString(k, null);
            if (v != null) d.put(k, v);
        }
        post(getContext(), d);
        call.resolve();
    }

    static String get(Map<String, String> d, String k, String def) {
        String v = d.get(k);
        return v == null ? def : v;
    }

    /** 이 메시지를 처음 보면 true (같은 메시지를 두 번 알리지 않게) */
    static synchronized boolean firstTime(String msgId) {
        if (msgId == null || msgId.isEmpty()) return true;
        if (!shown.add(msgId)) return false;
        while (shown.size() > 300) shown.remove(shown.iterator().next());
        return true;
    }

    /** 알림 끈 방 (앱 화면에서 알려 준 목록). 서버 푸시도 이걸 따른다 */
    static boolean muted(Context ctx, String roomId) {
        if (roomId == null || roomId.isEmpty()) return false;
        String l = ctx.getSharedPreferences(PREFS, 0).getString("muted", "");
        for (String x : l.split(",")) if (x.equals(roomId)) return true;
        return false;
    }

    /** 알림 하나를 띄운다. 앱 화면(show)과 서버 푸시(QmPushService) 가 같이 쓴다 */
    static void post(Context ctx, Map<String, String> d) {
        if (!firstTime(d.get("msgId"))) return;
        ensureChannel(ctx);
        String roomId = get(d, "roomId", "");
        String view = get(d, "view", "");
        String title = get(d, "title", "큐엠톡");
        String body = get(d, "body", "");
        String sender = get(d, "sender", "");
        String text = get(d, "text", body);
        String initial = get(d, "initial", sender.isEmpty() ? "Q" : sender.substring(0, 1));
        Bitmap icon = avatar(initial, get(d, "color", ""), get(d, "ink", ""));

        String key = roomId.isEmpty() ? (view.isEmpty() ? "etc" : view) : roomId;
        int id = idOf(key);
        String path = !roomId.isEmpty() ? "room/" + roomId : !view.isEmpty() ? view : "";
        // 방 알림은 메시지(빨강), 방 없는 알림(업무, 마감, 일정)은 업무(초록) 채널로
        boolean msg = !roomId.isEmpty();

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, msg ? CHANNEL : TASK_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_uptalk)
            .setColor(msg ? MSG_COLOR : TASK_COLOR).setColorized(false)
            .setSubText(msg ? "메시지" : "tasks".equals(view) ? "업무" : "cal".equals(view) ? "일정" : null)
            .setLargeIcon(icon)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(msg ? NotificationCompat.CATEGORY_MESSAGE : NotificationCompat.CATEGORY_REMINDER)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setGroup(GROUP)
            .setContentIntent(openIntent(ctx, path, id));

        if (!roomId.isEmpty() && !sender.isEmpty()) {
            // 대화 형식: 방 이름 아래 "보낸 사람: 내용" 이 여러 줄로 쌓인다
            Person me = new Person.Builder().setName("나").build();
            Person who = new Person.Builder().setName(sender).setKey(sender).setIcon(IconCompat.createWithBitmap(icon)).build();
            List<NotificationCompat.MessagingStyle.Message> list = history.get(roomId);
            if (list == null) { list = new ArrayList<>(); history.put(roomId, list); }
            list.add(new NotificationCompat.MessagingStyle.Message(text, System.currentTimeMillis(), who));
            while (list.size() > 7) list.remove(0);
            titles.put(roomId, title);
            NotificationCompat.MessagingStyle st = new NotificationCompat.MessagingStyle(me);
            boolean group = !title.endsWith("(1:1)");
            st.setGroupConversation(group);
            if (group) st.setConversationTitle(title);
            for (NotificationCompat.MessagingStyle.Message m : list) st.addMessage(m);
            b.setStyle(st).setNumber(list.size()).setShortcutId(null);

            // 답장 버튼 (알림에서 바로 입력)
            Intent ri = new Intent(ctx, NotifyActionReceiver.class).setAction("qm.REPLY").putExtra("roomId", roomId);
            PendingIntent rp = PendingIntent.getBroadcast(ctx, id, ri, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE);
            RemoteInput input = new RemoteInput.Builder(KEY_REPLY).setLabel("답장").build();
            b.addAction(new NotificationCompat.Action.Builder(R.drawable.ic_stat_uptalk, "답장", rp)
                .addRemoteInput(input).setAllowGeneratedReplies(true)
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).build());
            // 읽음 버튼
            Intent mi = new Intent(ctx, NotifyActionReceiver.class).setAction("qm.READ").putExtra("roomId", roomId);
            PendingIntent mp = PendingIntent.getBroadcast(ctx, id + 1, mi, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            b.addAction(new NotificationCompat.Action.Builder(R.drawable.ic_stat_uptalk, "읽음", mp)
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ).build());
        } else {
            b.setContentTitle(title).setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body));
        }

        try {
            NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
            nm.notify(id, b.build());
            // 여러 방 알림을 하나로 묶는 요약
            nm.notify(1, new NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_uptalk).setColor(0xFFFFC000)
                .setNumber(0)
                .setContentTitle("큐엠톡").setGroup(GROUP).setGroupSummary(true).setAutoCancel(true)
                .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
                .setContentIntent(openIntent(ctx, "", 1)).build());
        } catch (SecurityException e) {
            // 알림 권한 없음
        }
    }

    /** 알림 끈 방 목록을 받아 둔다 (앱이 꺼져 있을 때 온 푸시도 따르게) */
    @PluginMethod
    public void setMuted(PluginCall call) {
        com.getcapacitor.JSArray a = call.getArray("rooms");
        StringBuilder b = new StringBuilder();
        try { for (int i = 0; a != null && i < a.length(); i++) { if (b.length() > 0) b.append(','); b.append(a.getString(i)); } } catch (Exception ignored) {}
        getContext().getSharedPreferences(PREFS, 0).edit().putString("muted", b.toString()).apply();
        call.resolve();
    }

    /**
     * 이 휴대폰의 푸시 주소(FCM 토큰). 앱을 꺼 두어도 서버가 이 주소로 새 메시지를 보낸다.
     * Firebase 설정(google-services.json) 없이 만든 앱이면 token 이 비어 있다.
     */
    @PluginMethod
    public void pushToken(PluginCall call) {
        JSObject r = new JSObject();
        try {
            if (com.google.firebase.FirebaseApp.getApps(getContext()).isEmpty()) { call.resolve(r); return; }
            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnCompleteListener(t -> {
                if (t.isSuccessful() && t.getResult() != null) r.put("token", t.getResult());
                call.resolve(r);
            });
        } catch (Throwable e) {
            call.resolve(r);
        }
    }

    /** 그 방을 열면 쌓인 알림을 지운다 */
    @PluginMethod
    public void clear(PluginCall call) {
        String roomId = call.getString("roomId", "");
        history.remove(roomId);
        NotificationManagerCompat.from(getContext()).cancel(idOf(roomId));
        tidy(getContext());
        call.resolve();
    }

    /** 업무 탭(또는 캘린더 탭)을 열면 남아 있는 업무·일정 알림을 지운다. 아이콘의 숫자도 같이 사라진다 */
    @PluginMethod
    public void clearView(PluginCall call) {
        String view = call.getString("view", "");
        NotificationManagerCompat nm = NotificationManagerCompat.from(getContext());
        nm.cancel(idOf(view.isEmpty() ? "etc" : view));
        if ("tasks".equals(view)) nm.cancel(idOf("etc"));
        tidy(getContext());
        call.resolve();
    }

    /** 묶음 안에 남은 알림이 없으면 묶음 요약도 지운다 */
    static void tidy(Context ctx) {
        try {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            for (android.service.notification.StatusBarNotification s : nm.getActiveNotifications())
                if (s.getId() != 1 && GROUP.equals(s.getNotification().getGroup())) return;
            nm.cancel(1);
        } catch (Exception ignored) {}
    }

    /** 알림에서 답장/읽음을 누르면 앱(화면 코드)에 알려 준다 */
    static void fromAction(Context ctx, String type, String roomId, String text) {
        if (instance != null) {
            JSObject d = new JSObject();
            d.put("roomId", roomId);
            d.put("text", text);
            instance.notifyListeners(type, d, true);
        }
        if ("reply".equals(type)) {
            // 보낸 답장을 알림에 붙여서 보여 주고 정리
            history.remove(roomId);
        } else {
            history.remove(roomId);
        }
        NotificationManagerCompat.from(ctx).cancel(idOf(roomId));
        tidy(ctx);
    }
}
