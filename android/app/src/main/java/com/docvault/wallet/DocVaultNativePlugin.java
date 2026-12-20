package com.docvault.wallet;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.net.Uri;
import android.util.Base64;
import android.view.WindowManager;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanner;
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "DocVaultNative")
public class DocVaultNativePlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private ActivityResultLauncher<IntentSenderRequest> scannerLauncher;
    private PluginCall pendingScannerCall;

    @Override
    public void load() {
        scannerLauncher = getActivity().getActivityResultRegistry().register(
            "docvault_doc_scanner",
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                PluginCall call = pendingScannerCall;
                pendingScannerCall = null;
                if (call == null) return;
                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                    call.reject("Document scan cancelled");
                    return;
                }
                GmsDocumentScanningResult scanResult =
                    GmsDocumentScanningResult.fromActivityResultIntent(result.getData());
                if (scanResult == null || scanResult.getPages() == null || scanResult.getPages().isEmpty()) {
                    call.reject("No document page captured");
                    return;
                }
                Uri imageUri = scanResult.getPages().get(0).getImageUri();
                executor.execute(() -> {
                    try (InputStream is = getContext().getContentResolver().openInputStream(imageUri)) {
                        if (is == null) {
                            call.reject("Could not read scanned image");
                            return;
                        }
                        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                        byte[] chunk = new byte[8192];
                        int n;
                        while ((n = is.read(chunk)) != -1) {
                            buffer.write(chunk, 0, n);
                        }
                        String b64 = Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP);
                        JSObject ret = new JSObject();
                        ret.put("base64", b64);
                        call.resolve(ret);
                    } catch (Exception e) {
                        call.reject("Failed to read scanned document: " + e.getMessage());
                    }
                });
            }
        );
    }

    @PluginMethod
    public void setScreenPrivacy(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("No active window");
            return;
        }
        activity.runOnUiThread(() -> {
            if (enabled) {
                activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            } else {
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            }
            JSObject ret = new JSObject();
            ret.put("enabled", enabled);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void getPendingShortcut(PluginCall call) {
        String action = MainActivity.consumePendingShortcut();
        JSObject ret = new JSObject();
        ret.put("action", action);
        call.resolve(ret);
    }

    @PluginMethod
    public void scanDocument(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null || scannerLauncher == null) {
            call.reject("Document scanner unavailable");
            return;
        }
        GmsDocumentScannerOptions options = new GmsDocumentScannerOptions.Builder()
            .setGalleryImportAllowed(true)
            .setPageLimit(1)
            .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .build();
        GmsDocumentScanner scanner = GmsDocumentScanning.getClient(options);
        pendingScannerCall = call;
        scanner.getStartScanIntent(activity)
            .addOnSuccessListener(intentSender -> {
                scannerLauncher.launch(new IntentSenderRequest.Builder(intentSender).build());
            })
            .addOnFailureListener(e -> {
                pendingScannerCall = null;
                call.reject("Could not open document scanner: " + e.getMessage());
            });
    }

    @PluginMethod
    public void recognizeImage(PluginCall call) {
        String rawB64 = call.getString("base64");
        if (rawB64 == null || rawB64.isEmpty()) {
            call.reject("Missing image base64");
            return;
        }
        executor.execute(() -> {
            try {
                String cleanB64 = rawB64.contains(",")
                    ? rawB64.substring(rawB64.indexOf(",") + 1)
                    : rawB64;
                byte[] bytes = Base64.decode(cleanB64, Base64.DEFAULT);
                Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bitmap == null) {
                    call.reject("Invalid image data");
                    return;
                }

                InputImage image = InputImage.fromBitmap(bitmap, 0);

                BarcodeScannerOptions bcOpts = new BarcodeScannerOptions.Builder()
                    .setBarcodeFormats(
                        Barcode.FORMAT_QR_CODE,
                        Barcode.FORMAT_PDF417,
                        Barcode.FORMAT_DATA_MATRIX
                    )
                    .build();
                BarcodeScanner barcodeScanner = BarcodeScanning.getClient(bcOpts);
                TextRecognizer textRecognizer =
                    TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);

                List<Barcode> barcodes = Tasks.await(barcodeScanner.process(image));
                Text textResult = Tasks.await(textRecognizer.process(image));

                String qrText = null;
                for (Barcode bc : barcodes) {
                    String val = bc.getRawValue();
                    if (val != null && !val.isEmpty()) {
                        qrText = val;
                        break;
                    }
                }

                List<Text.Line> allLines = new ArrayList<>();
                for (Text.TextBlock block : textResult.getTextBlocks()) {
                    allLines.addAll(block.getLines());
                }
                allLines.sort(Comparator.comparingInt((Text.Line l) -> {
                    Rect r = l.getBoundingBox();
                    return r != null ? r.top : 0;
                }).thenComparingInt(l -> {
                    Rect r = l.getBoundingBox();
                    return r != null ? r.left : 0;
                }));

                JSArray linesArr = new JSArray();
                for (Text.Line line : allLines) {
                    String t = line.getText().trim();
                    if (!t.isEmpty()) {
                        linesArr.put(t);
                    }
                }

                JSObject ret = new JSObject();
                ret.put("qrText", qrText);
                ret.put("lines", linesArr);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("ML Kit OCR failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void refreshDriveToken(PluginCall call) {
        try {
            List<Scope> scopes = new ArrayList<>();
            scopes.add(new Scope("https://www.googleapis.com/auth/drive.appdata"));
            AuthorizationRequest request = AuthorizationRequest.builder()
                .setRequestedScopes(scopes)
                .build();

            Identity.getAuthorizationClient(getContext())
                .authorize(request)
                .addOnSuccessListener(result -> {
                    if (!result.hasResolution() && result.getAccessToken() != null) {
                        JSObject ret = new JSObject();
                        ret.put("accessToken", result.getAccessToken());
                        call.resolve(ret);
                    } else {
                        call.reject("Drive authorization requires user sign-in");
                    }
                })
                .addOnFailureListener(e -> call.reject("Silent refresh failed: " + e.getMessage()));
        } catch (Exception e) {
            call.reject("Silent refresh error: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getPendingSharedFile(PluginCall call) {
        String[] data = MainActivity.consumePendingSharedFile();
        if (data == null || data.length < 3) {
            JSObject ret = new JSObject();
            ret.put("base64", JSObject.NULL);
            call.resolve(ret);
            return;
        }
        String cachePath = data[0];
        String mimeType = data[1];
        String fileName = data[2];
        executor.execute(() -> {
            File file = new File(cachePath);
            try (FileInputStream fis = new FileInputStream(file)) {
                ByteArrayOutputStream buffer = new ByteArrayOutputStream();
                byte[] chunk = new byte[8192];
                int n;
                while ((n = fis.read(chunk)) != -1) {
                    buffer.write(chunk, 0, n);
                }
                String b64 = Base64.encodeToString(buffer.toByteArray(), Base64.NO_WRAP);
                JSObject ret = new JSObject();
                ret.put("base64", b64);
                ret.put("mimeType", mimeType);
                ret.put("fileName", fileName);
                call.resolve(ret);
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("base64", JSObject.NULL);
                call.resolve(ret);
            } finally {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        });
    }
}
