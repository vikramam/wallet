package com.docvault.wallet;

import android.app.AlertDialog;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.WindowManager;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginHandle;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

import ee.forgr.capacitor.social.login.GoogleProvider;
import ee.forgr.capacitor.social.login.ModifiedMainActivityForSocialLoginPlugin;
import ee.forgr.capacitor.social.login.SocialLoginPlugin;

public class MainActivity extends BridgeActivity implements ModifiedMainActivityForSocialLoginPlugin {
    private static volatile String pendingShortcutAction = null;
    private static volatile String[] pendingSharedFile = null; // [cachePath, mimeType, fileName]
    private static final int REQUEST_CODE_FLEXIBLE_UPDATE = 9421;
    private AppUpdateManager appUpdateManager;
    private boolean updateRestartPromptShown = false;

    private final InstallStateUpdatedListener installStateListener = state -> {
        if (state.installStatus() == InstallStatus.DOWNLOADED) {
            promptRestartToUpdate();
        }
    };

    private void checkForPlayStoreUpdate() {
        try {
            appUpdateManager = AppUpdateManagerFactory.create(this);
            appUpdateManager.registerListener(installStateListener);
            appUpdateManager.getAppUpdateInfo().addOnSuccessListener(info -> {
                if (info.installStatus() == InstallStatus.DOWNLOADED) {
                    promptRestartToUpdate();
                } else if (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE
                        && info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
                    try {
                        appUpdateManager.startUpdateFlowForResult(
                            info,
                            this,
                            AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build(),
                            REQUEST_CODE_FLEXIBLE_UPDATE
                        );
                    } catch (Exception ignored) {}
                }
            }).addOnFailureListener(ignored -> {});
        } catch (Exception ignored) {}
    }

    private void promptRestartToUpdate() {
        if (updateRestartPromptShown || isFinishing() || isDestroyed()) return;
        updateRestartPromptShown = true;
        runOnUiThread(() -> new AlertDialog.Builder(this)
            .setTitle("Update ready")
            .setMessage("A new version of DocVault has been downloaded. Restart now to install it.")
            .setPositiveButton("Restart", (d, w) -> {
                if (appUpdateManager != null) appUpdateManager.completeUpdate();
            })
            .setNegativeButton("Later", (d, w) -> updateRestartPromptShown = false)
            .show());
    }

    public static String consumePendingShortcut() {
        String action = pendingShortcutAction;
        pendingShortcutAction = null;
        return action;
    }

    public static String[] consumePendingSharedFile() {
        String[] data = pendingSharedFile;
        pendingSharedFile = null;
        return data;
    }

    private void captureIncomingIntent(Intent intent) {
        if (intent == null) return;
        if (intent.hasExtra("docvault_shortcut")) {
            String val = intent.getStringExtra("docvault_shortcut");
            if (val != null && !val.isEmpty()) {
                pendingShortcutAction = val;
            }
        }
        String action = intent.getAction();
        Uri uri = null;
        if (Intent.ACTION_SEND.equals(action)) {
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        } else if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        }
        if (uri != null) {
            String mime = intent.getType();
            if (mime == null) mime = getContentResolver().getType(uri);
            String fileName = "shared_doc";
            try (Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (idx >= 0) {
                        String n = cursor.getString(idx);
                        if (n != null && !n.isEmpty()) fileName = n;
                    }
                }
            } catch (Exception ignored) {}
            String lowerName = fileName.toLowerCase();
            String uriPath = uri.getPath() != null ? uri.getPath().toLowerCase() : "";
            boolean isDocvault = lowerName.endsWith(".docvault")
                || uriPath.endsWith(".docvault")
                || "application/vnd.docvault".equals(mime)
                || "application/octet-stream".equals(mime);
            boolean isPdfOrImage = mime != null && (mime.equals("application/pdf") || mime.startsWith("image/"));
            if (isDocvault || isPdfOrImage) {
                try (InputStream is = getContentResolver().openInputStream(uri)) {
                    if (is != null) {
                        String outMime = isDocvault ? "application/octet-stream" : mime;
                        String ext = isDocvault ? ".docvault" : (mime.contains("pdf") ? ".pdf" : ".jpg");
                        File outFile = new File(getCacheDir(), "shared_import_" + System.currentTimeMillis() + ext);
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            byte[] buf = new byte[8192];
                            int len;
                            while ((len = is.read(buf)) != -1) {
                                fos.write(buf, 0, len);
                            }
                        }
                        pendingSharedFile = new String[]{ outFile.getAbsolutePath(), outMime, fileName };
                    }
                } catch (Exception ignored) {}
            }
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DocVaultNativePlugin.class);
        super.onCreate(savedInstanceState);
        // Enable FLAG_SECURE by default to protect IDs from screenshots/recents previews
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        captureIncomingIntent(getIntent());
        checkForPlayStoreUpdate();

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
        captureIncomingIntent(intent);
    }

    @Override
    public void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode >= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MIN
                && requestCode <= GoogleProvider.REQUEST_AUTHORIZE_GOOGLE_MAX) {
            PluginHandle pluginHandle = getBridge().getPlugin("SocialLogin");
            if (pluginHandle == null) {
                return;
            }
            Plugin plugin = pluginHandle.getInstance();
            if (plugin instanceof SocialLoginPlugin) {
                ((SocialLoginPlugin) plugin).handleGoogleLoginIntent(requestCode, data);
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (appUpdateManager != null) {
            appUpdateManager.getAppUpdateInfo().addOnSuccessListener(info -> {
                if (info.installStatus() == InstallStatus.DOWNLOADED) {
                    promptRestartToUpdate();
                }
            }).addOnFailureListener(ignored -> {});
        }
    }

    @Override
    public void onDestroy() {
        if (appUpdateManager != null) {
            appUpdateManager.unregisterListener(installStateListener);
        }
        super.onDestroy();
    }

    @Override
    public void IHaveModifiedTheMainActivityForTheUseWithSocialLoginPlugin() {
        // Required marker for @capgo/capacitor-social-login custom scopes support
    }
}
