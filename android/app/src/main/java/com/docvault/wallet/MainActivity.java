package com.docvault.wallet;

import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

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

        // Ensure Android 15+ edge-to-edge system bars, cutouts, and IME keyboard never overlap the WebView
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(bars.bottom, ime.bottom);
                v.setPadding(bars.left, bars.top, bars.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureShortcut(intent);
    }
}
