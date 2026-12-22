package com.xiaomai.warmwintertree;

import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "GiftBoxShare")
public class GiftBoxSharePlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private File currentFile = null;

    private File getShareDir() {
        return new File(getContext().getCacheDir(), "shared_gift");
    }

    @PluginMethod
    public void beginFile(PluginCall call) {
        final String rawName = call.getString("fileName", "给你的圣诞树.xmas");
        final String safeName = sanitizeFileName(rawName);
        executor.execute(() -> {
            try {
                File dir = getShareDir();
                deleteRecursive(dir);
                if (!dir.mkdirs()) {
                    throw new IOException("无法创建礼盒分享目录");
                }
                File target = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(target, false)) {
                    fos.flush();
                }
                currentFile = target;
                call.resolve();
            } catch (Exception e) {
                currentFile = null;
                call.reject("初始化礼盒失败: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void appendChunk(PluginCall call) {
        final String chunk = call.getString("chunk");
        if (chunk == null) {
            call.reject("缺少礼盒数据分片");
            return;
        }
        executor.execute(() -> {
            File target = currentFile;
            if (target == null || !target.exists()) {
                call.reject("礼盒文件未初始化");
                return;
            }
            try (FileOutputStream fos = new FileOutputStream(target, true)) {
                fos.write(chunk.getBytes(StandardCharsets.UTF_8));
                call.resolve();
            } catch (Exception e) {
                call.reject("写入礼盒数据失败: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void finishAndShare(PluginCall call) {
        final String title = call.getString("title", "分享专属圣诞树礼盒");
        executor.execute(() -> {
            File target = currentFile;
            if (target == null || !target.exists()) {
                call.reject("礼盒文件不存在");
                return;
            }
            final long finalSize = target.length();
            getActivity().runOnUiThread(() -> {
                try {
                    Uri uri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        target
                    );
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("application/octet-stream");
                    sendIntent.putExtra(Intent.EXTRA_STREAM, uri);
                    sendIntent.putExtra(Intent.EXTRA_SUBJECT, target.getName());
                    sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                    Intent chooser = Intent.createChooser(sendIntent, title);
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(chooser);

                    JSObject ret = new JSObject();
                    ret.put("path", target.getAbsolutePath());
                    ret.put("size", finalSize);
                    call.resolve(ret);
                } catch (Exception uiEx) {
                    call.reject("打开系统分享失败: " + uiEx.getMessage(), uiEx);
                }
            });
        });
    }

    private static String sanitizeFileName(String name) {
        if (name == null || name.trim().isEmpty()) {
            return "给你的圣诞树.xmas";
        }
        String clean = name.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        return clean.isEmpty() ? "给你的圣诞树.xmas" : clean;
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
