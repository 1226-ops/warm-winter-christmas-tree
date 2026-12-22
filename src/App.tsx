import { useCallback, useEffect, useRef, useState, type ChangeEvent, type MutableRefObject } from 'react';
import { Canvas } from '@react-three/fiber';
import { Environment, Lightformer, PerspectiveCamera } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { defaultMediaItems, backgroundVideoItems, type MediaItem } from 'virtual:photo-manifest';
import {
  QUALITY_PROFILES,
  TREE_CONFIG,
  detectIsMobileDevice,
  type QualityPreset,
  type ResolvedQuality,
  type TreeMode,
} from './config/treeConfig';
import { CosmicBackdrop } from './components/CosmicBackdrop';
import { WarmWinterVideoBackdrop } from './components/WarmWinterVideoBackdrop';
import { CosmicGenesisFX } from './components/CosmicGenesisFX';
import { TreeFoliage } from './components/TreeFoliage';
import { OpticalFlares } from './components/OpticalFlares';
import { TopStar } from './components/TopStar';
import { FairyLights, ChristmasElements, TreeBaseGifts } from './components/TreeDecorations';
import { PhotoOrnaments } from './components/PhotoOrnaments';
import { CameraDirector } from './components/CameraDirector';
import { GestureController } from './components/GestureController';
import {
  clearAllMediaSlots,
  loadMediaSlot,
  saveMediaSlot,
  type StoredMediaRecord,
} from './utils/localMediaStore';
import {
  exportAndShareGiftBox,
  parseGiftBoxFile,
  type GiftBoxMediaFile,
} from './utils/giftBox';

interface SceneProps {
  mode: TreeMode;
  quality: ResolvedQuality;
  introTimeRef: MutableRefObject<number>;
  freezeIntro: boolean;
  rotationSpeed: number;
  pitchSpeed: number;
  mediaItems: MediaItem[];
  bgMediaItems: MediaItem[];
  bgVideoEnabled: boolean;
  selectedCardIndex: number | null;
  onIntroComplete: () => void;
  onSelectCard: (idx: number | null) => void;
}

