import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const isStandalone = process.env.STANDALONE === '1';

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|avif)$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov)$/i;

interface RawMediaItem {
  url: string;
  kind: 'image' | 'video';
  label: string;
  posterUrl?: string;
}

function sortMediaNames(names: string[]): string[] {
  return [...names].sort((a, b) => {
    const aIsTop = /^top\./i.test(a);
    const bIsTop = /^top\./i.test(b);
    if (aIsTop && !bIsTop) return -1;
    if (!aIsTop && bIsTop) return 1;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });
}

function interleaveMedia(images: RawMediaItem[], videos: RawMediaItem[]): RawMediaItem[] {
  if (videos.length === 0) return images;
  if (images.length === 0) return videos;

  const merged: RawMediaItem[] = [];
  const total = images.length + videos.length;
  let imgIdx = 0;
  let vidIdx = 0;
  for (let i = 0; i < total; i++) {
    const wantVideo =
      vidIdx < videos.length &&
      (imgIdx >= images.length ||
        Math.floor(((i + 1) * videos.length) / total) > vidIdx);
    if (wantVideo) {
      merged.push(videos[vidIdx++]);
    } else {
      merged.push(images[imgIdx++]);
    }
  }
  return merged;
}

function getImageDimensions(filePath: string): { width: number; height: number } | null {
  try {
    const out = execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height',
        '-of',
        'csv=s=x:p=0',
        filePath,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    const parts = out.split('x');
    if (parts.length === 2) {
      const width = Number.parseInt(parts[0], 10);
      const height = Number.parseInt(parts[1], 10);
      if (width > 0 && height > 0) return { width, height };
    }
  } catch {}
  return null;
}

function syncImagesWithWebP(srcDir: string, dstDir: string, extRe: RegExp): string[] {
  if (!fs.existsSync(srcDir)) return [];
  fs.mkdirSync(dstDir, { recursive: true });

  const srcFiles = sortMediaNames(
    fs.readdirSync(srcDir).filter((name) => extRe.test(name))
  );
  const expectedNames = new Set<string>();
  const outputNames: string[] = [];

  for (const name of srcFiles) {
    const srcPath = path.join(srcDir, name);
    const srcStat = fs.statSync(srcPath);
    const ext = path.extname(name).toLowerCase();
    const stem = name.replace(/\.[^.]+$/, '');
    const wantWebP = srcStat.size > 1_000_000 && ext !== '.webp';

    if (wantWebP) {
      const webpName = `${stem}.webp`;
      const webpPath = path.join(dstDir, webpName);
      let upToDate = false;
      if (fs.existsSync(webpPath)) {
        const dstStat = fs.statSync(webpPath);
        if (Math.abs(dstStat.mtimeMs - srcStat.mtimeMs) <= 10) {
          upToDate = true;
        }
      }

      if (!upToDate) {
        if (fs.existsSync(webpPath)) {
          fs.chmodSync(webpPath, 0o666);
        }
        const tmpWebp = `${webpPath}.tmp.webp`;
        const args = ['-quiet', '-q', '86'];
        const dims = getImageDimensions(srcPath);
        if (dims && Math.max(dims.width, dims.height) > 1600) {
          if (dims.width >= dims.height) {
            const targetH = Math.max(1, Math.round((dims.height * 1600) / dims.width));
            args.push('-resize', '1600', String(targetH));
          } else {
            const targetW = Math.max(1, Math.round((dims.width * 1600) / dims.height));
            args.push('-resize', String(targetW), '1600');
          }
        }
        args.push(srcPath, '-o', tmpWebp);
        try {
          execFileSync('cwebp', args, { stdio: 'ignore' });
          if (fs.existsSync(tmpWebp) && fs.statSync(tmpWebp).size > 256) {
            fs.renameSync(tmpWebp, webpPath);
            fs.chmodSync(webpPath, 0o666);
            fs.utimesSync(webpPath, srcStat.atime, srcStat.mtime);
            upToDate = true;
          }
        } catch {
          fs.rmSync(tmpWebp, { force: true });
        }
      }

      if (upToDate) {
        expectedNames.add(webpName);
        outputNames.push(webpName);
        continue;
      }
    }

    const dstPath = path.join(dstDir, name);
    let needsCopy = true;
    if (fs.existsSync(dstPath)) {
      const dstStat = fs.statSync(dstPath);
      if (
        dstStat.size === srcStat.size &&
        Math.abs(dstStat.mtimeMs - srcStat.mtimeMs) <= 10
      ) {
        needsCopy = false;
      }
    }
    if (needsCopy) {
      if (fs.existsSync(dstPath)) {
        fs.chmodSync(dstPath, 0o666);
      }
      fs.copyFileSync(srcPath, dstPath);
      fs.chmodSync(dstPath, 0o666);
      fs.utimesSync(dstPath, srcStat.atime, srcStat.mtime);
    }
    expectedNames.add(name);
    outputNames.push(name);
  }

  for (const existing of fs.readdirSync(dstDir)) {
    if (!expectedNames.has(existing)) {
      const stalePath = path.join(dstDir, existing);
      try {
        fs.chmodSync(stalePath, 0o666);
      } catch {}
      fs.rmSync(stalePath, { force: true });
    }
  }

  return sortMediaNames(outputNames);
}

