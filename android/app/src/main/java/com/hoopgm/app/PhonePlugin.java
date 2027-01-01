package com.hoopgm.app;

import android.app.Activity;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.media.AudioManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// 웹 화면이 스스로 알 수 없는 휴대폰의 일 (src/platform/index.ts가 부른다)
@CapacitorPlugin(name = "Phone")
public class PhonePlugin extends Plugin {

    // 지금 기기에서 음악이 나오고 있는가. 게임의 소리가 멈춰 있을 때 물으면 다른 앱의 음악이다
    @PluginMethod
    public void musicPlaying(PluginCall call) {
        AudioManager audio = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
        JSObject result = new JSObject();
        result.put("playing", audio != null && audio.isMusicActive());
        call.resolve(result);
    }

    // 세로로 고정하거나(on) 기기의 회전 설정에 맡긴다
    @PluginMethod
    public void portrait(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        Activity activity = getActivity();
        activity.runOnUiThread(() -> holdPortrait(activity, on));
        call.resolve();
    }

    // 태블릿(짧은 쪽이 600dp 이상)은 가로로도 넓으므로 고정하지 않는다
    static void holdPortrait(Activity activity, boolean on) {
        boolean phone = activity.getResources().getConfiguration().smallestScreenWidthDp < 600;
        activity.setRequestedOrientation(on && phone ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
    }
}
