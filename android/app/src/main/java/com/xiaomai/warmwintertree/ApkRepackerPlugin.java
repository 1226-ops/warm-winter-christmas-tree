package com.xiaomai.warmwintertree;

import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ApkRepacker")
public class ApkRepackerPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean replaceTree = false;
    private boolean replaceBackdrop = false;

    private File getStageDir() {
        return new File(getContext().getCacheDir(), "repack_stage");
    }

    private File getTmpDir() {
        return new File(getContext().getCacheDir(), "repack_tmp");
    }

    private File getShareDir() {
        return new File(getContext().getCacheDir(), "shared_apk");
    }

    @PluginMethod
    public void beginRepack(PluginCall call) {
        final boolean reqTree = Boolean.TRUE.equals(call.getBoolean("replaceTree", false));
        final boolean reqBackdrop = Boolean.TRUE.equals(call.getBoolean("replaceBackdrop", false));
        executor.execute(() -> {
            try {
                replaceTree = reqTree;
                replaceBackdrop = reqBackdrop;
                File stage = getStageDir();
                deleteRecursive(stage);
                if (!stage.mkdirs()) {
                    throw new IOException("无法创建临时打包目录");
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("初始化打包失败: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void addAsset(PluginCall call) {
        final String relPath = call.getString("relPath");
        final String base64 = call.getString("base64");
        if (relPath == null || base64 == null) {
            call.reject("缺少素材参数");
            return;
        }
        if (relPath.contains("..") || relPath.startsWith("/") || relPath.startsWith("\\")) {
            call.reject("非法素材路径");
            return;
        }
        executor.execute(() -> {
            try {
                File target = new File(getStageDir(), relPath);
                File parent = target.getParentFile();
                if (parent != null && !parent.exists() && !parent.mkdirs()) {
                    throw new IOException("无法创建素材目录: " + parent.getName());
                }
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(target)) {
                    fos.write(bytes);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("写入素材失败: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void finishAndShare(PluginCall call) {
        final String manifestJson = call.getString("manifestJson", "{}");
        final String rawName = call.getString("fileName", "暖冬星河圣诞树_专属版.apk");
        final String safeName = sanitizeApkName(rawName);
        final boolean doTree = replaceTree;
        final boolean doBackdrop = replaceBackdrop;

        executor.execute(() -> {
            File stage = getStageDir();
            File tmpDir = getTmpDir();
            File shareDir = getShareDir();
            File unsignedApk = new File(tmpDir, "unsigned.apk");
            File signedApk = new File(shareDir, safeName);

            try {
                File manifestFile = new File(stage, "warm-winter/custom-manifest.json");
                File mParent = manifestFile.getParentFile();
                if (mParent != null && !mParent.exists() && !mParent.mkdirs()) {
                    throw new IOException("无法创建清单目录");
                }
                try (FileOutputStream fos = new FileOutputStream(manifestFile)) {
                    fos.write(manifestJson.getBytes(StandardCharsets.UTF_8));
                }

                deleteRecursive(tmpDir);
                if (!tmpDir.mkdirs()) {
                    throw new IOException("无法创建签名临时目录");
                }
                deleteRecursive(shareDir);
                if (!shareDir.mkdirs()) {
                    throw new IOException("无法创建分享输出目录");
                }

                String sourceApkPath = getContext().getApplicationInfo().sourceDir;
                try (InputStream ksIn = getContext().getResources().openRawResource(R.raw.repack_keystore)) {
                    ApkRepackerCore.repackAndSign(
                        new File(sourceApkPath),
                        stage,
                        unsignedApk,
                        signedApk,
                        ksIn,
                        doTree,
                        doBackdrop
                    );
                }

                deleteRecursive(tmpDir);
                deleteRecursive(stage);

                final long finalSize = signedApk.length();
                getActivity().runOnUiThread(() -> {
                    try {
                        Uri uri = FileProvider.getUriForFile(
                            getContext(),
                            getContext().getPackageName() + ".fileprovider",
                            signedApk
                        );
                        Intent sendIntent = new Intent(Intent.ACTION_SEND);
                        sendIntent.setType("application/vnd.android.package-archive");
                        sendIntent.putExtra(Intent.EXTRA_STREAM, uri);
                        sendIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
                        sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                        Intent chooser = Intent.createChooser(sendIntent, "分享专属圣诞树 App");
                        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        getContext().startActivity(chooser);

                        JSObject ret = new JSObject();
                        ret.put("path", signedApk.getAbsolutePath());
                        ret.put("size", finalSize);
                        call.resolve(ret);
                    } catch (Exception uiEx) {
                        call.reject("打开系统分享失败: " + uiEx.getMessage(), uiEx);
                    }
                });
            } catch (Exception e) {
                deleteRecursive(tmpDir);
                deleteRecursive(stage);
                call.reject("打包签名失败: " + e.getMessage(), e);
            }
        });
    }

    private static String sanitizeApkName(String name) {
        if (name == null || name.trim().isEmpty()) {
            return "暖冬星河圣诞树_专属版.apk";
        }
        String clean = name.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        return clean.toLowerCase(Locale.ROOT).endsWith(".apk") ? clean : clean + ".apk";
    }

    private static void deleteRecursive(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        target.delete();
    }
}
