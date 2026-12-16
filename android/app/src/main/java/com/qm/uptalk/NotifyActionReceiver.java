package com.qm.uptalk;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import androidx.core.app.RemoteInput;

/** 알림의 답장/읽음 버튼 */
public class NotifyActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String roomId = intent.getStringExtra("roomId");
        if (roomId == null) return;
        if ("qm.REPLY".equals(intent.getAction())) {
            Bundle r = RemoteInput.getResultsFromIntent(intent);
            CharSequence text = r == null ? null : r.getCharSequence(QmNotifyPlugin.KEY_REPLY);
            if (text == null || text.toString().trim().isEmpty()) return;
            QmNotifyPlugin.fromAction(ctx, "reply", roomId, text.toString());
        } else {
            QmNotifyPlugin.fromAction(ctx, "read", roomId, "");
        }
    }
}
