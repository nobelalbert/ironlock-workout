package com.ironlock.workout;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenLockPlugin.class);
        super.onCreate(savedInstanceState);
        handleVisionDeepLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleVisionDeepLink(intent);
    }

    private void handleVisionDeepLink(Intent intent) {
        if (intent != null && intent.getBooleanExtra(BlockerActivity.EXTRA_OPEN_VISION, false)) {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().post(() ->
                    getBridge().eval(
                        "window.dispatchEvent(new CustomEvent('ironlock:open-vision'));",
                        null
                    )
                );
            }
        }
    }
}
