package com.hoopgm.app;

import android.os.Bundle;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // 기기의 글씨 크기 설정은 130%까지만 받는다. 그보다 크면 표와 코트가 휴대폰 폭에 들어가지 않는다 (화면은 130%까지 맞춰 두었다)
    private static final int MAX_TEXT_ZOOM = 130;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PhonePlugin.class);
        super.onCreate(savedInstanceState);
        PhonePlugin.holdPortrait(this, true); // 경기 화면만 눕혀 볼 수 있다 (경기가 열리면 웹 화면이 푼다)
        WebSettings settings = getBridge().getWebView().getSettings();
        if (settings.getTextZoom() > MAX_TEXT_ZOOM) settings.setTextZoom(MAX_TEXT_ZOOM);
    }
}
