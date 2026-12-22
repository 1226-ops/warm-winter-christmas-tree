package com.xiaomai.warmwintertree;

import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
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
import java.util.zip.CRC32;
import java.util.zip.Deflater;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Pure-Java APK repacker and signer (runs identically on Android ART and JVM CI self-tests).
 * Writes raw ZIP Local File Headers without extended timestamp extra fields (0x5455),
 * guaranteeing strict 4-byte alignment for resources.arsc and 16KB alignment for native .so libs.
 */
public final class ApkRepackerCore {
    public static final String KEY_ALIAS = "warmwinter";
    public static final char[] KEY_PASS = "warmwinter2026".toCharArray();
    public static final int SIGN_MIN_SDK = 26;

    private static final int METHOD_STORED = 0;
    private static final int METHOD_DEFLATED = 8;
    private static final int DOS_DATE_1980_01_01 = 0x0021;
    private static final int FLAG_UTF8 = 0x0800;

    private ApkRepackerCore() {}

    public static void repackAndSign(
        File baseApk,
        File stageDir,
        File tmpUnsignedApk,
        File signedApk,
        InputStream keystoreStream,
        boolean dropTree,
        boolean dropBackdrop
    ) throws Exception {
        rebuildUnsignedApk(baseApk, stageDir, tmpUnsignedApk, dropTree, dropBackdrop);
        signAndVerifyApk(tmpUnsignedApk, signedApk, keystoreStream);
    }

