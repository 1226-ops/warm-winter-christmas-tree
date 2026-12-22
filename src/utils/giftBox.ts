import { Capacitor, registerPlugin } from '@capacitor/core';

interface GiftBoxSharePlugin {
  beginFile(options: { fileName: string }): Promise<void>;
  appendChunk(options: { chunk: string }): Promise<void>;
  finishAndShare(options: { title: string }): Promise<{ path: string; size: number }>;
}

const GiftBoxShare = registerPlugin<GiftBoxSharePlugin>('GiftBoxShare');

export interface GiftBoxMediaFile {
  blob: Blob;
  kind: 'image' | 'video';
  label: string;
}

interface StoredGiftItem {
  dataUrl: string;
  kind: 'image' | 'video';
  label: string;
}

interface GiftBoxPayload {
  version: 1;
  app: 'warm-winter-christmas-tree';
  createdAt: string;
  treeItems?: StoredGiftItem[];
  backdropItems?: StoredGiftItem[];
}

const GIFT_FILENAME = '给你的圣诞树.xmas';
const MAX_TOTAL_BYTES = 30 * 1024 * 1024;
const CHUNK_SIZE = 512 * 1024;

function isAndroidNativeApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

async function compressImageForGiftBox(blob: Blob, maxSide = 1440, quality = 0.85): Promise<Blob> {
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
      if (out && out.size > 0) return out;
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    // Fall back to original blob if canvas decode fails
  }
  return blob;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('读取素材失败'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) {
    throw new Error('礼盒素材格式无效');
  }
  const header = dataUrl.slice(0, comma);
  const b64 = dataUrl.slice(comma + 1);
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function exportAndShareGiftBox(options: {
  treeFiles: GiftBoxMediaFile[];
  backdropFiles: GiftBoxMediaFile[];
  onProgress?: (msg: string) => void;
}): Promise<{ method: 'native' | 'share' | 'download'; size: number }> {
  const { treeFiles, backdropFiles, onProgress } = options;
  const totalCount = treeFiles.length + backdropFiles.length;
  if (totalCount === 0) {
    throw new Error('请先换树身或背景素材，再导出专属礼盒');
  }

  let processed = 0;
  let totalBytes = 0;

  const packList = async (list: GiftBoxMediaFile[]): Promise<StoredGiftItem[]> => {
    const packed: StoredGiftItem[] = [];
    for (const entry of list) {
      processed += 1;
      onProgress?.(`正在打包礼盒素材 ${processed}/${totalCount}...`);
      const outBlob =
        entry.kind === 'image' ? await compressImageForGiftBox(entry.blob, 1440, 0.85) : entry.blob;
      totalBytes += outBlob.size;
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new Error('礼盒素材超过 30MB，请精简照片或换更短的视频后再试');
      }
      const dataUrl = await blobToDataUrl(outBlob);
      packed.push({ dataUrl, kind: entry.kind, label: entry.label });
    }
    return packed;
  };

  const payload: GiftBoxPayload = {
    version: 1,
    app: 'warm-winter-christmas-tree',
    createdAt: new Date().toISOString(),
  };
  if (treeFiles.length > 0) {
    payload.treeItems = await packList(treeFiles);
  }
  if (backdropFiles.length > 0) {
    payload.backdropItems = await packList(backdropFiles);
  }

  const json = JSON.stringify(payload);
  const size = json.length;

  if (isAndroidNativeApp()) {
    onProgress?.('正在生成专属礼盒文件...');
    await GiftBoxShare.beginFile({ fileName: GIFT_FILENAME });
    for (let i = 0; i < json.length; i += CHUNK_SIZE) {
      await GiftBoxShare.appendChunk({ chunk: json.slice(i, i + CHUNK_SIZE) });
    }
    const res = await GiftBoxShare.finishAndShare({ title: '分享专属圣诞树礼盒' });
    return { method: 'native', size: res.size };
  }

  const blob = new Blob([json], { type: 'application/octet-stream' });
  const shareFile = new File([blob], GIFT_FILENAME, { type: 'application/octet-stream' });
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [shareFile] }) &&
    typeof navigator.share === 'function'
  ) {
    await navigator.share({ files: [shareFile], title: '暖冬星河圣诞树专属礼盒' });
    return { method: 'share', size };
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = GIFT_FILENAME;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return { method: 'download', size };
}

export async function parseGiftBoxFile(file: File): Promise<{
  treeFiles: GiftBoxMediaFile[];
  backdropFiles: GiftBoxMediaFile[];
}> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('礼盒文件无法解析，请确认是导出的 .xmas 文件');
  }
  const data = parsed as Partial<GiftBoxPayload>;
  if (!data || data.version !== 1 || data.app !== 'warm-winter-christmas-tree') {
    throw new Error('不是有效的暖冬星河圣诞树专属礼盒');
  }

  const toMedia = (arr?: StoredGiftItem[]): GiftBoxMediaFile[] => {
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((it) => it && typeof it.dataUrl === 'string' && (it.kind === 'image' || it.kind === 'video'))
      .map((it) => ({
        blob: dataUrlToBlob(it.dataUrl),
        kind: it.kind,
        label: typeof it.label === 'string' ? it.label : '素材',
      }));
  };

  const treeFiles = toMedia(data.treeItems);
  const backdropFiles = toMedia(data.backdropItems);
  if (treeFiles.length === 0 && backdropFiles.length === 0) {
    throw new Error('礼盒里没有可用素材');
  }
  return { treeFiles, backdropFiles };
}
