import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { MediaItem } from 'virtual:photo-manifest';
import { TREE_CONFIG, computeIntroMetrics, smoothstep } from '../config/treeConfig';

const VIDEO_BACKDROP_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

const VIDEO_BACKDROP_FRAGMENT = /* glsl */ `
  uniform sampler2D uTexA;
  uniform sampler2D uTexB;
  uniform float uAspectA;
  uniform float uAspectB;
  uniform float uViewAspect;
  uniform float uMix;
  uniform float uMasterOpacity;
  uniform float uSkyReveal;
  varying vec2 vUv;

  vec2 getCoverUv(vec2 uv, float vidAspect, float viewAspect) {
    vec2 s = vec2(1.0);
    if (viewAspect > vidAspect) {
      s.y = vidAspect / viewAspect;
    } else {
      s.x = viewAspect / vidAspect;
    }
    return (uv - 0.5) * s + 0.5;
  }

  vec2 getContainUv(vec2 uv, float vidAspect, float viewAspect) {
    vec2 s = vec2(1.0);
    if (viewAspect > vidAspect) {
      s.x = viewAspect / vidAspect;
    } else {
      s.y = vidAspect / viewAspect;
    }
    return (uv - 0.5) * s + 0.5;
  }

  vec3 sampleBlurred5(sampler2D tex, vec2 uv, float rad) {
    vec3 c = texture2D(tex, clamp(uv, 0.002, 0.998)).rgb * 0.36;
    c += texture2D(tex, clamp(uv + vec2(rad, 0.0), 0.002, 0.998)).rgb * 0.16;
    c += texture2D(tex, clamp(uv - vec2(rad, 0.0), 0.002, 0.998)).rgb * 0.16;
    c += texture2D(tex, clamp(uv + vec2(0.0, rad), 0.002, 0.998)).rgb * 0.16;
    c += texture2D(tex, clamp(uv - vec2(0.0, rad), 0.002, 0.998)).rgb * 0.16;
    return c;
  }

  vec3 sampleBlurred9(sampler2D tex, vec2 uv, float rad) {
    vec3 c = texture2D(tex, clamp(uv, 0.002, 0.998)).rgb * 0.20;
    c += texture2D(tex, clamp(uv + vec2(rad, 0.0), 0.002, 0.998)).rgb * 0.12;
    c += texture2D(tex, clamp(uv - vec2(rad, 0.0), 0.002, 0.998)).rgb * 0.12;
    c += texture2D(tex, clamp(uv + vec2(0.0, rad), 0.002, 0.998)).rgb * 0.12;
    c += texture2D(tex, clamp(uv - vec2(0.0, rad), 0.002, 0.998)).rgb * 0.12;
    c += texture2D(tex, clamp(uv + vec2(rad, rad), 0.002, 0.998)).rgb * 0.08;
    c += texture2D(tex, clamp(uv + vec2(-rad, rad), 0.002, 0.998)).rgb * 0.08;
    c += texture2D(tex, clamp(uv + vec2(rad, -rad), 0.002, 0.998)).rgb * 0.08;
    c += texture2D(tex, clamp(uv + vec2(-rad, -rad), 0.002, 0.998)).rgb * 0.08;
    return c;
  }

  vec3 sampleVideo(sampler2D tex, vec2 uv, float vidAspect, float viewAspect) {
    vec2 coverUv = getCoverUv(uv, vidAspect, viewAspect);
    if (vidAspect >= 1.1) {
      return sampleBlurred5(tex, coverUv, 0.0025);
    }
    vec3 backCol = sampleBlurred9(tex, coverUv, 0.014) * 0.55;
    vec2 containUv = getContainUv(uv, vidAspect, viewAspect);
    float feather =
      smoothstep(0.0, 0.14, containUv.x) *
      smoothstep(1.0, 0.86, containUv.x) *
      smoothstep(0.0, 0.06, containUv.y) *
      smoothstep(1.0, 0.94, containUv.y);
    vec3 frontCol = sampleBlurred5(tex, containUv, 0.0018);
    return mix(backCol, frontCol, feather);
  }

  void main() {
    float up = clamp(vUv.y, 0.0, 1.0);
    vec3 zenithCol = vec3(0.039, 0.090, 0.212);
    vec3 midSkyCol = vec3(0.078, 0.149, 0.322);
    vec3 horizonGlow = vec3(0.38, 0.21, 0.18);

    vec3 bgCol = mix(midSkyCol, zenithCol, smoothstep(0.25, 0.92, up));
    float horizonBand = exp(-pow((up - 0.14) * 3.2, 2.0));
    bgCol += horizonGlow * horizonBand * (0.45 + 0.55 * uSkyReveal);

    float dx = abs(vUv.x - 0.5) * 2.0;
    float wingCurve = 0.34 + 0.28 * pow(max(0.0001, dx), 1.35);
    float flankWing = exp(-pow((up - wingCurve) * 5.2, 2.0));
    float flankClear = smoothstep(0.10, 0.45, abs(vUv.x - 0.5));
    bgCol += mix(vec3(0.14, 0.26, 0.48), vec3(0.38, 0.30, 0.22), dx) *
      flankWing * flankClear * uSkyReveal * 0.20;

    if (uMasterOpacity > 0.002) {
      vec3 colA = sampleVideo(uTexA, vUv, max(0.3, uAspectA), max(0.3, uViewAspect));
      vec3 colB = sampleVideo(uTexB, vUv, max(0.3, uAspectB), max(0.3, uViewAspect));
      vec3 vidCol = mix(colA, colB, uMix);

      float luma = dot(vidCol, vec3(0.299, 0.587, 0.114));
      vidCol = mix(vec3(luma), vidCol, 0.82);
      vidCol = vidCol * vec3(1.14, 1.00, 0.84) + vec3(0.05, 0.026, 0.01);
      vidCol = clamp(vidCol, 0.0, 0.60);

      vec2 c = (vUv - vec2(0.5, 0.47)) * vec2(1.45, 0.94);
      float flankMask = smoothstep(0.16, 0.56, length(c));
      float videoStrength = mix(0.18, 0.52, flankMask) * uMasterOpacity;
      bgCol = mix(bgCol, vidCol, videoStrength);
    }

    gl_FragColor = vec4(clamp(bgCol, 0.0, 0.60), 1.0);
  }
`;

