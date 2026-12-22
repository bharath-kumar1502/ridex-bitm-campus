package com.bitm.ridex;

import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(ApkInstallerPlugin.class);
        super.onCreate(savedInstanceState);

        if (this.bridge != null) {
            this.bridge.addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                    boolean didCrash = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && detail != null
                        && detail.didCrash();
                    int priority = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && detail != null
                        ? detail.rendererPriorityAtExit()
                        : -1;
                    Log.e(
                        "RIDEXWebView",
                        "WebView render process gone (didCrash=" + didCrash + ", priority=" + priority + "). Recreating activity."
                    );
                    runOnUiThread(() -> recreate());
                    return true;
                }
            });
        }
    }
}
