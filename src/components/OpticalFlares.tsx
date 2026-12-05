import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import {
  TREE_CONFIG,
  computeIntroMetrics,
  createSeededRandom,
  getTreeEnvelopeRadius,
  type TreeMode,
} from '../config/treeConfig';

const FLARE_VERTEX = /* glsl */ `
  attribute vec3 aGalaxyPos;
  attribute vec3 aTreePos;
  attribute vec3 aChaosPos;
  attribute vec3 aColor;
  attribute vec4 aMeta; // x: normY, y: scale, z: speed, w: phase

  uniform float uTime;
  uniform float uDisk;
  uniform float uGrow;
  uniform float uChaos;
  uniform float uBaseY;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vPulse;

  mat2 rot2(float a) {
    float s = sin(a);
    float c = cos(a);
    return mat2(c, -s, s, c);
  }

  void main() {
    float normY = aMeta.x;
    float baseScale = aMeta.y;
    float speed = aMeta.z;
    float phase = aMeta.w;

    // 1. Origin seed -> slow galactic spiral disk (synced with TreeFoliage)
    vec3 singPos = vec3(0.0, uBaseY + 0.5, 0.0);
    vec3 galPos = aGalaxyPos;
    float galR = length(galPos.xz);
    galPos.xz = rot2((uDisk * 0.45 + uTime * 0.085) * (1.2 / (0.65 + galR * 0.065))) * galPos.xz;
    vec3 diskPos = mix(singPos, galPos, uDisk);

    // 2. Identical Helical Streamline Lift synced with TreeFoliage
    float tierStart = normY * 0.50;
    float lGrow = smoothstep(tierStart, tierStart + 0.34, uGrow);
    float eGrow = lGrow * lGrow * lGrow * (lGrow * (lGrow * 6.0 - 15.0) + 10.0);
    float liftArc = sin(eGrow * 3.14159265);

    vec3 formedPos = mix(diskPos, aTreePos, eGrow);
    float spiralGlide = liftArc * (1.35 + 0.85 * normY);
    formedPos.xz = rot2(spiralGlide) * formedPos.xz;
    formedPos.xz *= 1.0 - 0.18 * liftArc * smoothstep(0.05, 0.85, normY);

    float chaosEase = uChaos * uChaos * (3.0 - 2.0 * uChaos);
    vec3 finalPos = mix(formedPos, aChaosPos, chaosEase);

    float wave = 0.5 + 0.5 * sin(uTime * speed + phase * 6.2831);
    float glint = 0.28 + 0.72 * pow(max(0.0001, wave), 2.8);
    vPulse = glint;

    vec4 mvPos = modelViewMatrix * vec4(finalPos, 1.0);
    float dist = max(2.8, -mvPos.z);

    float ptSize = (baseScale * 1020.0 / dist) * (0.68 + 0.48 * glint);
    gl_PointSize = clamp(ptSize, 9.0, 112.0);

    float appear = smoothstep(0.08, 0.38, uDisk) * mix(0.42, 1.0, eGrow);
    vColor = clamp(aColor * (0.78 + 0.46 * glint), 0.0, 2.20);
    vAlpha = clamp(appear * (0.38 + 0.46 * glint), 0.0, 0.80);

    gl_Position = projectionMatrix * mvPos;
  }
`;

const FLARE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vPulse;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float edgeFade = smoothstep(1.0, 0.12, r);
    float core = exp(-r * r * 28.0);
    float halo = exp(-r * r * 7.0) * 0.28;

    float horiz = exp(-abs(p.y) * 24.0) * exp(-abs(p.x) * 2.2);
    float vert = exp(-abs(p.x) * 26.0) * exp(-abs(p.y) * 2.6);
    vec2 d = vec2(p.x + p.y, p.x - p.y) * 0.7071;
    float diag1 = exp(-abs(d.y) * 34.0) * exp(-abs(d.x) * 3.8);
    float diag2 = exp(-abs(d.x) * 34.0) * exp(-abs(d.y) * 3.8);

    float spikes = (horiz * 1.0 + vert * 0.80 + (diag1 + diag2) * 0.48) * (0.65 + 0.35 * vPulse);
    float shape = clamp((core * 1.05 + halo + spikes) * edgeFade, 0.0, 1.15);

    vec3 col = mix(vColor, vec3(2.0, 1.95, 1.9), clamp(core * 0.88 + spikes * 0.18, 0.0, 1.0));
    gl_FragColor = vec4(clamp(col * shape, 0.0, 2.20), clamp(shape * vAlpha, 0.0, 0.82));
  }
