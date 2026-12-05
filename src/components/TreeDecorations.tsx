import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import {
  TREE_CONFIG,
  computeIntroMetrics,
  createSeededRandom,
  getTreeEnvelopeRadius,
  smoothstep,
  type TreeMode,
} from '../config/treeConfig';

interface DecorationsProps {
  mode: TreeMode;
  introTimeRef: MutableRefObject<number>;
}

// --- Pinpoint Starlight Glints Synced with Helical Foliage Ascension ---
const FAIRY_VERTEX = /* glsl */ `
  attribute vec3 aGalaxyPos;
  attribute vec3 aChaosPos;
  attribute vec3 aColor;
  attribute vec4 aInfo; // x: normY, y: speed, z: phase, w: size

  uniform float uTime;
  uniform float uDisk;
  uniform float uGrow;
  uniform float uChaos;
  uniform float uBaseY;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;

  mat2 rot2(float a) {
    float s = sin(a);
    float c = cos(a);
    return mat2(c, -s, s, c);
  }

  void main() {
    float normY = aInfo.x;
    float speed = aInfo.y;
    float phase = aInfo.z;
    float size = aInfo.w;

    vec3 singPos = vec3(0.0, uBaseY + 0.5, 0.0);
    vec3 galPos = aGalaxyPos;
    float galR = length(galPos.xz);
    galPos.xz = rot2((uDisk * 0.45 + uTime * 0.085) * (1.2 / (0.65 + galR * 0.065))) * galPos.xz;
    vec3 diskPos = mix(singPos, galPos, uDisk);

    float tierStart = normY * 0.50;
    float lGrow = smoothstep(tierStart, tierStart + 0.34, uGrow);
    float eGrow = lGrow * lGrow * lGrow * (lGrow * (lGrow * 6.0 - 15.0) + 10.0);
    float liftArc = sin(eGrow * 3.14159265);

    vec3 formedPos = mix(diskPos, position, eGrow);
    float spiralGlide = liftArc * (1.35 + 0.85 * normY);
    formedPos.xz = rot2(spiralGlide) * formedPos.xz;
    formedPos.xz *= 1.0 - 0.18 * liftArc * smoothstep(0.05, 0.85, normY);

    float chaosEase = uChaos * uChaos * (3.0 - 2.0 * uChaos);
    vec3 pos = mix(formedPos, aChaosPos, chaosEase);

    float twinkle = 0.44 + 0.56 * sin(uTime * speed + phase);
    vTwinkle = twinkle;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(1.8, -mvPos.z);

    float appear = smoothstep(0.04, 0.32, uDisk) * mix(0.35, 1.0, eGrow);
    float ptSize = (size * 145.0 / dist) * (0.76 + 0.38 * twinkle) * appear;
    gl_PointSize = clamp(ptSize, 0.0, 18.0);

    vColor = clamp(aColor * (0.82 + 0.65 * twinkle), 0.0, 1.85);
    vAlpha = clamp(appear * (0.42 + 0.46 * twinkle) * (1.0 - chaosEase * 0.25), 0.0, 0.78);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const FAIRY_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vTwinkle;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p);
    if (r > 0.5) discard;

    float glow = exp(-r * r * 26.0);
    float starX = exp(-abs(p.y) * 38.0) * exp(-abs(p.x) * 6.0);
    float starY = exp(-abs(p.x) * 38.0) * exp(-abs(p.y) * 6.0);
    float shape = clamp(glow + (starX + starY) * 0.44 * vTwinkle, 0.0, 1.0);

    gl_FragColor = vec4(clamp(vColor * shape, 0.0, 1.85), clamp(shape * vAlpha, 0.0, 0.80));
  }
`;

