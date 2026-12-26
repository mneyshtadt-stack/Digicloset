package com.digicloset.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.IOException;
import java.util.Map;

/** Shows the closet in assets/web, and gives it the phone's camera, gallery and Back button. */
public class MainActivity extends Activity {
    // A made-up https address, answered from the app's own files. Changing it would lose what was added on the phone.
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final Map<String, String> TYPES = Map.of("html", "text/html", "js", "text/javascript", "css", "text/css",
            "json", "application/json", "jpg", "image/jpeg", "png", "image/png", "svg", "image/svg+xml", "woff2", "font/woff2");
    private static final int PICK = 1;

    private WebView web;
    private View top, bottom;
    private ValueCallback<Uri[]> waiting;
    private Uri camera;
    private Uri handed; // a photo that arrived after Android had closed and reopened the app
    private boolean passedOn;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        top = new View(this);
        bottom = new View(this);
        web = new WebView(this);
        box.addView(top, new LinearLayout.LayoutParams(-1, 0));
        box.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        box.addView(bottom, new LinearLayout.LayoutParams(-1, 0));
        setContentView(box);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            box.setOnApplyWindowInsetsListener((v, all) -> {
                Insets in = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                box.setPadding(in.left, 0, in.right, 0);
                height(top, in.top);
                height(bottom, in.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::goBack);
        }
        paint();

        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.setWebViewClient(new Files());
        web.setWebChromeClient(new Picker());
        if (state != null) camera = state.getParcelable("camera");
        if (state == null || web.restoreState(state) == null) web.loadUrl(HOME);
    }

    private static void height(View v, int h) {
        if (v.getLayoutParams().height == h) return;
        v.getLayoutParams().height = h;
        v.requestLayout();
    }

    /** Bar colors for light and dark mode. */
    private void paint() {
        int page = getColor(R.color.page);
        top.setBackgroundColor(getColor(R.color.denim));
        bottom.setBackgroundColor(page);
        web.setBackgroundColor(page);
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(getResources().getBoolean(R.bool.day) ? light : 0,
                    light | WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        paint();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
        out.putParcelable("camera", camera);
    }

    @Override
    public void onBackPressed() { // Android 12 and older
        goBack();
    }

    private void goBack() {
        web.evaluateJavascript("window.appBack?appBack():false", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    private class Files extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String path = u.getPath() == null ? "" : u.getPath();
            String type = TYPES.get(path.substring(path.lastIndexOf('.') + 1));
            try {
                if (path.equals("/handed.jpg") && handed != null) {
                    return new WebResourceResponse("image/jpeg", null, getContentResolver().openInputStream(handed));
                }
                if (type == null) throw new IOException(path);
                String charset = type.startsWith("text/") || type.endsWith("json") ? "utf-8" : null;
                return new WebResourceResponse(type, charset, getAssets().open("web" + path));
            } catch (IOException | SecurityException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, null);
            }
        }

        @Override
        public void onPageFinished(WebView v, String url) {
            // This also runs when the page only changes screens, so pass the photo on once.
            if (handed == null || passedOn) return;
            passedOn = true;
            v.evaluateJavascript("appPhoto('/handed.jpg')", null);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (HOST.equals(r.getUrl().getHost())) return false;
            if ("https".equals(r.getUrl().getScheme())) open(new Intent(Intent.ACTION_VIEW, r.getUrl()));
            return true;
        }
    }

    private class Picker extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
            answer(null);
            waiting = cb;
            Intent i;
            if (p.isCaptureEnabled()) {
                File dir = new File(getCacheDir(), "camera");
                dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                camera = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", new File(dir, System.currentTimeMillis() + ".jpg"));
                i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, camera)
                        .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(android.content.ClipData.newRawUri("", camera));
            } else {
                camera = null;
                i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
            }
            try {
                startActivityForResult(i, PICK);
            } catch (ActivityNotFoundException e) {
                answer(null);
                Toast.makeText(MainActivity.this, "No app on this phone can do that", Toast.LENGTH_LONG).show();
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK) return;
        Uri got = camera != null ? camera : data == null ? null : data.getData();
        boolean ok = result == RESULT_OK && got != null;
        if (waiting == null && ok) handed = got; // onPageFinished passes it on
        answer(ok ? new Uri[]{got} : null);
    }

    private void answer(Uri[] uris) {
        if (waiting != null) waiting.onReceiveValue(uris);
        waiting = null;
    }

    private void open(Intent i) {
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app on this phone can open that link", Toast.LENGTH_LONG).show();
        }
    }
}