    public static void rebuildUnsignedApk(
        File baseApk,
        File stageDir,
        File outApk,
        boolean dropTree,
        boolean dropBackdrop
    ) throws IOException {
        boolean dropVideos = dropTree && dropBackdrop;
        byte[] buf = new byte[16384];

        try (ZipFile zip = new ZipFile(baseApk);
             AlignedZipWriter writer = new AlignedZipWriter(outApk)) {

            Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry oldEntry = entries.nextElement();
                String name = oldEntry.getName();
                if (oldEntry.isDirectory() || shouldSkipEntry(name, dropTree, dropBackdrop, dropVideos)) {
                    continue;
                }

                boolean mustStore = oldEntry.getMethod() == ZipEntry.STORED || name.equals("resources.arsc");
                int align = mustStore ? alignmentForStoredEntry(name) : 1;

                if (mustStore) {
                    long size = oldEntry.getSize();
                    long crc = oldEntry.getCrc();
                    if (size < 0 || crc < 0) {
                        try (InputStream is = zip.getInputStream(oldEntry)) {
                            long[] meta = computeSizeAndCrc(is, buf);
                            size = meta[0];
                            crc = meta[1];
                        }
                    }
                    try (InputStream is = zip.getInputStream(oldEntry)) {
                        writer.writeStored(name, size, crc, align, is, buf);
                    }
                } else {
                    try (InputStream is = zip.getInputStream(oldEntry)) {
                        writer.writeDeflated(name, is, buf);
                    }
                }
            }

            List<File> stagedFiles = new ArrayList<>();
            collectFiles(stageDir, stagedFiles);
            String stageRoot = stageDir.getAbsolutePath();
            for (File f : stagedFiles) {
                String rel = f.getAbsolutePath()
                    .substring(stageRoot.length() + 1)
                    .replace(File.separatorChar, '/');
                String zipName = "assets/public/" + rel;

                if (isVideoAsset(zipName)) {
                    long[] meta;
                    try (InputStream is = new BufferedInputStream(new FileInputStream(f), 65536)) {
                        meta = computeSizeAndCrc(is, buf);
                    }
                    try (InputStream is = new BufferedInputStream(new FileInputStream(f), 65536)) {
                        writer.writeStored(zipName, meta[0], meta[1], 4, is, buf);
                    }
                } else {
                    try (InputStream is = new BufferedInputStream(new FileInputStream(f), 65536)) {
                        writer.writeDeflated(zipName, is, buf);
                    }
                }
            }
        }
    }

    public static void signAndVerifyApk(
        File unsignedApk,
        File signedApk,
        InputStream keystoreStream
    ) throws Exception {
        KeyStore ks = KeyStore.getInstance("PKCS12");
        ks.load(keystoreStream, KEY_PASS);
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

        ApkVerifier.Result result = new ApkVerifier.Builder(signedApk)
            .setMinCheckedPlatformVersion(SIGN_MIN_SDK)
            .build()
            .verify();
        if (!result.isVerified()) {
            throw new IllegalStateException("APK 签名校验失败: " + result.getErrors());
        }
    }

    public static boolean shouldSkipEntry(
        String name,
        boolean dropTree,
        boolean dropBackdrop,
        boolean dropVideos
    ) {
        if (isV1SignatureEntry(name)) return true;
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

    private static boolean isV1SignatureEntry(String name) {
        if (!name.startsWith("META-INF/")) return false;
        String rest = name.substring("META-INF/".length());
        if (rest.contains("/")) return false;
        String upper = rest.toUpperCase(Locale.ROOT);
        return upper.equals("MANIFEST.MF")
            || upper.endsWith(".SF")
            || upper.endsWith(".RSA")
            || upper.endsWith(".DSA")
            || upper.endsWith(".EC")
            || upper.startsWith("SIG-");
    }

    private static int alignmentForStoredEntry(String name) {
        return name.endsWith(".so") ? 16384 : 4;
    }

    private static boolean isVideoAsset(String name) {
        String lower = name.toLowerCase(Locale.ROOT);
        return lower.endsWith(".mp4") || lower.endsWith(".webm") || lower.endsWith(".mov");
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

    public static void main(String[] args) throws Exception {
        if (args.length < 4) {
            throw new IllegalArgumentException("Usage: ApkRepackerCore <baseApk> <stageDir> <keystoreP12> <outApk>");
        }
        File baseApk = new File(args[0]);
        File stageDir = new File(args[1]);
        File keystore = new File(args[2]);
        File outApk = new File(args[3]);
        File tmpUnsigned = new File(outApk.getParentFile(), outApk.getName() + ".unsigned.tmp");
        try (InputStream ksIn = new FileInputStream(keystore)) {
            repackAndSign(baseApk, stageDir, tmpUnsigned, outApk, ksIn, true, true);
        } finally {
            //noinspection ResultOfMethodCallIgnored
            tmpUnsigned.delete();
        }
        System.out.println("SELF_TEST_REPACK_OK: " + outApk.getAbsolutePath() + " (" + outApk.length() + " bytes)");
    }

    private static final class EntryRecord {
        final byte[] nameBytes;
        final int gpFlag;
        final int method;
        final long crc;
        final long compSize;
        final long uncompSize;
        final long localOffset;

        EntryRecord(
            byte[] nameBytes,
            int gpFlag,
            int method,
            long crc,
            long compSize,
            long uncompSize,
            long localOffset
        ) {
            this.nameBytes = nameBytes;
            this.gpFlag = gpFlag;
            this.method = method;
            this.crc = crc;
            this.compSize = compSize;
            this.uncompSize = uncompSize;
            this.localOffset = localOffset;
        }
    }

    private static final class AlignedZipWriter implements AutoCloseable {
        private final OutputStream out;
        private final List<EntryRecord> records = new ArrayList<>();
        private long offset = 0;

        AlignedZipWriter(File file) throws IOException {
            this.out = new BufferedOutputStream(new FileOutputStream(file), 65536);
        }

        void writeStored(
            String name,
            long size,
            long crc,
            int align,
            InputStream dataIn,
            byte[] buf
        ) throws IOException {
            byte[] nameBytes = name.getBytes(StandardCharsets.UTF_8);
            int gpFlag = isAscii(nameBytes) ? 0 : FLAG_UTF8;
            long localOffset = offset;
            long dataStart = localOffset + 30L + nameBytes.length;
            int pad = align > 1 ? (int) ((align - (dataStart % align)) % align) : 0;

            writeLocalHeader(nameBytes, gpFlag, METHOD_STORED, crc, size, size, pad);
            long written = 0;
            int n;
            while ((n = dataIn.read(buf)) != -1) {
                writeRaw(buf, 0, n);
                written += n;
            }
            if (written != size) {
                throw new IOException("STORED entry size mismatch for " + name + ": expected " + size + ", got " + written);
            }
            records.add(new EntryRecord(nameBytes, gpFlag, METHOD_STORED, crc, size, size, localOffset));
        }

        void writeDeflated(String name, InputStream dataIn, byte[] buf) throws IOException {
            byte[] nameBytes = name.getBytes(StandardCharsets.UTF_8);
            int gpFlag = isAscii(nameBytes) ? 0 : FLAG_UTF8;
            CRC32 crc = new CRC32();
            Deflater deflater = new Deflater(Deflater.DEFAULT_COMPRESSION, true);
            ByteArrayOutputStream compBuf = new ByteArrayOutputStream(4096);
            byte[] defOut = new byte[16384];
            long uncompSize = 0;

            try {
                int n;
                while ((n = dataIn.read(buf)) != -1) {
                    crc.update(buf, 0, n);
                    uncompSize += n;
                    deflater.setInput(buf, 0, n);
                    while (!deflater.needsInput()) {
                        int c = deflater.deflate(defOut);
                        if (c > 0) compBuf.write(defOut, 0, c);
                    }
                }
                deflater.finish();
                while (!deflater.finished()) {
                    int c = deflater.deflate(defOut);
                    if (c > 0) compBuf.write(defOut, 0, c);
                }
            } finally {
                deflater.end();
            }

            byte[] compressed = compBuf.toByteArray();
            long localOffset = offset;
            writeLocalHeader(nameBytes, gpFlag, METHOD_DEFLATED, crc.getValue(), compressed.length, uncompSize, 0);
            writeRaw(compressed, 0, compressed.length);
            records.add(new EntryRecord(
                nameBytes,
                gpFlag,
                METHOD_DEFLATED,
                crc.getValue(),
                compressed.length,
                uncompSize,
                localOffset
            ));
        }

        private void writeLocalHeader(
            byte[] nameBytes,
            int gpFlag,
            int method,
            long crc,
            long compSize,
            long uncompSize,
            int extraPad
        ) throws IOException {
            writeIntLE(0x04034b50);
            writeShortLE(20);
            writeShortLE(gpFlag);
            writeShortLE(method);
            writeShortLE(0);
            writeShortLE(DOS_DATE_1980_01_01);
            writeIntLE((int) crc);
            writeIntLE((int) compSize);
            writeIntLE((int) uncompSize);
            writeShortLE(nameBytes.length);
            writeShortLE(extraPad);
            writeRaw(nameBytes, 0, nameBytes.length);
            if (extraPad > 0) {
                writeRaw(new byte[extraPad], 0, extraPad);
            }
        }

        private void writeCentralDirectory() throws IOException {
            long cdStart = offset;
            for (EntryRecord r : records) {
                writeIntLE(0x02014b50);
                writeShortLE(20);
                writeShortLE(20);
                writeShortLE(r.gpFlag);
                writeShortLE(r.method);
                writeShortLE(0);
                writeShortLE(DOS_DATE_1980_01_01);
                writeIntLE((int) r.crc);
                writeIntLE((int) r.compSize);
                writeIntLE((int) r.uncompSize);
                writeShortLE(r.nameBytes.length);
                writeShortLE(0);
                writeShortLE(0);
                writeShortLE(0);
                writeShortLE(0);
                writeIntLE(0);
                writeIntLE((int) r.localOffset);
                writeRaw(r.nameBytes, 0, r.nameBytes.length);
            }
            long cdSize = offset - cdStart;

            writeIntLE(0x06054b50);
            writeShortLE(0);
            writeShortLE(0);
            writeShortLE(records.size());
            writeShortLE(records.size());
            writeIntLE((int) cdSize);
            writeIntLE((int) cdStart);
            writeShortLE(0);
        }

        private void writeShortLE(int v) throws IOException {
            out.write(v & 0xff);
            out.write((v >>> 8) & 0xff);
            offset += 2;
        }

        private void writeIntLE(int v) throws IOException {
            out.write(v & 0xff);
            out.write((v >>> 8) & 0xff);
            out.write((v >>> 16) & 0xff);
            out.write((v >>> 24) & 0xff);
            offset += 4;
        }

        private void writeRaw(byte[] data, int off, int len) throws IOException {
            out.write(data, off, len);
            offset += len;
        }

        private static boolean isAscii(byte[] bytes) {
            for (byte b : bytes) {
                if ((b & 0x80) != 0) return false;
            }
            return true;
        }

        @Override
        public void close() throws IOException {
            try {
                writeCentralDirectory();
                out.flush();
            } finally {
                out.close();
            }
        }
    }
}