function ChristmasExperience({
  mode,
  quality,
  introTimeRef,
  freezeIntro,
  rotationSpeed,
  pitchSpeed,
  mediaItems,
  bgMediaItems,
  bgVideoEnabled,
  selectedCardIndex,
  onIntroComplete,
  onSelectCard,
}: SceneProps) {
  return (
    <>
      <PerspectiveCamera
        makeDefault
        position={[
          TREE_CONFIG.camera.heroPos.x,
          TREE_CONFIG.camera.heroPos.y,
          TREE_CONFIG.camera.heroPos.z,
        ]}
        fov={TREE_CONFIG.camera.fov}
        near={0.2}
        far={420}
      />

      <CameraDirector
        mode={mode}
        introTimeRef={introTimeRef}
        freezeIntro={freezeIntro}
        pauseAutoRotate={selectedCardIndex !== null}
        rotationSpeed={rotationSpeed}
        pitchSpeed={pitchSpeed}
        onIntroComplete={onIntroComplete}
      />

      <CosmicBackdrop introTimeRef={introTimeRef} quality={quality} />
      <WarmWinterVideoBackdrop
        introTimeRef={introTimeRef}
        videos={bgMediaItems}
        enabled={bgVideoEnabled}
      />
      {/* Procedural offline-safe cosmic studio reflections: zero CDN stall, crisp silver-gold sheen */}
      <Environment resolution={256} frames={1}>
        <Lightformer form="ring" intensity={2.2} color="#fff2db" scale={18} position={[0, 14, 8]} target={[0, 0, 0]} />
        <Lightformer form="circle" intensity={1.8} color="#a8c8ff" scale={12} position={[-18, 8, -10]} target={[0, 0, 0]} />
        <Lightformer form="rect" intensity={1.7} color="#ffe6b5" scale={[24, 6, 1]} position={[14, -6, 16]} target={[0, 0, 0]} />
      </Environment>

      <ambientLight intensity={0.62} color="#454e72" />
      <pointLight position={[28, 26, 28]} intensity={95} color="#ffebd0" />
      <pointLight position={[-28, 14, -22]} intensity={58} color="#a8c8ff" />
      <pointLight position={[0, -14, 18]} intensity={48} color="#ffd59e" />

      {/* Single unified tree group: genesis FX, sculpted pine foliage, cinema flares, lights, ornaments, gifts, Polaroids & orb */}
      <group position={[0, TREE_CONFIG.tree.yOffset, 0]}>
        <CosmicGenesisFX mode={mode} introTimeRef={introTimeRef} />
        <TreeFoliage mode={mode} introTimeRef={introTimeRef} quality={quality} />
        <OpticalFlares mode={mode} introTimeRef={introTimeRef} />
        <FairyLights mode={mode} introTimeRef={introTimeRef} />
        <ChristmasElements mode={mode} introTimeRef={introTimeRef} />
        <TreeBaseGifts mode={mode} introTimeRef={introTimeRef} />
        <PhotoOrnaments
          mode={mode}
          introTimeRef={introTimeRef}
          mediaItems={mediaItems}
          lazyVideos={quality === 'smooth'}
          selectedCardIndex={selectedCardIndex}
          onSelectCard={onSelectCard}
        />
        <TopStar mode={mode} introTimeRef={introTimeRef} />
      </group>

      {/* HalfFloatType on mobile/smooth for WebGL FBO compatibility; FloatType on desktop high */}
      <EffectComposer
        key={quality}
        frameBufferType={quality === 'smooth' ? THREE.HalfFloatType : THREE.FloatType}
        multisampling={0}
      >
        <Bloom
          luminanceThreshold={0.76}
          luminanceSmoothing={0.38}
          intensity={0.82}
          radius={0.58}
          mipmapBlur
        />
        <Vignette eskil={false} offset={0.22} darkness={0.76} />
      </EffectComposer>
    </>
  );
}

function getInitialParams() {
  const params = new URLSearchParams(window.location.search);
  const clean = params.get('clean') === '1';
  const skipIntro = params.get('skipIntro') === '1';
  const freeze = params.get('freeze') === '1';
  const seekRaw = params.get('t');
  const seekTime = seekRaw !== null ? Number.parseFloat(seekRaw) : NaN;
  return {
    clean,
    skipIntro,
    freeze,
    seekTime: Number.isFinite(seekTime) && seekTime >= 0 ? seekTime : null,
  };
}