function getVideoDuration(filePath: string): number | null {
  try {
    const out = execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', filePath],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
    const val = Number.parseFloat(out);
    if (Number.isFinite(val) && val > 0) return val;
  } catch {}
  return null;
}

function syncVideoPosters(videoDir: string, posterDir: string, videoNames: string[]): void {
  if (!fs.existsSync(videoDir)) return;
  fs.mkdirSync(posterDir, { recursive: true });

  const expectedPosters = new Set<string>();

  for (const name of videoNames) {
    const vidPath = path.join(videoDir, name);
    if (!fs.existsSync(vidPath)) continue;
    const vidStat = fs.statSync(vidPath);
    const stem = name.replace(/\.[^.]+$/, '');
    const posterName = `${stem}.webp`;
    const posterPath = path.join(posterDir, posterName);
    expectedPosters.add(posterName);

    let upToDate = false;
    if (fs.existsSync(posterPath)) {
      const pStat = fs.statSync(posterPath);
      if (Math.abs(pStat.mtimeMs - vidStat.mtimeMs) <= 10 && pStat.size > 256) {
        upToDate = true;
      }
    }
    if (upToDate) continue;

    if (fs.existsSync(posterPath)) {
      fs.chmodSync(posterPath, 0o666);
    }
    const tmpPng = `${posterPath}.tmp.png`;
    const tmpWebp = `${posterPath}.tmp.webp`;
    const vfScale = "scale='min(960,iw)':'min(960,ih)':force_original_aspect_ratio=decrease";
    const dur = getVideoDuration(vidPath);
    const seekSec = dur && dur > 1.0 ? (dur * 0.62).toFixed(2) : '0.4';

    const tryExtract = (withSeek: boolean) => {
      const args = ['-y', ...(withSeek ? ['-ss', seekSec] : []), '-i', vidPath, '-frames:v', '1', '-vf', vfScale, tmpPng];
      try {
        execFileSync('ffmpeg', args, { stdio: 'ignore' });
      } catch {
        fs.rmSync(tmpPng, { force: true });
      }
    };

    tryExtract(true);
    if (!fs.existsSync(tmpPng) || fs.statSync(tmpPng).size < 256) {
      fs.rmSync(tmpPng, { force: true });
      tryExtract(false);
    }

    if (fs.existsSync(tmpPng) && fs.statSync(tmpPng).size >= 256) {
      try {
        execFileSync('cwebp', ['-quiet', '-q', '82', tmpPng, '-o', tmpWebp], { stdio: 'ignore' });
        if (fs.existsSync(tmpWebp) && fs.statSync(tmpWebp).size > 256) {
          fs.renameSync(tmpWebp, posterPath);
          fs.chmodSync(posterPath, 0o666);
          fs.utimesSync(posterPath, vidStat.atime, vidStat.mtime);
        }
      } catch {
        fs.rmSync(tmpWebp, { force: true });
      }
    }
    fs.rmSync(tmpPng, { force: true });
    fs.rmSync(tmpWebp, { force: true });
  }

  for (const existing of fs.readdirSync(posterDir)) {
    if (!expectedPosters.has(existing)) {
      const stalePath = path.join(posterDir, existing);
      try {
        fs.chmodSync(stalePath, 0o666);
      } catch {}
      fs.rmSync(stalePath, { force: true });
    }
  }
}

function getVideoCodec(filePath: string): string {
  try {
    return execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=codec_name',
        '-of',
        'default=nw=1:nk=1',
        filePath,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
  } catch {
    return '';
  }
}