// --- Instanced Peppermint Candy Cane Shader ---
const CANDY_CANE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;

  void main() {
    vUv = uv;
    vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const CANDY_CANE_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;

  void main() {
    float stripe = sin((vUv.x * 16.0 + vUv.y * 2.0) * 3.14159265);
    vec3 whiteSugar = vec3(0.95, 0.94, 0.92);
    vec3 peppermintRed = vec3(0.84, 0.10, 0.20);
    vec3 baseCol = mix(whiteSugar, peppermintRed, smoothstep(-0.15, 0.15, stripe));

    vec3 N = normalize(vNormal);
    vec3 keyDir = normalize(vec3(0.55, 0.72, 0.65));
    float diff = 0.45 + 0.55 * max(0.0, dot(N, keyDir));
    vec3 col = baseCol * diff + vec3(0.14) * pow(max(0.0, dot(N, keyDir)), 14.0);
    gl_FragColor = vec4(clamp(col, 0.0, 0.95), 1.0);
  }
`;

// --- Softly-Lit Frosted Snow Blanket Mound Shader ---
const SNOW_MOUND_VERTEX = /* glsl */ `
  varying vec2 vPosXZ;
  varying vec3 vNormal;

  void main() {
    vPosXZ = position.xz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SNOW_MOUND_FRAGMENT = /* glsl */ `
  varying vec2 vPosXZ;
  varying vec3 vNormal;

  void main() {
    float r = length(vPosXZ);
    float rNorm = clamp(r / 19.0, 0.0, 1.0);
    float edgeFade = smoothstep(1.0, 0.66, rNorm);
    if (edgeFade <= 0.004) discard;

    vec3 N = normalize(vNormal);
    vec3 keyDir = normalize(vec3(0.45, 0.85, 0.55));
    float diff = 0.55 + 0.45 * max(0.0, dot(N, keyDir));

    vec3 snowWhite = vec3(0.86, 0.90, 0.96);
    vec3 twilightShadow = vec3(0.42, 0.50, 0.68);
    vec3 warmTreeBounce = vec3(0.98, 0.84, 0.56);

    vec3 col = mix(twilightShadow, snowWhite, diff);
    float centerWarm = exp(-r * r * 0.016);
    col = mix(col, warmTreeBounce, centerWarm * 0.42);

    gl_FragColor = vec4(clamp(col, 0.0, 0.72), edgeFade * 0.94);
  }
`;

export function FairyLights({ mode, introTimeRef }: DecorationsProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const chaosRef = useRef(0);
  const count = TREE_CONFIG.counts.lights;
  const baseY = -TREE_CONFIG.tree.height * 0.5;

  const { positions, galaxyPositions, chaosPositions, colors, infos } = useMemo(() => {
    const rand = createSeededRandom(90125);
    const h = TREE_CONFIG.tree.height;
    const positions = new Float32Array(count * 3);
    const galaxyPositions = new Float32Array(count * 3);
    const chaosPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const infos = new Float32Array(count * 4);
    const c = new THREE.Color();

    for (let i = 0; i < count; i++) {
      const mixY = rand() < 0.22 ? rand() * 0.90 : (1 - Math.sqrt(1 - (i + rand() * 0.7) / count)) * 0.90;
      const normY = 0.03 + mixY;
      const y = normY * h - h / 2;
      const theta = i * 2.399963 + (rand() - 0.5) * 0.35;
      const r = getTreeEnvelopeRadius(normY, theta) + 0.14 + (rand() - 0.5) * 0.20;

      positions[i * 3] = r * Math.cos(theta);
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = r * Math.sin(theta);

      const armIndex = i % 4;
      const galRadius = 1.2 + Math.pow(rand(), 0.95) * 32.0;
      const spiralAngle =
        (armIndex / 4) * Math.PI * 2 +
        galRadius * 0.19 +
        (rand() - 0.5) * (0.50 + galRadius * 0.02);
      const diskThick = (0.26 + galRadius * 0.03) * (rand() + rand() - 1);
      galaxyPositions[i * 3] = galRadius * Math.cos(spiralAngle);
      galaxyPositions[i * 3 + 1] = baseY + 0.25 + diskThick;
      galaxyPositions[i * 3 + 2] = galRadius * Math.sin(spiralAngle);

      chaosPositions[i * 3] = (rand() - 0.5) * 62;
      chaosPositions[i * 3 + 1] = (rand() - 0.5) * 56;
      chaosPositions[i * 3 + 2] = (rand() - 0.5) * 62;

      c.set(TREE_CONFIG.colors.lights[Math.floor(rand() * TREE_CONFIG.colors.lights.length)]);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;

      infos[i * 4] = normY;
      infos[i * 4 + 1] = 2.0 + rand() * 3.4;
      infos[i * 4 + 2] = rand() * Math.PI * 2;
      infos[i * 4 + 3] = 0.60 + rand() * 0.90;
    }
    return { positions, galaxyPositions, chaosPositions, colors, infos };
  }, [count, baseY]);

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
    <points frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aGalaxyPos" args={[galaxyPositions, 3]} />
        <bufferAttribute attach="attributes-aChaosPos" args={[chaosPositions, 3]} />
        <bufferAttribute attach="attributes-aColor" args={[colors, 3]} />
        <bufferAttribute attach="attributes-aInfo" args={[infos, 4]} />
      </bufferGeometry>
      <shaderMaterial
        ref={matRef}
        vertexShader={FAIRY_VERTEX}
        fragmentShader={FAIRY_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

const dummyObj = new THREE.Object3D();
const bowSubObj = new THREE.Object3D();

/**
 * Abundant Festive Holiday Branch Ornaments:
 * 72 Glossy Baubles + 28 Gilded 3D Stars + 24 Mini Wrapped Gift Boxes
 * + 20 Striped Candy Canes + 16 Golden Christmas Bells + 20 3D Velvet Bows.
 */
export function ChristmasElements({ mode, introTimeRef }: DecorationsProps) {
  const baublesRef = useRef<THREE.InstancedMesh>(null);
  const starsRef = useRef<THREE.InstancedMesh>(null);
  const miniGiftsRef = useRef<THREE.InstancedMesh>(null);
  const miniRibbonsARef = useRef<THREE.InstancedMesh>(null);
  const miniRibbonsBRef = useRef<THREE.InstancedMesh>(null);
  const candyCanesRef = useRef<THREE.InstancedMesh>(null);
  const bellsRef = useRef<THREE.InstancedMesh>(null);
  const bellClappersRef = useRef<THREE.InstancedMesh>(null);
  const bowLeftRef = useRef<THREE.InstancedMesh>(null);
  const bowRightRef = useRef<THREE.InstancedMesh>(null);
  const bowKnotsRef = useRef<THREE.InstancedMesh>(null);

  const baubleCount = 110;
  const starCount = 42;
  const miniGiftCount = 32;
  const candyCaneCount = 28;
  const bellCount = 24;
  const bowCount = 36;

  const { candyCaneGeo, bellGeo } = useMemo(() => {
    const caneCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.55, 0),
      new THREE.Vector3(0, 0.22, 0),
      new THREE.Vector3(0.08, 0.42, 0),
      new THREE.Vector3(0.24, 0.46, 0),
      new THREE.Vector3(0.36, 0.36, 0),
      new THREE.Vector3(0.36, 0.18, 0),
    ]);
    const candyCaneGeo = new THREE.TubeGeometry(caneCurve, 22, 0.068, 10, false);

    const bellPts = [
      new THREE.Vector2(0.02, 0.44),
      new THREE.Vector2(0.11, 0.40),
      new THREE.Vector2(0.16, 0.24),
      new THREE.Vector2(0.21, 0.06),
      new THREE.Vector2(0.32, -0.18),
      new THREE.Vector2(0.37, -0.26),
      new THREE.Vector2(0.31, -0.28),
      new THREE.Vector2(0.24, -0.22),
      new THREE.Vector2(0.02, -0.22),
    ];
    const bellGeo = new THREE.LatheGeometry(bellPts, 18);

    return { candyCaneGeo, bellGeo };
  }, []);

  const { baubles, stars, miniGifts, candyCanes, bells, bows } = useMemo(() => {
    const rand = createSeededRandom(314159);
    const h = TREE_CONFIG.tree.height;

    const baublePalette = ['#e02038', '#f7c954', '#188555', '#ec92ad', '#fff6e6'];
    const starPalette = ['#ffd970', '#ffe8a3', '#fff4e0'];
    const miniBoxPalette = ['#c82338', '#1d5e42', '#e6b85c', '#fff4df'];
    const bowPalette = ['#e6243d', '#ffd666', '#f03048', '#ffe082'];

    const makeItems = (
      n: number,
      offset: number,
      palette: string[],
      minS: number,
      maxS: number,
      minY = 0.06,
      maxY = 0.90,
      rMin = 0.90,
      rSpan = 0.14
    ) =>
      Array.from({ length: n }, (_, i) => {
        const normY = minY + (maxY - minY) * (1 - Math.sqrt(1 - (i + 0.5) / n));
        const y = normY * h - h / 2;
        const theta = (i + offset) * 2.399963 + (rand() - 0.5) * 0.36;
        const r = getTreeEnvelopeRadius(normY, theta) * (rMin + rand() * rSpan);

        const targetPos = new THREE.Vector3(r * Math.cos(theta), y, r * Math.sin(theta));
        const chaosPos = new THREE.Vector3(
          (rand() - 0.5) * 58,
          (rand() - 0.5) * 52,
          (rand() - 0.5) * 58
        );
        const color = new THREE.Color(palette[Math.floor(rand() * palette.length)]);

        return {
          normY,
          theta,
          targetPos,
          chaosPos,
          currentPos: targetPos.clone(),
          color,
          baseScale: minS + rand() * (maxS - minS),
          rot: new THREE.Euler((rand() - 0.5) * 0.25, -theta + Math.PI * 0.5, (rand() - 0.5) * 0.22),
          rotSpeed: new THREE.Vector3((rand() - 0.5) * 0.5, (rand() - 0.5) * 0.75, (rand() - 0.5) * 0.5),
        };
      });

    const bowItems = Array.from({ length: bowCount }, (_, i) => {
      const tIdx = i % 10;
      const normY = (tIdx + 0.16) / 11.15;
      const y = normY * h - h / 2 + 0.04;
      const theta = i * 2.399963 + tIdx * 0.52;
      const r = getTreeEnvelopeRadius(normY, theta) * 1.02 + 0.18;

      const targetPos = new THREE.Vector3(r * Math.cos(theta), y, r * Math.sin(theta));
      const chaosPos = new THREE.Vector3(
        (rand() - 0.5) * 58,
        (rand() - 0.5) * 52,
        (rand() - 0.5) * 58
      );
      const color = new THREE.Color(bowPalette[i % bowPalette.length]);

      return {
        normY,
        theta,
        targetPos,
        chaosPos,
        currentPos: targetPos.clone(),
        color,
        baseScale: 1.35 + rand() * 0.35,
        rot: new THREE.Euler(0, -theta + Math.PI * 0.5, 0),
        rotSpeed: new THREE.Vector3(0, (rand() - 0.5) * 0.6, 0),
      };
    });

    return {
      baubles: makeItems(baubleCount, 17, baublePalette, 0.22, 0.38, 0.05, 0.92, 0.86, 0.18),
      stars: makeItems(starCount, 93, starPalette, 0.22, 0.34, 0.07, 0.92, 0.90, 0.14),
      miniGifts: makeItems(miniGiftCount, 53, miniBoxPalette, 0.34, 0.46, 0.07, 0.84, 0.90, 0.12),
      candyCanes: makeItems(candyCaneCount, 131, ['#ffffff'], 0.85, 1.12, 0.08, 0.85, 0.94, 0.10),
      bells: makeItems(bellCount, 211, ['#f5c95c'], 0.78, 1.05, 0.08, 0.83, 0.93, 0.11),
      bows: bowItems,
    };
  }, [baubleCount, starCount, miniGiftCount, candyCaneCount, bellCount, bowCount]);

  const initializedColorsRef = useRef(false);

  useFrame((_, delta) => {
    const metrics = computeIntroMetrics(introTimeRef.current);
    const isChaos = mode === 'CHAOS';

    const updateBaubles = () => {
      const mesh = baublesRef.current;
      if (!mesh) return;
      for (let i = 0; i < baubles.length; i++) {
        const item = baubles[i];
        const unfurl = smoothstep(item.normY * 0.50, item.normY * 0.50 + 0.34, metrics.upwardGrow);
        item.currentPos.lerp(isChaos ? item.chaosPos : item.targetPos, Math.min(1, delta * (isChaos ? 1.8 : 2.2)));
        item.rot.y += delta * item.rotSpeed.y * (isChaos ? 1.4 : 0.35);
        const s = unfurl < 0.04 ? 0 : item.baseScale * unfurl;
        dummyObj.position.copy(item.currentPos);
        dummyObj.rotation.copy(item.rot);
        dummyObj.scale.setScalar(s);
        dummyObj.updateMatrix();
        mesh.setMatrixAt(i, dummyObj.matrix);
        if (!initializedColorsRef.current) mesh.setColorAt(i, item.color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (!initializedColorsRef.current && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    const updateStars = () => {
      const mesh = starsRef.current;
      if (!mesh) return;
      for (let i = 0; i < stars.length; i++) {
        const item = stars[i];
        const unfurl = smoothstep(item.normY * 0.50, item.normY * 0.50 + 0.34, metrics.upwardGrow);
        item.currentPos.lerp(isChaos ? item.chaosPos : item.targetPos, Math.min(1, delta * (isChaos ? 1.8 : 2.2)));
        item.rot.y += delta * (isChaos ? 1.2 : 0.48);
        const s = unfurl < 0.04 ? 0 : item.baseScale * unfurl;
        dummyObj.position.copy(item.currentPos);
        dummyObj.rotation.copy(item.rot);
        dummyObj.scale.set(s * 1.15, s * 1.35, s * 0.65);
        dummyObj.updateMatrix();
        mesh.setMatrixAt(i, dummyObj.matrix);
        if (!initializedColorsRef.current) mesh.setColorAt(i, item.color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (!initializedColorsRef.current && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    const updateMiniGifts = () => {
      const mesh = miniGiftsRef.current;
      const ribA = miniRibbonsARef.current;
      const ribB = miniRibbonsBRef.current;
      if (!mesh) return;
      for (let i = 0; i < miniGifts.length; i++) {
        const item = miniGifts[i];
        const unfurl = smoothstep(item.normY * 0.50, item.normY * 0.50 + 0.34, metrics.upwardGrow);
        item.currentPos.lerp(isChaos ? item.chaosPos : item.targetPos, Math.min(1, delta * (isChaos ? 1.8 : 2.2)));
        item.rot.y += delta * item.rotSpeed.y * (isChaos ? 1.1 : 0.25);
        const s = unfurl < 0.04 ? 0 : item.baseScale * unfurl;
        dummyObj.position.copy(item.currentPos);
        dummyObj.rotation.copy(item.rot);
        dummyObj.scale.setScalar(s);
        dummyObj.updateMatrix();
        mesh.setMatrixAt(i, dummyObj.matrix);
        if (ribA) {
          dummyObj.scale.set(s * 1.06, s * 0.95, s * 0.22);
          dummyObj.updateMatrix();
          ribA.setMatrixAt(i, dummyObj.matrix);
        }
        if (ribB) {
          dummyObj.scale.set(s * 0.22, s * 0.95, s * 1.06);
          dummyObj.updateMatrix();
          ribB.setMatrixAt(i, dummyObj.matrix);
        }
        if (!initializedColorsRef.current) mesh.setColorAt(i, item.color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (ribA) ribA.instanceMatrix.needsUpdate = true;
      if (ribB) ribB.instanceMatrix.needsUpdate = true;
      if (!initializedColorsRef.current && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    const updateCandyCanes = () => {
      const mesh = candyCanesRef.current;
      if (!mesh) return;
      for (let i = 0; i < candyCanes.length; i++) {
        const item = candyCanes[i];
        const unfurl = smoothstep(item.normY * 0.50, item.normY * 0.50 + 0.34, metrics.upwardGrow);
        item.currentPos.lerp(isChaos ? item.chaosPos : item.targetPos, Math.min(1, delta * (isChaos ? 1.8 : 2.2)));
        if (isChaos) item.rot.y += delta * 0.8;
        const s = unfurl < 0.04 ? 0 : item.baseScale * unfurl;
        dummyObj.position.copy(item.currentPos);
        dummyObj.rotation.copy(item.rot);
        dummyObj.scale.setScalar(s);
        dummyObj.updateMatrix();
        mesh.setMatrixAt(i, dummyObj.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    const updateBells = () => {
      const mesh = bellsRef.current;
      const clappers = bellClappersRef.current;
      if (!mesh) return;
      for (let i = 0; i < bells.length; i++) {
        const item = bells[i];
        const unfurl = smoothstep(item.normY * 0.50, item.normY * 0.50 + 0.34, metrics.upwardGrow);
        item.currentPos.lerp(isChaos ? item.chaosPos : item.targetPos, Math.min(1, delta * (isChaos ? 1.8 : 2.2)));
        const s = unfurl < 0.04 ? 0 : item.baseScale * unfurl;
        dummyObj.position.copy(item.currentPos);
        dummyObj.rotation.copy(item.rot);
        dummyObj.scale.setScalar(s);
        dummyObj.updateMatrix();
        mesh.setMatrixAt(i, dummyObj.matrix);

        if (clappers) {
          bowSubObj.position.set(0, -0.26 * s, 0).applyEuler(item.rot).add(item.currentPos);
          bowSubObj.rotation.set(0, 0, 0);
          bowSubObj.scale.setScalar(s * 0.08);
          bowSubObj.updateMatrix();
          clappers.setMatrixAt(i, bowSubObj.matrix);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (clappers) clappers.instanceMatrix.needsUpdate = true;
    };

    const updateBows = () => {
      const leftM = bowLeftRef.current;
      const rightM = bowRightRef.current;
      const knotM = bowKnotsRef.current;
      if (!leftM || !rightM || !knotM) return;
      for (let i = 0; i < bows.length; i++) {
        const item = bows[i];
        const unfurl = smoothstep(item.normY * 0.50, item.normY * 0.50 + 0.34, metrics.upwardGrow);
        item.currentPos.lerp(isChaos ? item.chaosPos : item.targetPos, Math.min(1, delta * (isChaos ? 1.8 : 2.2)));
        const s = unfurl < 0.04 ? 0 : item.baseScale * unfurl;

        dummyObj.position.copy(item.currentPos);
        dummyObj.rotation.copy(item.rot);
        dummyObj.scale.setScalar(s);
        dummyObj.updateMatrix();

        bowSubObj.position.set(0, 0, 0);
        bowSubObj.rotation.set(0.35, 0.55, 0.45);
        bowSubObj.scale.set(1.28, 0.72, 0.50);
        bowSubObj.updateMatrix();
        bowSubObj.matrix.premultiply(dummyObj.matrix);
        leftM.setMatrixAt(i, bowSubObj.matrix);

        bowSubObj.position.set(0, 0, 0);
        bowSubObj.rotation.set(0.35, -0.55, -0.45);
        bowSubObj.scale.set(1.28, 0.72, 0.50);
        bowSubObj.updateMatrix();
        bowSubObj.matrix.premultiply(dummyObj.matrix);
        rightM.setMatrixAt(i, bowSubObj.matrix);

        knotM.setMatrixAt(i, dummyObj.matrix);

        if (!initializedColorsRef.current) {
          leftM.setColorAt(i, item.color);
          rightM.setColorAt(i, item.color);
          knotM.setColorAt(i, item.color);
        }
      }
      leftM.instanceMatrix.needsUpdate = true;
      rightM.instanceMatrix.needsUpdate = true;
      knotM.instanceMatrix.needsUpdate = true;
      if (!initializedColorsRef.current) {
        if (leftM.instanceColor) leftM.instanceColor.needsUpdate = true;
        if (rightM.instanceColor) rightM.instanceColor.needsUpdate = true;
        if (knotM.instanceColor) knotM.instanceColor.needsUpdate = true;
      }
    };

    updateBaubles();
    updateStars();
    updateMiniGifts();
    updateCandyCanes();
    updateBells();
    updateBows();
    initializedColorsRef.current = true;
  });

  useMemo(() => {
    initializedColorsRef.current = false;
  }, [baubles, stars, miniGifts, bows]);

  return (
    <group>
      <instancedMesh ref={baublesRef} args={[undefined, undefined, baubleCount]} frustumCulled={false}>
        <sphereGeometry args={[1, 16, 16]} />
        <meshPhysicalMaterial
          emissive="#16100a"
          emissiveIntensity={0.14}
          roughness={0.14}
          metalness={0.62}
          clearcoat={1.0}
          clearcoatRoughness={0.05}
        />
      </instancedMesh>
      <instancedMesh ref={starsRef} args={[undefined, undefined, starCount]} frustumCulled={false}>
        <octahedronGeometry args={[1.05, 0]} />
        <meshPhysicalMaterial
          emissive="#ffd980"
          emissiveIntensity={0.58}
          roughness={0.08}
          metalness={0.86}
          clearcoat={1.0}
          clearcoatRoughness={0.04}
        />
      </instancedMesh>
      <instancedMesh ref={miniGiftsRef} args={[undefined, undefined, miniGiftCount]} frustumCulled={false}>
        <boxGeometry args={[1, 0.88, 1]} />
        <meshStandardMaterial
          emissive="#3b1f1a"
          emissiveIntensity={0.26}
          roughness={0.35}
          metalness={0.18}
        />
      </instancedMesh>
      <instancedMesh ref={miniRibbonsARef} args={[undefined, undefined, miniGiftCount]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#ffe08a"
          emissive="#ffd479"
          emissiveIntensity={0.42}
          roughness={0.22}
          metalness={0.68}
        />
      </instancedMesh>
      <instancedMesh ref={miniRibbonsBRef} args={[undefined, undefined, miniGiftCount]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#ffe08a"
          emissive="#ffd479"
          emissiveIntensity={0.42}
          roughness={0.22}
          metalness={0.68}
        />
      </instancedMesh>
      <instancedMesh ref={candyCanesRef} args={[candyCaneGeo, undefined, candyCaneCount]} frustumCulled={false}>
        <shaderMaterial vertexShader={CANDY_CANE_VERTEX} fragmentShader={CANDY_CANE_FRAGMENT} />
      </instancedMesh>
      <instancedMesh ref={bellsRef} args={[bellGeo, undefined, bellCount]} frustumCulled={false}>
        <meshStandardMaterial
          color="#f5c95c"
          emissive="#cfa038"
          emissiveIntensity={0.34}
          roughness={0.14}
          metalness={0.88}
        />
      </instancedMesh>
      <instancedMesh ref={bellClappersRef} args={[undefined, undefined, bellCount]} frustumCulled={false}>
        <sphereGeometry args={[1, 10, 10]} />
        <meshStandardMaterial
          color="#ffd479"
          emissive="#cfa038"
          emissiveIntensity={0.40}
          roughness={0.16}
          metalness={0.86}
        />
      </instancedMesh>
      <instancedMesh ref={bowLeftRef} args={[undefined, undefined, bowCount]} frustumCulled={false}>
        <torusGeometry args={[0.18, 0.055, 10, 18]} />
        <meshStandardMaterial
          emissive="#1e080c"
          emissiveIntensity={0.14}
          roughness={0.22}
          metalness={0.28}
        />
      </instancedMesh>
      <instancedMesh ref={bowRightRef} args={[undefined, undefined, bowCount]} frustumCulled={false}>
        <torusGeometry args={[0.18, 0.055, 10, 18]} />
        <meshStandardMaterial
          emissive="#1e080c"
          emissiveIntensity={0.14}
          roughness={0.22}
          metalness={0.28}
        />
      </instancedMesh>
      <instancedMesh ref={bowKnotsRef} args={[undefined, undefined, bowCount]} frustumCulled={false}>
        <sphereGeometry args={[0.075, 10, 10]} />
        <meshStandardMaterial
          emissive="#1e080c"
          emissiveIntensity={0.14}
          roughness={0.22}
          metalness={0.28}
        />
      </instancedMesh>
    </group>
  );
}

interface GiftBoxSpec {
  pos: [number, number, number];
  rotY: number;
  size: [number, number, number];
  boxColor: string;
  ribbonColor: string;
  stagger: number;
}

/**
 * 20 Sculpted 3D Wrapped Christmas Gift Boxes with Lids, Crossed Ribbons & Double-Loop Bows
 * resting solidly on a Softly-Lit Frosted Snow Blanket Mound around the tree base.
 */
export function TreeBaseGifts({ mode, introTimeRef }: DecorationsProps) {
  const groupRef = useRef<THREE.Group>(null);
  const snowRef = useRef<THREE.Mesh>(null);
  const chaosHideRef = useRef(1);
  const floorY = -TREE_CONFIG.tree.height * 0.5 - 0.15;

  const unitBox = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const bowLoop = useMemo(() => new THREE.TorusGeometry(0.16, 0.048, 10, 20), []);
  const bowKnot = useMemo(() => new THREE.SphereGeometry(0.068, 12, 12), []);

  const snowMoundGeo = useMemo(() => {
    const radialSegs = 64;
    const ringSegs = 24;
    const maxR = 19.0;
    const vertsPerRing = radialSegs + 1;
    const positions = new Float32Array((ringSegs + 1) * vertsPerRing * 3);
    const indices: number[] = [];

    for (let ir = 0; ir <= ringSegs; ir++) {
      const rn = ir / ringSegs;
      const r = rn * maxR;
      const moundH = 0.55 * Math.pow(1 - rn, 1.45);
      for (let ia = 0; ia <= radialSegs; ia++) {
        const theta = ia === radialSegs ? 0 : (ia / radialSegs) * Math.PI * 2;
        const ripple = 0.08 * Math.sin(theta * 5.0 + rn * 4.0) * rn * (1 - rn);
        const idx = ir * vertsPerRing + ia;
        positions[idx * 3] = r * Math.cos(theta);
        positions[idx * 3 + 1] = moundH + ripple;
        positions[idx * 3 + 2] = r * Math.sin(theta);
      }
    }

    for (let ir = 0; ir < ringSegs; ir++) {
      for (let ia = 0; ia < radialSegs; ia++) {
        const a = ir * vertsPerRing + ia;
        const b = a + 1;
        const c = (ir + 1) * vertsPerRing + ia;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }, []);

  const gifts = useMemo<GiftBoxSpec[]>(() => {
    const rand = createSeededRandom(122599);

    const boxPalette = [
      { box: '#c82338', ribbon: '#ffd479' },
      { box: '#991b2e', ribbon: '#ffe3a1' },
      { box: '#1d5e42', ribbon: '#ffd479' },
      { box: '#e6b85c', ribbon: '#c82338' },
      { box: '#f6ead6', ribbon: '#d62839' },
      { box: '#5687c2', ribbon: '#ffe3a1' },
    ];

    const sizePresets: [number, number, number][] = [
      [1.25, 1.25, 1.25],
      [1.75, 0.92, 1.38],
      [0.98, 1.52, 0.98],
      [1.48, 1.05, 1.18],
      [2.02, 0.88, 1.52],
      [0.92, 0.92, 0.92],
    ];

    const items: GiftBoxSpec[] = [];
    const total = 20;

    for (let i = 0; i < total; i++) {
      const isFront = i < 14;
      let chosenX = 0;
      let chosenZ = 0;

      for (let attempt = 0; attempt < 24; attempt++) {
        const baseTh = isFront
          ? -0.15 * Math.PI + (i / 13) * 1.30 * Math.PI + (rand() - 0.5) * 0.16
          : 1.22 * Math.PI + ((i - 14) / 5) * 0.56 * Math.PI + (rand() - 0.5) * 0.16;
        const r = 10.6 + rand() * 4.6;
        const cx = r * Math.cos(baseTh);
        const cz = r * Math.sin(baseTh);
        const tooClose = items.some((g) => Math.hypot(g.pos[0] - cx, g.pos[2] - cz) < 2.05);
        chosenX = cx;
        chosenZ = cz;
        if (!tooClose) break;
      }

      const preset = sizePresets[i % sizePresets.length];
      const jitter = 0.95 + rand() * 0.28;
      const w = preset[0] * jitter;
      const h = preset[1] * jitter;
      const d = preset[2] * jitter;
      const scheme = boxPalette[Math.floor(rand() * boxPalette.length)];

      items.push({
        pos: [chosenX, floorY + h * 0.5, chosenZ],
        rotY: rand() * Math.PI * 2,
        size: [w, h, d],
        boxColor: scheme.box,
        ribbonColor: scheme.ribbon,
        stagger: (i / total) * 0.14,
      });
    }

    return items;
  }, [floorY]);

  useFrame((_, delta) => {
    const root = groupRef.current;
    if (!root) return;

    const metrics = computeIntroMetrics(introTimeRef.current);
    const targetHide = mode === 'CHAOS' ? 0 : 1;
    chaosHideRef.current = MathUtils.damp(chaosHideRef.current, targetHide, 3.2, delta);

    if (snowRef.current) {
      const snowScale = smoothstep(0.06, 0.36, metrics.upwardGrow) * chaosHideRef.current;
      snowRef.current.visible = snowScale > 0.005;
      snowRef.current.scale.setScalar(Math.max(0.001, snowScale));
    }

    let anyVisible = false;
    for (let i = 0; i < root.children.length; i++) {
      const child = root.children[i];
      const spec = gifts[i];
      const reveal = smoothstep(0.10 + spec.stagger, 0.46 + spec.stagger, metrics.upwardGrow);
      const s = reveal * chaosHideRef.current;
      child.visible = s > 0.005;
      if (child.visible) {
        anyVisible = true;
        child.scale.setScalar(s);
      }
    }
    root.visible = anyVisible;
  });

  return (
    <group>
      {/* Softly-Lit Frosted Snow Blanket Mound */}
      <mesh ref={snowRef} geometry={snowMoundGeo} position={[0, floorY - 0.02, 0]} renderOrder={-1} visible={false}>
        <shaderMaterial
          vertexShader={SNOW_MOUND_VERTEX}
          fragmentShader={SNOW_MOUND_FRAGMENT}
          transparent
          depthWrite={false}
          blending={THREE.NormalBlending}
        />
      </mesh>
      <group ref={groupRef}>
        {gifts.map((g, idx) => {
          const [w, h, d] = g.size;
          const ribThick = Math.min(w, d) * 0.16;
          const bowScale = Math.min(w, d) * 0.95;

          return (
            <group key={idx} position={g.pos} rotation={[0, g.rotY, 0]} visible={false}>
              <mesh geometry={unitBox} scale={[w, h, d]}>
                <meshStandardMaterial
                  color={g.boxColor}
                  emissive={g.boxColor}
                  emissiveIntensity={0.20}
                  roughness={0.38}
                  metalness={0.14}
                />
              </mesh>
              <mesh geometry={unitBox} position={[0, h * 0.42, 0]} scale={[w * 1.07, h * 0.22, d * 1.07]}>
                <meshStandardMaterial
                  color={g.boxColor}
                  emissive={g.boxColor}
                  emissiveIntensity={0.24}
                  roughness={0.34}
                  metalness={0.16}
                />
              </mesh>
              <mesh geometry={unitBox} position={[0, h * 0.02, 0]} scale={[w * 1.09, h * 1.04, ribThick]}>
                <meshStandardMaterial
                  color={g.ribbonColor}
                  emissive={g.ribbonColor}
                  emissiveIntensity={0.38}
                  roughness={0.20}
                  metalness={0.72}
                />
              </mesh>
              <mesh geometry={unitBox} position={[0, h * 0.02, 0]} scale={[ribThick, h * 1.04, d * 1.09]}>
                <meshStandardMaterial
                  color={g.ribbonColor}
                  emissive={g.ribbonColor}
                  emissiveIntensity={0.38}
                  roughness={0.20}
                  metalness={0.72}
                />
              </mesh>
              <group position={[0, h * 0.54, 0]} scale={bowScale}>
                <mesh geometry={bowLoop} rotation={[0.35, 0.65, 0.55]}>
                  <meshStandardMaterial
                    color={g.ribbonColor}
                    emissive={g.ribbonColor}
                    emissiveIntensity={0.40}
                    roughness={0.18}
                    metalness={0.74}
                  />
                </mesh>
                <mesh geometry={bowLoop} rotation={[0.35, -0.65, -0.55]}>
                  <meshStandardMaterial
                    color={g.ribbonColor}
                    emissive={g.ribbonColor}
                    emissiveIntensity={0.40}
                    roughness={0.18}
                    metalness={0.74}
                  />
                </mesh>
                <mesh geometry={bowKnot}>
                  <meshStandardMaterial
                    color={g.ribbonColor}
                    emissive={g.ribbonColor}
                    emissiveIntensity={0.42}
                    roughness={0.18}
                    metalness={0.76}
                  />
                </mesh>
              </group>
            </group>
          );
        })}
      </group>
    </group>
  );
}
