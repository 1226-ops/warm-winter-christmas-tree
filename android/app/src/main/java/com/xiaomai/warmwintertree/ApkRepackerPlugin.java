package com.xiaomai.warmwintertree;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.android.apksig.ApkSigner;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

@CapacitorPlugin(name = "ApkRepacker")
public class ApkRepackerPlugin extends Plugin {
    private static final String KEY_ALIAS = "warmwinter";
    private static final char[] KEY_PASS = "warmwinter2026".toCharArray();
    private static final int SIGN_MIN_SDK = 26;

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
                rebuildUnsignedApk(new File(sourceApkPath), stage, unsignedApk, doTree, doBackdrop);
                signApk(getContext(), unsignedApk, signedApk);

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

    private void rebuildUnsignedApk(
        File baseApk,
        File stageDir,
        File outApk,
        boolean dropTree,
        boolean dropBackdrop
    ) throws IOException {
        boolean dropVideos = dropTree && dropBackdrop;
        byte[] buf = new byte[16384];

        try (ZipFile zip = new ZipFile(baseApk);
             FileOutputStream fos = new FileOutputStream(outApk);
             CountingOutputStream cos = new CountingOutputStream(new BufferedOutputStream(fos, 65536));
             ZipOutputStream zos = new ZipOutputStream(cos)) {

            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry oldEntry = entries.nextElement();
                String name = oldEntry.getName();
                if (shouldSkipEntry(name, dropTree, dropBackdrop, dropVideos)) {
                    continue;
                }

                ZipEntry newEntry = new ZipEntry(name);
                newEntry.setTime(0L);

                if (oldEntry.getMethod() == ZipEntry.STORED) {
                    newEntry.setMethod(ZipEntry.STORED);
                    long size = oldEntry.getSize();
                    long crc = oldEntry.getCrc();
                    if (size < 0 || crc < 0) {
                        long[] meta = computeSizeAndCrc(zip.getInputStream(oldEntry), buf);
                        size = meta[0];
                        crc = meta[1];
                    }
                    newEntry.setSize(size);
                    newEntry.setCompressedSize(size);
                    newEntry.setCrc(crc);

                    int align = alignmentForStoredEntry(name);
                    byte[] nameBytes = name.getBytes(StandardCharsets.UTF_8);
                    long dataOffset = cos.getCount() + 30L + nameBytes.length;
                    int pad = (int) ((align - (dataOffset % align)) % align);
                    if (pad > 0) {
                        newEntry.setExtra(new byte[pad]);
                    }
                } else {
                    newEntry.setMethod(ZipEntry.DEFLATED);
                }

                zos.putNextEntry(newEntry);
                try (InputStream is = zip.getInputStream(oldEntry)) {
                    copyStream(is, zos, buf);
                }
                zos.closeEntry();
            }

            List<File> stagedFiles = new ArrayList<>();
            collectFiles(stageDir, stagedFiles);
            String stageRoot = stageDir.getAbsolutePath();
            for (File f : stagedFiles) {
                String rel = f.getAbsolutePath()
                    .substring(stageRoot.length() + 1)
                    .replace(File.separatorChar, '/');
                String zipName = "assets/public/" + rel;
                ZipEntry newEntry = new ZipEntry(zipName);
                newEntry.setTime(0L);

                if (isVideoAsset(zipName)) {
                    newEntry.setMethod(ZipEntry.STORED);
                    long[] meta;
                    try (InputStream is = new BufferedInputStream(new FileInputStream(f), 65536)) {
                        meta = computeSizeAndCrc(is, buf);
                    }
                    newEntry.setSize(meta[0]);
                    newEntry.setCompressedSize(meta[0]);
                    newEntry.setCrc(meta[1]);

                    byte[] nameBytes = zipName.getBytes(StandardCharsets.UTF_8);
                    long dataOffset = cos.getCount() + 30L + nameBytes.length;
                    int pad = (int) ((4 - (dataOffset % 4)) % 4);
                    if (pad > 0) {
                        newEntry.setExtra(new byte[pad]);
                    }
                } else {
                    newEntry.setMethod(ZipEntry.DEFLATED);
                }

                zos.putNextEntry(newEntry);
                try (InputStream is = new BufferedInputStream(new FileInputStream(f), 65536)) {
                    copyStream(is, zos, buf);
                }
                zos.closeEntry();
            }
            zos.finish();
        }
    }

    private void signApk(Context context, File unsignedApk, File signedApk) throws Exception {
        KeyStore ks = KeyStore.getInstance("PKCS12");
        try (InputStream ksIn = context.getResources().openRawResource(R.raw.repack_keystore)) {
            ks.load(ksIn, KEY_PASS);
        }
        PrivateKey privateKey = (PrivateKey) ks.getKey(KEY_ALIAS, KEY_PASS);
        Certificate[] chain = ks.getCertificateChain(KEY_ALIAS);
        if (privateKey == null || chain == null || chain.length == 0) {
            throw new IllegalStateException("内置签名证书缺失或无效");
        }
        List<X509Certificate> certs = new ArrayList<>();
        for (Certificate c : chain) {
            certs.add((X509Certificate) c);
        }

        ApkSigner.SignerConfig signerConfig = new ApkSigner.SignerConfig.Builder(
            KEY_ALIAS,
            privateKey,
            certs
        ).build();

        ApkSigner signer = new ApkSigner.Builder(Collections.singletonList(signerConfig))
            .setInputApk(unsignedApk)
            .setOutputApk(signedApk)
            .setMinSdkVersion(SIGN_MIN_SDK)
            .setV1SigningEnabled(true)
            .setV2SigningEnabled(true)
            .setV3SigningEnabled(true)
            .build();
        signer.sign();
    }

    private static boolean shouldSkipEntry(
        String name,
        boolean dropTree,
        boolean dropBackdrop,
        boolean dropVideos
    ) {
        if (name.startsWith("META-INF/")) return true;
        if (name.equals("assets/public/warm-winter/custom-manifest.json")) return true;
        if (dropTree && (
            name.startsWith("assets/public/warm-winter/images/") ||
            name.startsWith("assets/public/warm-winter/posters/")
        )) {
            return true;
        }
        if (dropBackdrop && name.startsWith("assets/public/warm-winter/backdrop/")) {
            return true;
        }
        return dropVideos && name.startsWith("assets/public/warm-winter/videos/");
    }

    private static int alignmentForStoredEntry(String name) {
        return name.endsWith(".so") ? 16384 : 4;
    }

    private static boolean isVideoAsset(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        return lower.endsWith(".mp4") || lower.endsWith(".webm") || lower.endsWith(".mov");
    }

    private static String sanitizeApkName(String name) {
        if (name == null || name.trim().isEmpty()) {
            return "暖冬星河圣诞树_专属版.apk";
        }
        String clean = name.replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        return clean.toLowerCase(Locale.ROOT).endsWith(".apk") ? clean : clean + ".apk";
    }

    private static long[] computeSizeAndCrc(InputStream is, byte[] buf) throws IOException {
        CRC32 crc = new CRC32();
        long total = 0;
        int n;
        while ((n = is.read(buf)) != -1) {
            crc.update(buf, 0, n);
            total += n;
        }
        return new long[]{total, crc.getValue()};
    }

    private static void copyStream(InputStream is, ZipOutputStream zos, byte[] buf) throws IOException {
        int n;
        while ((n = is.read(buf)) != -1) {
            zos.write(buf, 0, n);
        }
    }

    private static void collectFiles(File dir, List<File> out) {
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (child.isDirectory()) {
                collectFiles(child, out);
            } else if (child.isFile()) {
                out.add(child);
            }
        }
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

    private static final class CountingOutputStream extends FilterOutputStream {
        private long count = 0;

        CountingOutputStream(BufferedOutputStream out) {
            super(out);
        }

        long getCount() {
            return count;
        }

        @Override
        public void write(int b) throws IOException {
            out.write(b);
            count += 1;
        }

        @Override
        public void write(byte[] b, int off, int len) throws IOException {
            out.write(b, off, len);
            count += len;
        }
    }
}
