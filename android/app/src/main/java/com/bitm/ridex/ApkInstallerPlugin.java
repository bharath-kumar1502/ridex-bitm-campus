package com.bitm.ridex;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(name = "ApkInstaller")
public class ApkInstallerPlugin extends Plugin {

    private File resolveCacheFile(String name) throws IOException {
        File cacheDir = getContext().getCacheDir().getCanonicalFile();
        File target = new File(cacheDir, name).getCanonicalFile();
        if (!target.getPath().startsWith(cacheDir.getPath() + File.separator)) {
            throw new IOException("Invalid cache file path");
        }
        return target;
    }

    @PluginMethod
    public void isFirebaseConfigured(PluginCall call) {
        boolean configured = false;
        try {
            int resId = getContext().getResources().getIdentifier(
                "google_app_id",
                "string",
                getContext().getPackageName()
            );
            configured = resId != 0;
        } catch (Exception ignore) {
            configured = false;
        }
        JSObject res = new JSObject();
        res.put("configured", configured);
        call.resolve(res);
    }

    @PluginMethod
    public void probeUrl(PluginCall call) {
        String urlStr = call.getString("url", "");
        if (urlStr == null || urlStr.isEmpty()) {
            call.reject("URL is required");
            return;
        }
        getBridge().execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("HEAD");
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.connect();

                int code = conn.getResponseCode();
                long contentLength = -1L;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    contentLength = conn.getContentLengthLong();
                } else {
                    String cl = conn.getHeaderField("Content-Length");
                    if (cl != null) {
                        contentLength = Long.parseLong(cl.trim());
                    }
                }
                String acceptRanges = conn.getHeaderField("Accept-Ranges");
                String contentType = conn.getHeaderField("Content-Type");

                JSObject res = new JSObject();
                res.put("status", code);
                res.put("contentLength", contentLength);
                res.put("acceptRanges", acceptRanges != null ? acceptRanges : "");
                res.put("contentType", contentType != null ? contentType : "");
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Probe failed: " + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void appendCacheFile(PluginCall call) {
        String sourceName = call.getString("sourceName", "");
        String destName = call.getString("destName", "");
        if (sourceName == null || destName == null || sourceName.isEmpty() || destName.isEmpty()) {
            call.reject("sourceName and destName are required");
            return;
        }
        getBridge().execute(() -> {
            try {
                File src = resolveCacheFile(sourceName);
                File dst = resolveCacheFile(destName);
                if (!src.exists() || src.length() == 0) {
                    JSObject res = new JSObject();
                    res.put("bytes", dst.exists() ? dst.length() : 0L);
                    call.resolve(res);
                    return;
                }
                try (FileInputStream in = new FileInputStream(src);
                     FileOutputStream out = new FileOutputStream(dst, true)) {
                    byte[] buf = new byte[8192];
                    int len;
                    while ((len = in.read(buf)) > 0) {
                        out.write(buf, 0, len);
                    }
                    out.flush();
                }
                src.delete();
                JSObject res = new JSObject();
                res.put("bytes", dst.length());
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Failed to merge partial download: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void canRequestPackageInstalls(PluginCall call) {
        boolean allowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            allowed = getContext().getPackageManager().canRequestPackageInstalls();
        }
        JSObject res = new JSObject();
        res.put("allowed", allowed);
        call.resolve(res);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        JSObject res = new JSObject();
        res.put("opened", true);
        call.resolve(res);
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String fileName = call.getString("fileName", "");
        String filePath = call.getString("filePath", "");

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !getContext().getPackageManager().canRequestPackageInstalls()) {
            JSObject res = new JSObject();
            res.put("status", "permission-required");
            call.resolve(res);
            return;
        }

        try {
            File apkFile;
            if (filePath != null && !filePath.isEmpty()) {
                String cleanPath = filePath.startsWith("file://")
                    ? Uri.parse(filePath).getPath()
                    : filePath;
                apkFile = new File(cleanPath);
            } else if (fileName != null && !fileName.isEmpty()) {
                apkFile = resolveCacheFile(fileName);
            } else {
                call.reject("fileName or filePath is required");
                return;
            }

            if (!apkFile.exists() || apkFile.length() <= 0) {
                call.reject("APK file not found in app cache");
                return;
            }

            Uri contentUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                apkFile
            );

            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            installIntent.addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION |
                Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            getContext().startActivity(installIntent);

            JSObject res = new JSObject();
            res.put("status", "launched");
            call.resolve(res);
        } catch (Exception e) {
            call.reject("Could not launch installer: " + e.getMessage());
        }
    }
}
