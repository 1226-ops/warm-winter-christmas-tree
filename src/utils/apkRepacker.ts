import { Capacitor, registerPlugin } from '@capacitor/core';
import type { MediaItem } from 'virtual:photo-manifest';

interface ApkRepackerPlugin {
  beginRepack(options: { replaceTree: boolean; replaceBackdrop: boolean }): Promise<void>;
  addAsset(options: { relPath: string; base64: string }): Promise<void>;
  finishAndShare(options: { manifestJson: string; fileName: string }): Promise<{ path: string; size: number }>;
}

const ApkRepacker = registerPlugin<ApkRepackerPlugin>('ApkRepacker');

export interface RepackableMediaFile {
  blob: Blob;
  kind: 'image' | 'video';
  label: string;
}

export interface CustomManifest {
  treeItems?: MediaItem[];
  backdropItems?: MediaItem[];
}

const MAX_TOTAL_BYTES = 45 * 1024 * 1024;

export function isAndroidNativeApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function loadBundledCustomManifest(): Promise<CustomManifest | null> {
  try {
    const res = await fetch('./warm-winter/custom-manifest.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as CustomManifest;
    if (!data || typeof data !== 'object') return null;
    return data;
  } catch {
    return null;
  }
}

export async function compressImageForApk(
  blob: Blob,
  maxSide = 1440,
  quality = 0.86
): Promise<{ blob: Blob; ext: string }> {
  try {
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = url;
      });
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (srcW <= 0 || srcH <= 0) throw new Error('Invalid image size');

      const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
      const dstW = Math.max(1, Math.round(srcW * scale));
      const dstH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D unavailable');
      ctx.drawImage(img, 0, 0, dstW, dstH);

      const out = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', quality)
      );
      if (out && out.size > 0) {
        return { blob: out, ext: 'jpg' };
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    // Fall back to original bytes if canvas decode fails
  }
  const type = blob.type.toLowerCase();
  const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg';
  return { blob, ext };
}

function videoExtFromBlob(blob: Blob): string {
  const type = blob.type.toLowerCase();
  if (type.includes('webm')) return 'webm';
  if (type.includes('quicktime') || type.includes('mov')) return 'mov';
  return 'mp4';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Base64 conversion failed'));
        return;
      }
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

export async function repackAndShareApk(options: {
  treeFiles: RepackableMediaFile[] | null;
  backdropFiles: RepackableMediaFile[] | null;
  onProgress?: (msg: string) => void;
}): Promise<{ path: string; size: number }> {
  const treeList = options.treeFiles && options.treeFiles.length > 0 ? options.treeFiles : null;
  const bgList =
    options.backdropFiles && options.backdropFiles.length > 0 ? options.backdropFiles : null;
  if (!treeList && !bgList) {
    throw new Error('请先换树身或背景素材，再打包专属 App');
  }

  const totalCount = (treeList?.length ?? 0) + (bgList?.length ?? 0);
  const staged: Array<{
    group: 'tree' | 'backdrop';
    relPath: string;
    item: MediaItem;
    blob: Blob;
  }> = [];

  let processed = 0;
  let totalBytes = 0;

  const prepareGroup = async (group: 'tree' | 'backdrop', list: RepackableMediaFile[]) => {
    for (let i = 0; i < list.length; i++) {
      processed += 1;
      options.onProgress?.(`正在压缩素材 ${processed}/${totalCount}...`);
      const entry = list[i];
      const num = String(i + 1).padStart(2, '0');
      let outBlob = entry.blob;
      let ext = 'mp4';

      if (entry.kind === 'image') {
        const compressed = await compressImageForApk(entry.blob, 1440, 0.86);
        outBlob = compressed.blob;
        ext = compressed.ext;
      } else {
        ext = videoExtFromBlob(entry.blob);
      }

      totalBytes += outBlob.size;
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new Error('素材总大小超过 45MB，请精简照片或换更短的视频后再试');
      }

      const relPath =
        group === 'tree'
          ? `warm-winter/images/tree_${num}.${ext}`
          : `warm-winter/backdrop/bg_${num}.${ext}`;
      staged.push({
        group,
        relPath,
        item: { url: relPath, kind: entry.kind, label: entry.label },
        blob: outBlob,
      });
    }
  };

  if (treeList) await prepareGroup('tree', treeList);
  if (bgList) await prepareGroup('backdrop', bgList);

  await ApkRepacker.beginRepack({
    replaceTree: Boolean(treeList),
    replaceBackdrop: Boolean(bgList),
  });

  for (let i = 0; i < staged.length; i++) {
    options.onProgress?.(`正在写入安装包素材 ${i + 1}/${staged.length}...`);
    const entry = staged[i];
    const base64 = await blobToBase64(entry.blob);
    await ApkRepacker.addAsset({ relPath: entry.relPath, base64 });
  }

  const manifest: CustomManifest = {};
  if (treeList) {
    manifest.treeItems = staged.filter((s) => s.group === 'tree').map((s) => s.item);
  }
  if (bgList) {
    manifest.backdropItems = staged.filter((s) => s.group === 'backdrop').map((s) => s.item);
  }

  options.onProgress?.('正在本地重签名生成安装包...');
  return ApkRepacker.finishAndShare({
    manifestJson: JSON.stringify(manifest),
    fileName: '暖冬星河圣诞树_专属版.apk',
  });
}