`;

interface OpticalFlaresProps {
  mode: TreeMode;
  introTimeRef: MutableRefObject<number>;
}

/**
 * 380 Multi-Scale Photographic Diamond Optical Cross-Flares:
 * ~38 Grand Hero Starbursts, ~130 Medium Jewel Glints, ~212 Micro-Diamond Pinpoints.
 */
export function OpticalFlares({ mode, introTimeRef }: OpticalFlaresProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const chaosRef = useRef(0);
  const count = TREE_CONFIG.counts.flares;
  const baseY = -TREE_CONFIG.tree.height * 0.5;
  const planeY = baseY + 0.25;

  const { galaxyPositions, treePositions, chaosPositions, colors, metas } = useMemo(() => {
    const rand = createSeededRandom(8882026);
    const h = TREE_CONFIG.tree.height;

    const galaxyPositions = new Float32Array(count * 3);
    const treePositions = new Float32Array(count * 3);
    const chaosPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const metas = new Float32Array(count * 4);

    // Warm-winter festive sparkles: champagne gold, diamond white, rose-gold & ruby-amber
    const palette = [
      new THREE.Color('#fffcf5'),
      new THREE.Color('#ffffff'),
      new THREE.Color('#ffe8b0'),
      new THREE.Color('#ffd37a'),
      new THREE.Color('#ffba66'),
      new THREE.Color('#f7b2c4'),
      new THREE.Color('#ff7b89'),
      new THREE.Color('#9cd4ff'),
    ];

    for (let i = 0; i < count; i++) {
      let normY: number;
      let tx: number;
      let ty: number;
      let tz: number;

      if (i < count * 0.12) {
        normY = 0;
        const gR = 3.2 + rand() * 11.8;
        const th = rand() * Math.PI * 2;
        tx = gR * Math.cos(th);
        ty = -h / 2 - 0.2 + (rand() - 0.5) * 0.45;
        tz = gR * Math.sin(th);
      } else if (i < count * 0.52) {
        const gIdx = i % 2;
        normY = 0.04 + 0.87 * rand();
        const turns = gIdx === 0 ? 3.0 : 2.4;
        const baseOffset = gIdx === 0 ? -Math.PI * 0.5 : -Math.PI * 0.5 + 1.1;
        const th = baseOffset + normY * turns * Math.PI * 2 + (rand() - 0.5) * 0.15;
        const drape = 0.18 * Math.sin(normY * 18.0 + gIdx);
        const r = getTreeEnvelopeRadius(normY, th) + 0.24;
        tx = r * Math.cos(th);
        ty = normY * h - h / 2 + drape;
        tz = r * Math.sin(th);
      } else {
        normY = 0.04 + 0.88 * (1 - Math.sqrt(1 - rand() * 0.96));
        const th = i * 2.399963 + (rand() - 0.5) * 0.28;
        const r = getTreeEnvelopeRadius(normY, th) * (0.92 + rand() * 0.12);
        tx = r * Math.cos(th);
        ty = normY * h - h / 2;
        tz = r * Math.sin(th);
      }

      treePositions[i * 3] = tx;
      treePositions[i * 3 + 1] = ty;
      treePositions[i * 3 + 2] = tz;

      const gR = 2.0 + Math.pow(1 - normY * 0.85, 1.0) * 31.0;
      const gTh = rand() * Math.PI * 2;
      galaxyPositions[i * 3] = gR * Math.cos(gTh);
      galaxyPositions[i * 3 + 1] = planeY + (rand() - 0.5) * 2.6;
      galaxyPositions[i * 3 + 2] = gR * Math.sin(gTh);

      chaosPositions[i * 3] = (rand() - 0.5) * 62;
      chaosPositions[i * 3 + 1] = (rand() - 0.5) * 54;
      chaosPositions[i * 3 + 2] = (rand() - 0.5) * 62;

      const rawTier = i % 10 === 0 ? 2 : rand() < 0.38 ? 1 : 0;
      const tierRoll = normY > 0.88 && rawTier === 2 ? 1 : rawTier;
      const hdrGain = tierRoll === 2 ? 2.15 : tierRoll === 1 ? 1.75 : 1.42;
      const scale =
        tierRoll === 2
          ? 2.2 + rand() * 1.4
          : tierRoll === 1
            ? 1.1 + rand() * 0.8
            : 0.55 + rand() * 0.45;

      const c = palette[Math.floor(rand() * palette.length)];
      colors[i * 3] = c.r * hdrGain;
      colors[i * 3 + 1] = c.g * hdrGain;
      colors[i * 3 + 2] = c.b * hdrGain;

      metas[i * 4] = normY;
      metas[i * 4 + 1] = scale;
      metas[i * 4 + 2] = 1.6 + rand() * 3.0;
      metas[i * 4 + 3] = rand();
    }

    return { galaxyPositions, treePositions, chaosPositions, colors, metas };
  }, [count, planeY]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uDisk: { value: 0 },
      uGrow: { value: 0 },
      uChaos: { value: 0 },
      uBaseY: { value: baseY },
    }),
    [baseY]
  );

  useFrame((state, delta) => {
    const mat = matRef.current;
    if (!mat) return;
    const metrics = computeIntroMetrics(introTimeRef.current);
    const targetChaos = mode === 'CHAOS' ? 1 : 0;
    chaosRef.current = MathUtils.damp(chaosRef.current, targetChaos, 2.0, delta);

    mat.uniforms.uTime.value = state.clock.elapsedTime;
    mat.uniforms.uDisk.value = metrics.diskExpand;
    mat.uniforms.uGrow.value = metrics.upwardGrow;
    mat.uniforms.uChaos.value = chaosRef.current;
  });

  return (
    <points frustumCulled={false} renderOrder={4}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[treePositions, 3]} />
        <bufferAttribute attach="attributes-aGalaxyPos" args={[galaxyPositions, 3]} />
        <bufferAttribute attach="attributes-aTreePos" args={[treePositions, 3]} />
        <bufferAttribute attach="attributes-aChaosPos" args={[chaosPositions, 3]} />
        <bufferAttribute attach="attributes-aColor" args={[colors, 3]} />
        <bufferAttribute attach="attributes-aMeta" args={[metas, 4]} />
      </bufferGeometry>
      <shaderMaterial
        ref={matRef}
        vertexShader={FLARE_VERTEX}
        fragmentShader={FLARE_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}