export default function App() {
  const initParams = useRef(getInitialParams()).current;
  const [mode, setMode] = useState<TreeMode>(() => {
    if (initParams.skipIntro) return 'FORMED';
    if (initParams.seekTime !== null && initParams.seekTime >= TREE_CONFIG.intro.totalDuration) {
      return 'FORMED';
    }
    return 'INTRO';
  });

  const introTimeRef = useRef<number>(
    initParams.skipIntro
      ? TREE_CONFIG.intro.totalDuration + 3.0
      : initParams.seekTime !== null
        ? initParams.seekTime
        : 0
  );

  const [mediaItems, setMediaItems] = useState<MediaItem[]>(defaultMediaItems);
  const uploadedBlobUrlsRef = useRef<string[]>([]);
  const [bgMediaItems, setBgMediaItems] = useState<MediaItem[]>(backgroundVideoItems);
  const uploadedBgBlobUrlsRef = useRef<string[]>([]);
  const customTreeFilesRef = useRef<GiftBoxMediaFile[]>([]);
  const customBgFilesRef = useRef<GiftBoxMediaFile[]>([]);
  const [hasCustomMedia, setHasCustomMedia] = useState(false);
  const [giftBusy, setGiftBusy] = useState(false);
  const [giftStatus, setGiftStatus] = useState('');
  const [selectedCardIndex, setSelectedCardIndex] = useState<number | null>(null);
  const [isMobile, setIsMobile] = useState(() => detectIsMobileDevice());
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>('auto');
  const resolvedQuality: ResolvedQuality =
    qualityPreset === 'auto' ? (isMobile ? 'smooth' : 'high') : qualityPreset;
  const [gestureEnabled, setGestureEnabled] = useState(false);
  const [debugMode, setDebugMode] = useState(false);
  const [aiStatus, setAiStatus] = useState('手势未开启');
  const [bgVideoEnabled, setBgVideoEnabled] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [rotationSpeed, setRotationSpeed] = useState(0);
  const [pitchSpeed, setPitchSpeed] = useState(0);
  const [hudHidden, setHudHidden] = useState(initParams.clean);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);
  const giftBoxInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onResize = () => setIsMobile(detectIsMobileDevice());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleCycleQuality = useCallback(() => {
    setQualityPreset((prev) => (prev === 'auto' ? 'smooth' : prev === 'smooth' ? 'high' : 'auto'));
  }, []);

  const handleSelectCard = useCallback((idx: number | null) => {
    setSelectedCardIndex((prev) => (idx === null || prev === idx ? null : idx));
  }, []);

  const handleIntroComplete = useCallback(() => {
    setMode('FORMED');
  }, []);

  const handleReplayIntro = useCallback(() => {
    setSelectedCardIndex(null);
    introTimeRef.current = 0;
    setMode('INTRO');
  }, []);

  const handleToggleDisperse = useCallback(() => {
    setSelectedCardIndex(null);
    if (mode === 'INTRO') {
      introTimeRef.current = TREE_CONFIG.intro.totalDuration + 2.0;
      setMode('FORMED');
      return;
    }
    setMode((prev) => (prev === 'CHAOS' ? 'FORMED' : 'CHAOS'));
  }, [mode]);

  const handleGestureState = useCallback((next: 'CHAOS' | 'FORMED') => {
    setMode((prev) => (prev === 'INTRO' ? prev : next));
  }, []);

  const handleGestureMove = useCallback((az: number, pol: number) => {
    setRotationSpeed(az);
    setPitchSpeed(pol);
  }, []);

  const handleUploadMedia = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    uploadedBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    const { urls, items, storable } = filesToMediaItems(files);
    uploadedBlobUrlsRef.current = urls;
    customTreeFilesRef.current = storable.map((s) => ({
      blob: s.file,
      kind: s.kind,
      label: s.label,
    }));
    setSelectedCardIndex(null);
    setMediaItems(items);
    setHasCustomMedia(true);
    setGiftStatus('');
    saveMediaSlot('tree', storable).catch(() => {});
    e.target.value = '';
  }, []);

  const handleUploadBackdrop = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    uploadedBgBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    const { urls, items, storable } = filesToMediaItems(files);
    uploadedBgBlobUrlsRef.current = urls;
    customBgFilesRef.current = storable.map((s) => ({
      blob: s.file,
      kind: s.kind,
      label: s.label,
    }));
    setBgMediaItems(items);
    setBgVideoEnabled(true);
    setHasCustomMedia(true);
    setGiftStatus('');
    saveMediaSlot('backdrop', storable).catch(() => {});
    e.target.value = '';
  }, []);

  const handleResetDefaultMedia = useCallback(() => {
    uploadedBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    uploadedBgBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    uploadedBlobUrlsRef.current = [];
    uploadedBgBlobUrlsRef.current = [];
    customTreeFilesRef.current = [];
    customBgFilesRef.current = [];
    setSelectedCardIndex(null);
    setMediaItems(defaultMediaItems);
    setBgMediaItems(backgroundVideoItems);
    setHasCustomMedia(false);
    setGiftStatus('');
    clearAllMediaSlots().catch(() => {});
  }, []);

  const handleExportGiftBox = useCallback(async () => {
    if (giftBusy) return;
    const treeFiles = customTreeFilesRef.current;
    const backdropFiles = customBgFilesRef.current;
    if (treeFiles.length === 0 && backdropFiles.length === 0) {
      setGiftStatus('请先换树身或背景素材，再导出专属礼盒');
      return;
    }

    setGiftBusy(true);
    try {
      const res = await exportAndShareGiftBox({
        treeFiles,
        backdropFiles,
        onProgress: (msg) => setGiftStatus(msg),
      });
      const sizeMb = (res.size / (1024 * 1024)).toFixed(1);
      setGiftStatus(
        res.method === 'download'
          ? `已下载专属礼盒（${sizeMb} MB），发给对方后在 App/网页点导入即可`
          : `已生成专属礼盒（${sizeMb} MB）并打开分享`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setGiftStatus(`导出失败：${msg}`);
    } finally {
      setGiftBusy(false);
    }
  }, [giftBusy]);

  const handleImportGiftBox = useCallback(async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || giftBusy) return;

    setGiftBusy(true);
    setGiftStatus('正在读取专属礼盒...');
    try {
      const { treeFiles, backdropFiles } = await parseGiftBoxFile(file);
      if (treeFiles.length > 0) {
        const { urls, items } = recordsToMediaItems(treeFiles);
        uploadedBlobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
        uploadedBlobUrlsRef.current = urls;
        customTreeFilesRef.current = treeFiles;
        setSelectedCardIndex(null);
        setMediaItems(items);
        saveMediaSlot(
          'tree',
          treeFiles.map((f) => ({ file: f.blob, kind: f.kind, label: f.label }))
        ).catch(() => {});
      }
      if (backdropFiles.length > 0) {
        const { urls, items } = recordsToMediaItems(backdropFiles);
        uploadedBgBlobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
        uploadedBgBlobUrlsRef.current = urls;
        customBgFilesRef.current = backdropFiles;
        setBgMediaItems(items);
        setBgVideoEnabled(true);
        saveMediaSlot(
          'backdrop',
          backdropFiles.map((f) => ({ file: f.blob, kind: f.kind, label: f.label }))
        ).catch(() => {});
      }
      setHasCustomMedia(true);
      setGiftStatus(
        `已导入专属礼盒（${treeFiles.length} 树身 · ${backdropFiles.length} 背景），已自动保存`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setGiftStatus(`导入失败：${msg}`);
    } finally {
      setGiftBusy(false);
    }
  }, [giftBusy]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [treeRecords, bgRecords] = await Promise.all([
        loadMediaSlot('tree'),
        loadMediaSlot('backdrop'),
      ]);
      if (cancelled) return;

      let restored = false;
      if (treeRecords.length > 0) {
        const { urls, items } = recordsToMediaItems(treeRecords);
        uploadedBlobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
        uploadedBlobUrlsRef.current = urls;
        customTreeFilesRef.current = treeRecords.map((r) => ({
          blob: r.blob,
          kind: r.kind,
          label: r.label,
        }));
        setMediaItems(items);
        restored = true;
      }

      if (bgRecords.length > 0) {
        const { urls, items } = recordsToMediaItems(bgRecords);
        uploadedBgBlobUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
        uploadedBgBlobUrlsRef.current = urls;
        customBgFilesRef.current = bgRecords.map((r) => ({
          blob: r.blob,
          kind: r.kind,
          label: r.label,
        }));
        setBgMediaItems(items);
        setBgVideoEnabled(true);
        restored = true;
      }

      if (restored) setHasCustomMedia(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      uploadedBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      uploadedBgBlobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  // Keyboard shortcuts: R = Replay, Space = Disperse/Assemble, H = Clean Recording HUD toggle, Esc = shrink card
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedCardIndex(null);
      } else if (e.key === 'h' || e.key === 'H') {
        setHudHidden((v) => !v);
      } else if (e.key === 'r' || e.key === 'R') {
        handleReplayIntro();
      } else if (e.code === 'Space') {
        e.preventDefault();
        handleToggleDisperse();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleReplayIntro, handleToggleDisperse]);

  const isIntro = mode === 'INTRO';
  const photoCount = mediaItems.filter((m) => m.kind === 'image').length;
  const videoCount = mediaItems.filter((m) => m.kind === 'video').length;
  const qualityLabel =
    qualityPreset === 'auto'
      ? `画质：自动(${resolvedQuality === 'smooth' ? '高清' : '极致'})`
      : qualityPreset === 'smooth'
        ? '画质：标准高清'
        : '画质：极致82K';

  return (
    <div style={{ width: '100vw', height: '100dvh', backgroundColor: TREE_CONFIG.colors.bg, position: 'relative', overflow: 'hidden', touchAction: 'none' }}>
      <div style={{ width: '100%', height: '100%', position: 'absolute', inset: 0, zIndex: 1 }}>
        <Canvas
          onPointerMissed={() => setSelectedCardIndex(null)}
          dpr={QUALITY_PROFILES[resolvedQuality].dpr}
          gl={{
            antialias: !isMobile && resolvedQuality === 'high',
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.02,
          }}
        >
          <ChristmasExperience
            mode={mode}
            quality={resolvedQuality}
            introTimeRef={introTimeRef}
            freezeIntro={initParams.freeze}
            rotationSpeed={rotationSpeed}
            pitchSpeed={pitchSpeed}
            mediaItems={mediaItems}
            bgMediaItems={bgMediaItems}
            bgVideoEnabled={bgVideoEnabled}
            selectedCardIndex={selectedCardIndex}
            onIntroComplete={handleIntroComplete}
            onSelectCard={handleSelectCard}
          />
        </Canvas>
      </div>

      <GestureController
        enabled={gestureEnabled}
        debugMode={debugMode}
        onGesture={handleGestureState}
        onMove={handleGestureMove}
        onStatus={setAiStatus}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/mp4,video/webm,video/quicktime"
        multiple
        onChange={handleUploadMedia}
        style={{ display: 'none' }}
      />
      <input
        ref={bgFileInputRef}
        type="file"
        accept="image/*,video/mp4,video/webm,video/quicktime"
        multiple
        onChange={handleUploadBackdrop}
        style={{ display: 'none' }}
      />
      <input
        ref={giftBoxInputRef}
        type="file"
        accept="*/*"
        onChange={handleImportGiftBox}
        style={{ display: 'none' }}
      />

      {/* Collapsed Discreet Corner Drawer HUD (>99% clean viewport by default; H key hides even the corner pill) */}
      {!hudHidden && (
        <>
          {panelOpen && (
            <div
              style={{
                position: 'absolute',
                bottom: 'calc(64px + env(safe-area-inset-bottom, 0px))',
                right: 'calc(16px + env(safe-area-inset-right, 0px))',
                width: isMobile ? 'min(290px, calc(100vw - 32px))' : 272,
                maxWidth: 'calc(100vw - 32px)',
                maxHeight: 'calc(100dvh - 90px - env(safe-area-inset-bottom, 0px))',
                overflowY: 'auto',
                zIndex: 20,
                padding: 14,
                borderRadius: 12,
                background: 'rgba(10, 18, 36, 0.80)',
                border: '1px solid rgba(255, 216, 117, 0.34)',
                backdropFilter: 'blur(12px)',
                boxShadow: '0 16px 40px rgba(0, 0, 0, 0.48)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                userSelect: 'none',
              }}
            >
              <div>
                <div style={{ fontSize: 10, letterSpacing: 2.0, color: 'rgba(255,216,117,0.82)', textTransform: 'uppercase' }}>
                  三角洲暖冬节 · WARM WINTER
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#ffe39c', marginTop: 2 }}>
                  {photoCount}图{videoCount > 0 ? ` · ${videoCount}视频` : ''}{' '}
                  <span style={{ fontSize: 11, fontWeight: 400, color: 'rgba(245,239,224,0.65)' }}>
                    · {TREE_CONFIG.counts.ornaments} 挂卡
                  </span>
                </div>
              </div>

              <button
                onClick={handleToggleDisperse}
                style={{ ...btnPrimaryStyle, width: '100%', minHeight: isMobile ? 40 : undefined }}
              >
                {isIntro
                  ? '跳过开场'
                  : mode === 'CHAOS'
                    ? isMobile ? '聚合圣诞树' : '聚合圣诞树 (Space)'
                    : isMobile ? '散开星空' : '散开星空 (Space)'}
              </button>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
                <button
                  onClick={handleReplayIntro}
                  style={btnStyle(false, isMobile)}
                  title={isMobile ? undefined : '快捷键 R'}
                >
                  {isMobile ? '重播开场' : '重播开场 (R)'}
                </button>

                <button
                  onClick={() => setBgVideoEnabled((prev) => !prev)}
                  style={btnStyle(bgVideoEnabled, isMobile)}
                >
                  背景轮播：{bgVideoEnabled ? '开' : '关'}
                </button>

                <button onClick={() => fileInputRef.current?.click()} style={btnStyle(false, isMobile)}>
                  换树身素材 ({mediaItems.length})
                </button>

                <button onClick={() => bgFileInputRef.current?.click()} style={btnStyle(false, isMobile)}>
                  换背景图/视频 ({bgMediaItems.length})
                </button>

                <button
                  onClick={handleCycleQuality}
                  style={btnStyle(qualityPreset !== 'auto', isMobile)}
                >
                  {qualityLabel}
                </button>

                <button
                  onClick={() => {
                    setGestureEnabled((prev) => {
                      const next = !prev;
                      if (!next) setDebugMode(false);
                      return next;
                    });
                  }}
                  style={btnStyle(gestureEnabled, isMobile)}
                >
                  {gestureEnabled ? '关闭手势' : '开启手势'}
                </button>

                {gestureEnabled && (
                  <button onClick={() => setDebugMode((v) => !v)} style={btnStyle(debugMode, isMobile)}>
                    {debugMode ? '隐藏画面' : '摄像头预览'}
                  </button>
                )}

                <button
                  onClick={() => {
                    setPanelOpen(false);
                    setHudHidden(true);
                  }}
                  style={{ ...btnStyle(false, isMobile), gridColumn: gestureEnabled ? '1 / -1' : 'auto' }}
                >
                  {isMobile ? '隐藏全部 UI' : '隐藏全部 UI (H)'}
                </button>

                {hasCustomMedia && (
                  <button
                    onClick={handleResetDefaultMedia}
                    style={{ ...btnStyle(false, isMobile), gridColumn: '1 / -1' }}
                  >
                    恢复默认素材
                  </button>
                )}

                <button
                  disabled={giftBusy}
                  onClick={handleExportGiftBox}
                  style={{ ...btnPrimaryStyle, padding: '8px 10px', opacity: giftBusy ? 0.65 : 1 }}
                >
                  导出专属礼盒
                </button>

                <button
                  disabled={giftBusy}
                  onClick={() => giftBoxInputRef.current?.click()}
                  style={{ ...btnStyle(false, isMobile), opacity: giftBusy ? 0.65 : 1 }}
                >
                  导入专属礼盒
                </button>
              </div>

              {giftStatus && (
                <div style={{ fontSize: 11, color: '#ffe39c', lineHeight: 1.35, textAlign: 'center' }}>
                  {giftStatus}
                </div>
              )}

              {gestureEnabled && (
                <div style={{ fontSize: 11, color: '#ffd875', lineHeight: 1.35 }}>
                  {aiStatus}
                </div>
              )}

              <div style={{ fontSize: 10.5, color: 'rgba(245,239,224,0.58)', textAlign: 'center', paddingTop: 2 }}>
                {isMobile ? '单指旋转 · 双指缩放 · 点击卡片放大' : '拖拽旋转 · 滚轮缩放 · 点击卡片放大'}
              </div>
            </div>
          )}

          <button
            onClick={() => setPanelOpen((v) => !v)}
            style={{
              position: 'absolute',
              bottom: 'calc(18px + env(safe-area-inset-bottom, 0px))',
              right: 'calc(18px + env(safe-area-inset-right, 0px))',
              zIndex: 21,
              padding: isMobile ? '9px 15px' : '7px 13px',
              minHeight: isMobile ? 38 : undefined,
              borderRadius: 999,
              border: '1px solid rgba(255, 216, 117, 0.40)',
              background: panelOpen ? 'rgba(255, 216, 117, 0.92)' : 'rgba(10, 18, 36, 0.56)',
              color: panelOpen ? '#1b1106' : '#f7ebd2',
              fontSize: 12,
              fontWeight: 600,
              letterSpacing: 0.8,
              cursor: 'pointer',
              backdropFilter: 'blur(8px)',
              opacity: panelOpen ? 0.96 : isMobile ? 0.68 : 0.48,
              transition: 'opacity 0.25s ease, background 0.2s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.opacity = '0.96';
            }}
            onMouseLeave={(e) => {
              if (!panelOpen) e.currentTarget.style.opacity = isMobile ? '0.68' : '0.48';
            }}
          >
            {panelOpen ? '× 收起' : '⚙ 控制'}
          </button>
        </>
      )}

    </div>
  );
}