function syncVideosWithH264(srcDir: string, dstDir: string, extRe: RegExp): string[] {
  if (!fs.existsSync(srcDir)) return [];
  fs.mkdirSync(dstDir, { recursive: true });

  const srcFiles = sortMediaNames(
    fs.readdirSync(srcDir).filter((name) => extRe.test(name))
  );
  const srcSet = new Set(srcFiles);

  for (const existing of fs.readdirSync(dstDir)) {
    if (!srcSet.has(existing)) {
      const stalePath = path.join(dstDir, existing);
      try {
        fs.chmodSync(stalePath, 0o666);
      } catch {}
      fs.rmSync(stalePath, { force: true });
    }
  }

  const encoders = ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf', 'libx264'];

  for (const name of srcFiles) {
    const srcPath = path.join(srcDir, name);
    const dstPath = path.join(dstDir, name);
    const srcStat = fs.statSync(srcPath);
    let needsTranscode = true;

    if (fs.existsSync(dstPath)) {
      const dstStat = fs.statSync(dstPath);
      if (
        Math.abs(dstStat.mtimeMs - srcStat.mtimeMs) <= 10 &&
        getVideoCodec(dstPath) === 'h264'
      ) {
        needsTranscode = false;
      }
    }

    if (needsTranscode) {
      if (fs.existsSync(dstPath)) {
        fs.chmodSync(dstPath, 0o666);
      }
      const tmpPath = `${dstPath}.tmp.mp4`;
      let transcoded = false;

      for (const enc of encoders) {
        try {
          execFileSync(
            'ffmpeg',
            [
              '-y',
              '-i',
              srcPath,
              '-map_metadata',
              '-1',
              '-c:v',
              enc,
              '-pix_fmt',
              'yuv420p',
              '-b:v',
              '3500k',
              '-movflags',
              '+faststart',
              '-an',
              tmpPath,
            ],
            { stdio: 'ignore' }
          );
          if (fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 1024) {
            fs.renameSync(tmpPath, dstPath);
            fs.chmodSync(dstPath, 0o666);
            fs.utimesSync(dstPath, srcStat.atime, srcStat.mtime);
            transcoded = true;
            break;
          }
        } catch {
          fs.rmSync(tmpPath, { force: true });
        }
      }

      if (!transcoded) {
        fs.copyFileSync(srcPath, dstPath);
        fs.chmodSync(dstPath, 0o666);
        fs.utimesSync(dstPath, srcStat.atime, srcStat.mtime);
      }
    }
  }

  return srcFiles;
}

function listMediaManifest(rootDir: string): {
  defaultMediaItems: RawMediaItem[];
  backgroundVideoItems: RawMediaItem[];
} {
  const sourceBaseDir = path.resolve(rootDir, '../放入圣诞树视频图片素材');
  const warmImagesDir = path.resolve(rootDir, 'public/warm-winter/images');
  const warmVideosDir = path.resolve(rootDir, 'public/warm-winter/videos');
  const warmPostersDir = path.resolve(rootDir, 'public/warm-winter/posters');

  const buildWarmVideoItems = (videoNames: string[]): RawMediaItem[] =>
    videoNames.map((name) => {
      const stem = name.replace(/\.[^.]+$/, '');
      const posterFile = `${stem}.webp`;
      const hasPoster = fs.existsSync(path.join(warmPostersDir, posterFile));
      return {
        url: `warm-winter/videos/${encodeURIComponent(name)}`,
        kind: 'video',
        label: stem,
        ...(hasPoster ? { posterUrl: `warm-winter/posters/${encodeURIComponent(posterFile)}` } : {}),
      };
    });

  if (fs.existsSync(sourceBaseDir)) {
    const imageNames = syncImagesWithWebP(
      path.join(sourceBaseDir, '图片'),
      warmImagesDir,
      IMAGE_EXT_RE
    );
    const videoNames = syncVideosWithH264(
      path.join(sourceBaseDir, '视频'),
      warmVideosDir,
      VIDEO_EXT_RE
    );
    syncVideoPosters(warmVideosDir, warmPostersDir, videoNames);

    const images: RawMediaItem[] = imageNames.map((name) => ({
      url: `warm-winter/images/${encodeURIComponent(name)}`,
      kind: 'image',
      label: name.replace(/\.[^.]+$/, ''),
    }));
    const videos = buildWarmVideoItems(videoNames);

    if (images.length > 0 || videos.length > 0) {
      return {
        defaultMediaItems: interleaveMedia(images, videos),
        backgroundVideoItems: videos,
      };
    }
  }

  // Priority 2: Direct public/warm-winter/{images,videos,posters} for standalone open-source clones
  if (fs.existsSync(warmImagesDir) || fs.existsSync(warmVideosDir)) {
    const imageNames = fs.existsSync(warmImagesDir)
      ? sortMediaNames(fs.readdirSync(warmImagesDir).filter((name) => IMAGE_EXT_RE.test(name)))
      : [];
    const videoNames = fs.existsSync(warmVideosDir)
      ? sortMediaNames(fs.readdirSync(warmVideosDir).filter((name) => VIDEO_EXT_RE.test(name)))
      : [];
    const images: RawMediaItem[] = imageNames.map((name) => ({
      url: `warm-winter/images/${encodeURIComponent(name)}`,
      kind: 'image',
      label: name.replace(/\.[^.]+$/, ''),
    }));
    const videos = buildWarmVideoItems(videoNames);
    if (images.length > 0 || videos.length > 0) {
      return {
        defaultMediaItems: interleaveMedia(images, videos),
        backgroundVideoItems: videos,
      };
    }
  }

  // Fallback to public/photos if user asset folder is absent
  const photosDir = path.resolve(rootDir, 'public/photos');
  if (!fs.existsSync(photosDir)) {
    return { defaultMediaItems: [], backgroundVideoItems: [] };
  }
  const files = sortMediaNames(
    fs
      .readdirSync(photosDir)
      .filter((name) => IMAGE_EXT_RE.test(name) || VIDEO_EXT_RE.test(name))
  );
  const images: RawMediaItem[] = [];
  const videos: RawMediaItem[] = [];
  for (const name of files) {
    const kind: 'image' | 'video' = VIDEO_EXT_RE.test(name) ? 'video' : 'image';
    const item: RawMediaItem = {
      url: `photos/${encodeURIComponent(name)}`,
      kind,
      label: name.replace(/\.[^.]+$/, ''),
    };
    if (kind === 'video') videos.push(item);
    else images.push(item);
  }
  return {
    defaultMediaItems: interleaveMedia(images, videos),
    backgroundVideoItems: videos,
  };
}

