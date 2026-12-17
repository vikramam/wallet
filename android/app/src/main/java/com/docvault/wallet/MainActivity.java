package com.docvault.wallet;

import android.content.Intent;
import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static volatile String pendingShortcutAction = null;

    public static String consumePendingShortcut() {
        String action = pendingShortcutAction;
        pendingShortcutAction = null;
        return action;
    }

    private void captureShortcut(Intent intent) {
        if (intent != null && intent.hasExtra("docvault_shortcut")) {
            String val = intent.getStringExtra("docvault_shortcut");
            if (val != null && !val.isEmpty()) {
                pendingShortcutAction = val;
            }
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DocVaultNativePlugin.class);
        super.onCreate(savedInstanceState);
        // Enable FLAG_SECURE by default to protect IDs from screenshots/recents previews
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        captureShortcut(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureShortcut(intent);
    }
}