function recordsToMediaItems(records: StoredMediaRecord[]): { urls: string[]; items: MediaItem[] } {
  const urls: string[] = [];
  const items: MediaItem[] = records.map((rec) => {
    const url = URL.createObjectURL(rec.blob);
    urls.push(url);
    return { url, kind: rec.kind, label: rec.label };
  });
  return { urls, items };
}

function filesToMediaItems(files: FileList): {
  urls: string[];
  items: MediaItem[];
  storable: Array<{ file: Blob; kind: 'image' | 'video'; label: string }>;
} {
  const urls: string[] = [];
  const storable: Array<{ file: Blob; kind: 'image' | 'video'; label: string }> = [];
  const items: MediaItem[] = Array.from(files).map((f) => {
    const url = URL.createObjectURL(f);
    urls.push(url);
    const isVideo = f.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(f.name);
    const kind = isVideo ? 'video' : 'image';
    const label = f.name.replace(/\.[^.]+$/, '');
    storable.push({ file: f, kind, label });
    return { url, kind, label };
  });
  return { urls, items, storable };
}

function btnStyle(active: boolean, isMobile = false) {
  return {
    padding: isMobile ? '9px 10px' : '8px 10px',
    minHeight: isMobile ? 38 : undefined,
    borderRadius: 8,
    border: active ? '1px solid #ffd875' : '1px solid rgba(255, 216, 117, 0.36)',
    background: active ? 'rgba(255, 216, 117, 0.90)' : 'rgba(10, 18, 36, 0.60)',
    color: active ? '#1b1106' : '#f7ebd2',
    fontSize: 12,
    fontWeight: 600,
    letterSpacing: 0.4,
    cursor: 'pointer',
    backdropFilter: 'blur(8px)',
  } as const;
}

const btnPrimaryStyle = {
  padding: '8px 18px',
  borderRadius: 8,
  border: '1px solid rgba(255, 216, 117, 0.82)',
  background: 'linear-gradient(135deg, rgba(217, 50, 72, 0.36), rgba(255, 214, 117, 0.28))',
  color: '#ffe39c',
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: 1.6,
  cursor: 'pointer',
  backdropFilter: 'blur(8px)',
} as const;