function photoManifestPlugin(): Plugin {
  const virtualId = 'virtual:photo-manifest';
  const resolvedVirtualId = '\0' + virtualId;
  let rootDir = process.cwd();

  return {
    name: 'photo-manifest-plugin',
    configResolved(config) {
      rootDir = config.root;
    },
    buildStart() {
      if (!isStandalone) {
        listMediaManifest(rootDir);
      }
    },
    resolveId(id) {
      if (id === virtualId) return resolvedVirtualId;
    },
    load(id) {
      if (id === resolvedVirtualId) {
        if (isStandalone) {
          return [
            'export const defaultMediaItems = [];',
            'export const backgroundVideoItems = [];',
          ].join('\n');
        }
        const { defaultMediaItems, backgroundVideoItems } = listMediaManifest(rootDir);
        return [
          `export const defaultMediaItems = ${JSON.stringify(defaultMediaItems)};`,
          `export const backgroundVideoItems = ${JSON.stringify(backgroundVideoItems)};`,
        ].join('\n');
      }
    },
    configureServer(server) {
      const hasExternalSource = fs.existsSync(path.resolve(rootDir, '../放入圣诞树视频图片素材'));
      const watchDirs = hasExternalSource
        ? [
            path.resolve(rootDir, '../放入圣诞树视频图片素材/图片'),
            path.resolve(rootDir, '../放入圣诞树视频图片素材/视频'),
            path.resolve(rootDir, 'public/photos'),
          ]
        : [
            path.resolve(rootDir, 'public/warm-winter/images'),
            path.resolve(rootDir, 'public/warm-winter/videos'),
            path.resolve(rootDir, 'public/photos'),
          ];
      for (const dir of watchDirs) {
        if (fs.existsSync(dir)) {
          server.watcher.add(dir);
        }
      }
      const reload = (file: string) => {
        if (watchDirs.some((dir) => file.startsWith(dir))) {
          const mod = server.moduleGraph.getModuleById(resolvedVirtualId);
          if (mod) server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: 'full-reload' });
        }
      };
      server.watcher.on('add', reload);
      server.watcher.on('unlink', reload);
      server.watcher.on('change', reload);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), photoManifestPlugin()],
  ...(isStandalone
    ? {
        build: {
          outDir: 'dist-standalone',
          emptyOutDir: true,
          cssCodeSplit: false,
          assetsInlineLimit: 100_000_000,
          rollupOptions: {
            output: {
              inlineDynamicImports: true,
            },
          },
        },
      }
    : {}),
});