interface VideoSlot {
  video: HTMLVideoElement;
  texture: THREE.VideoTexture;
  aspect: number;
}

interface WarmWinterVideoBackdropProps {
  introTimeRef: MutableRefObject<number>;
  videos: MediaItem[];
  enabled: boolean;
}

export function WarmWinterVideoBackdrop({
  introTimeRef,
  videos,
  enabled,
}: WarmWinterVideoBackdropProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const placeholderTex = useMemo(() => {
    const data = new Uint8Array([14, 28, 60, 255]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    return tex;
  }, []);

  useEffect(() => {
    return () => placeholderTex.dispose();
  }, [placeholderTex]);

  const uniforms = useMemo(
    () => ({
      uTexA: { value: placeholderTex as THREE.Texture },
      uTexB: { value: placeholderTex as THREE.Texture },
      uAspectA: { value: 16 / 9 },
      uAspectB: { value: 16 / 9 },
      uViewAspect: { value: 16 / 9 },
      uMix: { value: 0 },
      uMasterOpacity: { value: 0 },
      uSkyReveal: { value: 0 },
    }),
    [placeholderTex]
  );

  const slotsRef = useRef<[VideoSlot, VideoSlot] | null>(null);
  const lastPlayAttemptRef = useRef<[number, number]>([0, 0]);
  const cycleRef = useRef({
    activeSlot: 0 as 0 | 1,
    videoIdx: 0,
    crossfading: false,
    fadeElapsed: 0,
    nextPreloaded: false,
    started: false,
  });

  useEffect(() => {
    if (videos.length === 0) {
      slotsRef.current = null;
      return;
    }

    const createSlot = (): VideoSlot => {
      const video = document.createElement('video');
      video.crossOrigin = 'anonymous';
      video.loop = videos.length <= 1;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.setAttribute('x5-playsinline', 'true');
      video.setAttribute('x5-video-player-type', 'h5');
      video.preload = 'auto';

      const texture = new THREE.VideoTexture(video);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;

      const slot: VideoSlot = {
        video,
        texture,
        aspect: 16 / 9,
      };

      const updateAspect = () => {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          slot.aspect = video.videoWidth / video.videoHeight;
        }
      };
      video.addEventListener('loadedmetadata', updateAspect);
      video.addEventListener('loadeddata', updateAspect);
      return slot;
    };

    const slotA = createSlot();
    const slotB = createSlot();
    slotsRef.current = [slotA, slotB];
    lastPlayAttemptRef.current = [0, 0];
    cycleRef.current = {
      activeSlot: 0,
      videoIdx: 0,
      crossfading: false,
      fadeElapsed: 0,
      nextPreloaded: false,
      started: false,
    };

    slotA.video.src = videos[0].url;
    slotA.video.load();

    const tryResume = () => {
      const pair = slotsRef.current;
      if (!pair) return;
      const act = pair[cycleRef.current.activeSlot];
      if (act.video.paused && introTimeRef.current >= TREE_CONFIG.intro.totalDuration) {
        act.video.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', tryResume);
    window.addEventListener('touchstart', tryResume, { passive: true });

    return () => {
      window.removeEventListener('pointerdown', tryResume);
      window.removeEventListener('touchstart', tryResume);
      [slotA, slotB].forEach((s) => {
        s.video.pause();
        s.video.removeAttribute('src');
        s.video.load();
        s.texture.dispose();
      });
      slotsRef.current = null;
    };
  }, [videos, introTimeRef]);

  useFrame((state, delta) => {
    const mat = matRef.current;
    const slots = slotsRef.current;
    if (!mat) return;

    const now = state.clock.elapsedTime;
    const t = introTimeRef.current;
    const metrics = computeIntroMetrics(t);
    const { totalDuration } = TREE_CONFIG.intro;

    mat.uniforms.uViewAspect.value = state.size.width / Math.max(1, state.size.height);
    mat.uniforms.uSkyReveal.value = metrics.skyReveal;

    const masterOpacity =
      enabled && videos.length > 0 ? smoothstep(totalDuration, totalDuration + 2.4, t) : 0;
    mat.uniforms.uMasterOpacity.value = masterOpacity;

    if (!slots || !enabled || videos.length === 0 || t < totalDuration) {
      if (slots) {
        for (const s of slots) {
          if (!s.video.paused) s.video.pause();
        }
        if (t < totalDuration && cycleRef.current.started) {
          const cycle = cycleRef.current;
          const needsReloadFirst = cycle.activeSlot !== 0 || cycle.videoIdx !== 0;
          cycle.activeSlot = 0;
          cycle.videoIdx = 0;
          cycle.crossfading = false;
          cycle.fadeElapsed = 0;
          cycle.nextPreloaded = false;
          cycle.started = false;
          if (needsReloadFirst && videos.length > 0) {
            slots[0].video.src = videos[0].url;
            slots[0].video.load();
          } else if (slots[0].video.readyState >= 1) {
            slots[0].video.currentTime = 0;
          }
        }
      }
      mat.uniforms.uMix.value = 0;
      return;
    }

    cycleRef.current.started = true;

    const cycle = cycleRef.current;
    const act = slots[cycle.activeSlot];
    const stb = slots[1 - cycle.activeSlot];

    if (act.video.videoWidth > 0 && act.video.videoHeight > 0) {
      act.aspect = act.video.videoWidth / act.video.videoHeight;
    }
    if (stb.video.videoWidth > 0 && stb.video.videoHeight > 0) {
      stb.aspect = stb.video.videoWidth / stb.video.videoHeight;
    }

    if (
      !cycle.crossfading &&
      !act.video.ended &&
      act.video.paused &&
      now - lastPlayAttemptRef.current[cycle.activeSlot] > 0.6
    ) {
      lastPlayAttemptRef.current[cycle.activeSlot] = now;
      act.video.play().catch(() => {});
    }

    const actReady = act.video.readyState >= 2;
    const stbReady = stb.video.readyState >= 2;

    mat.uniforms.uTexA.value = actReady ? act.texture : placeholderTex;
    mat.uniforms.uAspectA.value = act.aspect;
    mat.uniforms.uTexB.value = stbReady ? stb.texture : placeholderTex;
    mat.uniforms.uAspectB.value = stb.aspect;

    if (masterOpacity <= 0.002 || videos.length <= 1) {
      mat.uniforms.uMix.value = 0;
      return;
    }

    const dt = Math.min(delta, 0.05);
    const rawDur = act.video.duration;
    const hasDur = Number.isFinite(rawDur) && rawDur > 0.2;

    if (
      !cycle.nextPreloaded &&
      (act.video.ended || (hasDur && act.video.currentTime >= Math.max(0.25, rawDur - 1.6)))
    ) {
      const nextIdx = (cycle.videoIdx + 1) % videos.length;
      stb.video.src = videos[nextIdx].url;
      stb.video.load();
      cycle.nextPreloaded = true;
    }

    const nearEnd = act.video.ended || (hasDur && act.video.currentTime >= Math.max(0.1, rawDur - 0.65));
    if (!cycle.crossfading && nearEnd) {
      cycle.crossfading = true;
      cycle.fadeElapsed = 0;
      if (stb.video.readyState >= 1) {
        stb.video.currentTime = 0;
      }
      if (stb.video.paused) {
        lastPlayAttemptRef.current[1 - cycle.activeSlot] = now;
        stb.video.play().catch(() => {});
      }
    }

    if (cycle.crossfading) {
      if (stb.video.paused && now - lastPlayAttemptRef.current[1 - cycle.activeSlot] > 0.4) {
        lastPlayAttemptRef.current[1 - cycle.activeSlot] = now;
        stb.video.play().catch(() => {});
      }
      cycle.fadeElapsed += dt;
      const rawMix = Math.min(1, cycle.fadeElapsed / 0.65);
      const smoothMix = rawMix * rawMix * (3 - 2 * rawMix);
      mat.uniforms.uMix.value = stbReady ? smoothMix : 0;

      if (rawMix >= 1 && (stbReady || cycle.fadeElapsed > 2.0)) {
        act.video.pause();
        cycle.activeSlot = (1 - cycle.activeSlot) as 0 | 1;
        cycle.videoIdx = (cycle.videoIdx + 1) % videos.length;
        cycle.crossfading = false;
        cycle.nextPreloaded = false;
        mat.uniforms.uTexA.value = stbReady ? stb.texture : placeholderTex;
        mat.uniforms.uAspectA.value = stb.aspect;
        mat.uniforms.uMix.value = 0;
      }
    } else {
      mat.uniforms.uMix.value = 0;
    }
  });

  return (
    <mesh frustumCulled={false} renderOrder={-10}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={VIDEO_BACKDROP_VERTEX}
        fragmentShader={VIDEO_BACKDROP_FRAGMENT}
        uniforms={uniforms}
        transparent={false}
        depthTest={false}
        depthWrite={false}
      />
    </mesh>
  );
}
