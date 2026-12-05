import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import {
  QUALITY_PROFILES,
  TREE_CONFIG,
  clamp01,
  computeIntroMetrics,
  createSeededRandom,
  getTreeEnvelopeRadius,
  type ResolvedQuality,
  type TreeMode,
} from '../config/treeConfig';

// --- 64,000 Sparkling Champagne-Gold & Frosted-Silver Needles ---
const FOLIAGE_VERTEX = /* glsl */ `
  attribute vec3 aGalaxyPos;
  attribute vec3 aTreePos;
  attribute vec3 aChaosPos;
  attribute vec3 aTreeColor;
  attribute vec3 aCosmicColor;
  attribute vec4 aMeta; // x: normY (0=base -> 1=apex), y: tipFactor, z: sizeRand, w: phase
  attribute float aSoftness;

  uniform float uTime;
  uniform float uOrigin;
  uniform float uDisk;
  uniform float uGrow;
  uniform float uChaos;
  uniform float uBaseY;
  uniform float uSizeBoost;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;
  varying float vSoftness;

  mat2 rot2(float a) {
    float s = sin(a);
    float c = cos(a);
    return mat2(c, -s, s, c);
  }

  void main() {
    float normY = aMeta.x;
    float tipFactor = aMeta.y;
    float sizeRand = aMeta.z;
    float phase = aMeta.w;
    vSoftness = aSoftness;

    vec3 singPos = position * (0.04 + 0.08 * uOrigin);
    singPos.y += uBaseY + 0.5;

    vec3 galPos = aGalaxyPos;
    float galR = length(galPos.xz);
    float gentleSpin = (uDisk * 0.45 + uTime * 0.085) * (1.2 / (0.65 + galR * 0.065));
    galPos.xz = rot2(gentleSpin) * galPos.xz;

    vec3 diskPos = mix(singPos, galPos, uDisk);

    float tierStart = normY * 0.50;
    float localGrow = smoothstep(tierStart, tierStart + 0.34, uGrow);
    float easedGrow = localGrow * localGrow * localGrow * (localGrow * (localGrow * 6.0 - 15.0) + 10.0);
    float liftArc = sin(easedGrow * 3.14159265);

    vec3 formedPos = mix(diskPos, aTreePos, easedGrow);
    float spiralGlide = liftArc * (1.35 + 0.85 * normY);
    formedPos.xz = rot2(spiralGlide) * formedPos.xz;
    formedPos.xz *= 1.0 - 0.18 * liftArc * smoothstep(0.05, 0.85, normY);

    float breezeAmp = 0.045 * tipFactor * easedGrow * (1.0 - uChaos);
    formedPos += vec3(
      sin(uTime * 1.15 + aTreePos.y * 0.45 + phase),
      cos(uTime * 0.90 + aTreePos.x * 0.38 + phase),
      sin(uTime * 1.05 + aTreePos.z * 0.45 + phase)
    ) * breezeAmp;

    float chaosEase = uChaos * uChaos * (3.0 - 2.0 * uChaos);
    vec3 chaosPos = aChaosPos;
    chaosPos.xz = rot2(uTime * 0.045 * chaosEase) * chaosPos.xz;
    vec3 finalPos = mix(formedPos, chaosPos, chaosEase);

    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    float dist = max(1.6, -mvPosition.z);

    float twinkle = 0.46 + 0.54 * sin(uTime * (1.8 + sizeRand * 3.2) + phase * 6.2831);
    vSparkle = twinkle;

    float needleBoost = mix(0.68, 1.52, pow(max(0.0001, tipFactor), 1.15));
    float softBoost = mix(0.62, 0.96, tipFactor);
    float tipBoost = mix(needleBoost, softBoost, aSoftness);
    float freshBloom = sin(easedGrow * 3.14159265) * mix(0.45, 0.18, aSoftness);
    vec3 baseCol = mix(aCosmicColor * 0.92, aTreeColor * (tipBoost + freshBloom), easedGrow);
    vColor = clamp(baseCol * (0.76 + 0.42 * twinkle), 0.0, 2.05);

    float apexDamp = mix(1.0, 0.84, normY * normY * easedGrow);
    float closeDamp = 0.50 + 0.50 * smoothstep(7.0, 28.0, dist);
    float baseSize = mix(135.0, 195.0, easedGrow) * (0.48 + 0.85 * sizeRand);
    baseSize *= (0.76 + 0.42 * tipFactor) * (0.80 + 0.20 * apexDamp);
    baseSize *= mix(1.0, 2.7, aSoftness) * uSizeBoost;

    float minPx = mix(2.0, 6.0, aSoftness);
    float maxPx = mix(18.0, 30.0, aSoftness) * mix(1.0, uSizeBoost, 0.65);
    gl_PointSize = clamp((baseSize / dist) * (0.86 + 0.24 * twinkle), minPx, maxPx);

    float appear = smoothstep(0.03, 0.28, uDisk);
    float needleAlpha = mix(0.24, 0.46, tipFactor);
    float softAlpha = mix(0.072, 0.145, tipFactor);
    float targetAlpha = mix(needleAlpha, softAlpha, aSoftness);
    float baseAlpha = mix(0.20, targetAlpha, easedGrow) * apexDamp * closeDamp;
    vAlpha = clamp(baseAlpha * appear, 0.0, 0.56);

    gl_Position = projectionMatrix * mvPosition;
  }
`;

const FOLIAGE_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSparkle;
  varying float vSoftness;

  void main() {
    if (vAlpha <= 0.004) discard;
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p);
    if (r > 0.5) discard;

    float softCore = exp(-r * r * 4.6) * smoothstep(0.5, 0.14, r);
    float crispCore = exp(-r * r * 12.0);
    float core = mix(crispCore, softCore, vSoftness);

    float spikeX = exp(-abs(p.y) * 24.0) * exp(-abs(p.x) * 5.0);
    float spikeY = exp(-abs(p.x) * 24.0) * exp(-abs(p.y) * 5.0);
    float crossAmp = 0.28 * vSparkle * (1.0 - vSoftness);
    float shape = clamp(core + (spikeX + spikeY) * crossAmp, 0.0, 1.0);

    gl_FragColor = vec4(clamp(vColor * shape, 0.0, 2.08), clamp(shape * vAlpha, 0.0, 0.58));
  }
`;

interface TreeFoliageProps {
  mode: TreeMode;
  introTimeRef: MutableRefObject<number>;
  quality?: ResolvedQuality;
}

export function TreeFoliage({ mode, introTimeRef, quality = 'high' }: TreeFoliageProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const chaosRef = useRef(0);
  const baseY = -TREE_CONFIG.tree.height * 0.5;
  const count = QUALITY_PROFILES[quality].foliage;

  const {
    singularityPositions,
    galaxyPositions,
    treePositions,
    chaosPositions,
    treeColors,
    cosmicColors,
    metas,
    softnesses,
  } = useMemo(() => {
    const h = TREE_CONFIG.tree.height;
    const rand = createSeededRandom(42026);

    const singularityPositions = new Float32Array(count * 3);
    const galaxyPositions = new Float32Array(count * 3);
    const treePositions = new Float32Array(count * 3);
    const chaosPositions = new Float32Array(count * 3);
    const treeColors = new Float32Array(count * 3);
    const cosmicColors = new Float32Array(count * 3);
    const metas = new Float32Array(count * 4);
    const softnesses = new Float32Array(count);

    interface BranchArm {
      tierNormY: number;
      baseY: number;
      angle: number;
      length: number;
      droop: number;
    }
    const branches: BranchArm[] = [];
    const tierCount = 11;
    for (let tIdx = 0; tIdx < tierCount; tIdx++) {
      const tierNormY = (tIdx + 0.18) / (tierCount + 0.15);
      const bY = tierNormY * h - h / 2 + 0.35;
      const tierRadius = getTreeEnvelopeRadius(tierNormY);
      const armsInTier = Math.max(5, Math.round(15 - tierNormY * 9));
      const tierAngleOffset = tIdx * 0.64;

      for (let a = 0; a < armsInTier; a++) {
        const angle = tierAngleOffset + (a / armsInTier) * Math.PI * 2 + (rand() - 0.5) * 0.22;
        branches.push({
          tierNormY,
          baseY: bY + (rand() - 0.5) * 0.34,
          angle,
          length: Math.max(0.55, tierRadius * (0.88 + rand() * 0.22)),
          droop: (1.55 - tierNormY * 1.1) * (0.82 + rand() * 0.36),
        });
      }
    }

    const cumWeights = new Float64Array(branches.length);
    let totalWeight = 0;
    for (let k = 0; k < branches.length; k++) {
      totalWeight += Math.pow(branches[k].length, 0.85) + 0.35;
      cumWeights[k] = totalWeight;
    }

    const pickBranch = (): BranchArm => {
      const target = rand() * totalWeight;
      let lo = 0;
      let hi = branches.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cumWeights[mid] < target) lo = mid + 1;
        else hi = mid;
      }
      return branches[lo];
    };

    const cWinterSapphire = new THREE.Color('#2b58b6');
    const cWarmRoseAmber = new THREE.Color('#f29a8a');
    const cFrostPearl = new THREE.Color('#dceaff');
    const cChampagneCore = new THREE.Color('#f2c672');
    const cSilver = new THREE.Color('#e8f1ff');
    const cWhite = new THREE.Color('#fffcf5');
    const cGold = new THREE.Color('#ffe3a1');
    const cAmber = new THREE.Color('#ffba5c');
    const cRuby = new THREE.Color('#e84a5f');
    const cSapphire = new THREE.Color('#70b4ff');
    const cViolet = new THREE.Color('#c8a8ff');
    const tmp = new THREE.Color();

    const volumetricCount = Math.floor(count * 0.26);
    const groundCount = Math.floor(count * 0.13);
    const garlandDustCount = Math.floor(count * 0.13);

    for (let i = 0; i < count; i++) {
      let normY = 0;
      let tipFactor = 0.5;
      let softness = 0.0;
      let tx = 0;
      let ty = 0;
      let tz = 0;

      if (i < volumetricCount) {
        softness = 1.0;
        if (rand() < 0.72) {
          const arm = pickBranch();
          const along = 0.15 + rand() * 0.77;
          const sideSign = rand() > 0.5 ? 1 : -1;
          const twigSpread =
            (0.18 + 0.92 * (1 - Math.abs(along - 0.55))) *
            Math.pow(rand(), 0.78) *
            1.35 *
            (1 - arm.tierNormY * 0.40);
          const perpAngle = arm.angle + sideSign * 1.15;
          const distAlong = along * arm.length;
          const droopY = -Math.pow(along, 1.5) * arm.droop + (rand() - 0.5) * 0.42;

          tx = Math.cos(arm.angle) * distAlong + Math.cos(perpAngle) * twigSpread;
          ty = arm.baseY + droopY;
          tz = Math.sin(arm.angle) * distAlong + Math.sin(perpAngle) * twigSpread;
          normY = Math.max(0.01, Math.min(0.985, clamp01((ty + h / 2) / h)));
          tipFactor = 0.25 + along * 0.48;
        } else {
          const mixY = rand() < 0.30 ? rand() * 0.95 : (1 - Math.sqrt(1 - rand() * 0.95)) * 0.95;
          normY = Math.min(0.985, 0.02 + mixY);
          const th = rand() * Math.PI * 2;
          const envR = getTreeEnvelopeRadius(normY, th);
          const r = envR * (0.12 + 0.56 * Math.sqrt(rand()));
          tx = r * Math.cos(th);
          ty = normY * h - h / 2;
          tz = r * Math.sin(th);
          tipFactor = 0.25 + rand() * 0.32;
        }

        const cRoll = rand();
        if (cRoll < 0.32) tmp.copy(cChampagneCore).lerp(cAmber, rand() * 0.32);
        else if (cRoll < 0.66) tmp.copy(cFrostPearl).lerp(cWhite, rand() * 0.35);
        else if (cRoll < 0.90) tmp.copy(cWinterSapphire).lerp(cFrostPearl, rand() * 0.35);
        else tmp.copy(cWarmRoseAmber).lerp(cGold, rand() * 0.40);
      } else if (i < volumetricCount + groundCount) {
        softness = i % 10 < 3 ? 0.3 : 0.0;
        normY = 0.0;
        const baseR = 0.8 + Math.pow(rand(), 1.35) * 21.2;
        const rippleShift = Math.sin(baseR * 1.4) * 0.35;
        const gR = Math.max(0.6, baseR + rippleShift);
        const th = rand() * Math.PI * 2;
        tipFactor = Math.max(0.2, 1.0 - gR / 22.0);
        tx = gR * Math.cos(th);
        ty = -h / 2 - 0.3 + (rand() - 0.5) * 0.65;
        tz = gR * Math.sin(th);

        const gColorRoll = rand();
        if (gR < 11.0 && gColorRoll < 0.62) {
          tmp.copy(cGold).lerp(cWhite, rand() * 0.42);
        } else {
          tmp.copy(gColorRoll < 0.5 ? cSilver : cGold).lerp(cWhite, rand() * 0.32);
        }
      } else if (i < volumetricCount + groundCount + garlandDustCount) {
        softness = 0.25;
        const gIdx = i % 2;
        normY = 0.02 + rand() * 0.95;
        const u = normY;
        const turns = gIdx === 0 ? 3.0 : 2.4;
        const baseOffset = gIdx === 0 ? -Math.PI * 0.5 : -Math.PI * 0.5 + 1.1;
        const baseTh = baseOffset + u * turns * Math.PI * 2;
        const drape = 0.18 * Math.sin(u * 18.0 + gIdx);
        const envR = getTreeEnvelopeRadius(u, baseTh) + 0.15;
        const spread = (rand() + rand() - 1) * 0.42;
        const ySpread = (rand() + rand() - 1) * 0.34 + drape;
        const r = envR + spread * 0.32;
        const th = baseTh + spread * 0.05;

        tipFactor = 0.86 + rand() * 0.14;
        tx = r * Math.cos(th);
        ty = u * h - h / 2 + ySpread;
        tz = r * Math.sin(th);

        const roll = rand();
        if (roll < 0.52) tmp.copy(cWhite);
        else if (roll < 0.84) tmp.copy(cGold).lerp(cWhite, 0.28);
        else tmp.copy(cViolet).lerp(cSilver, 0.55);
      } else {
        softness = 0.0;
        const arm = pickBranch();
        const along = Math.pow(rand(), 0.65);
        const sideSign = rand() > 0.5 ? 1 : -1;
        const twigSpread =
          (0.14 + 0.88 * (1 - Math.abs(along - 0.58))) *
          Math.pow(rand(), 0.82) *
          (1 - arm.tierNormY * 0.42);
        const perpAngle = arm.angle + sideSign * 1.15;

        const distAlong = along * arm.length;
        const tipCurl = Math.max(0, along - 0.78) * 1.45;
        const droopY = -Math.pow(along, 1.5) * arm.droop + tipCurl + (rand() - 0.5) * 0.32;

        tx = Math.cos(arm.angle) * distAlong + Math.cos(perpAngle) * twigSpread;
        ty = arm.baseY + droopY;
        tz = Math.sin(arm.angle) * distAlong + Math.sin(perpAngle) * twigSpread;

        normY = Math.max(0.01, Math.min(0.99, clamp01((ty + h / 2) / h)));
        tipFactor = Math.min(1.0, along * 0.86 + 0.18);

        if (along < 0.44) {
          tmp.copy(cWinterSapphire).lerp(cChampagneCore, rand() * 0.38);
        } else if (along <= 0.68) {
          tmp.copy(cFrostPearl).lerp(cGold, rand() * 0.40);
        } else {
          const tipRoll = rand();
          if (tipRoll < 0.56) tmp.copy(cWhite).lerp(cSilver, rand() * 0.32);
          else if (tipRoll < 0.90) tmp.copy(cGold).lerp(cAmber, rand() * 0.34);
          else if (tipRoll < 0.94) tmp.copy(cRuby).lerp(cAmber, 0.35);
          else if (tipRoll < 0.97) tmp.copy(cWarmRoseAmber).lerp(cWhite, 0.25);
          else tmp.copy(cSapphire).lerp(cWhite, 0.28);
        }
      }

      treePositions[i * 3] = tx;
      treePositions[i * 3 + 1] = ty;
      treePositions[i * 3 + 2] = tz;

      treeColors[i * 3] = tmp.r;
      treeColors[i * 3 + 1] = tmp.g;
      treeColors[i * 3 + 2] = tmp.b;

      const uS = rand() * 2 - 1;
      const phiS = rand() * Math.PI * 2;
      const radS = Math.cbrt(rand()) * 1.8;
      const sH = Math.sqrt(Math.max(0, 1 - uS * uS));
      singularityPositions[i * 3] = radS * sH * Math.cos(phiS);
      singularityPositions[i * 3 + 1] = radS * uS;
      singularityPositions[i * 3 + 2] = radS * sH * Math.sin(phiS);

      const armIndex = i % 4;
      const galRadius = 1.0 + Math.pow(rand(), 0.95) * 33.0;
      const spiralAngle =
        (armIndex / 4) * Math.PI * 2 +
        galRadius * 0.19 +
        (rand() - 0.5) * (0.52 + galRadius * 0.02);
      const diskThick = (0.28 + galRadius * 0.032) * (rand() + rand() - 1);
      galaxyPositions[i * 3] = galRadius * Math.cos(spiralAngle);
      galaxyPositions[i * 3 + 1] = baseY + 0.25 + diskThick;
      galaxyPositions[i * 3 + 2] = galRadius * Math.sin(spiralAngle);

      const uC = rand() * 2 - 1;
      const phiC = rand() * Math.PI * 2;
      const radC = 12 + Math.cbrt(rand()) * 25;
      const cH = Math.sqrt(Math.max(0, 1 - uC * uC));
      chaosPositions[i * 3] = radC * cH * Math.cos(phiC);
      chaosPositions[i * 3 + 1] = radC * uC;
      chaosPositions[i * 3 + 2] = radC * cH * Math.sin(phiC);

      const gRoll = rand();
      if (gRoll < 0.45) tmp.copy(cSilver).lerp(cWhite, 0.42);
      else if (gRoll < 0.78) tmp.copy(cGold).lerp(cAmber, 0.38);
      else if (gRoll < 0.90) tmp.copy(cSapphire).lerp(cFrostPearl, 0.45);
      else tmp.copy(cWarmRoseAmber).lerp(cGold, 0.35);
      cosmicColors[i * 3] = tmp.r;
      cosmicColors[i * 3 + 1] = tmp.g;
      cosmicColors[i * 3 + 2] = tmp.b;

      metas[i * 4] = normY;
      metas[i * 4 + 1] = tipFactor;
      metas[i * 4 + 2] = Math.pow(rand(), 1.5);
      metas[i * 4 + 3] = rand();
      softnesses[i] = softness;
    }

    return {
      singularityPositions,
      galaxyPositions,
      treePositions,
      chaosPositions,
      treeColors,
      cosmicColors,
      metas,
      softnesses,
    };
  }, [baseY, count]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOrigin: { value: 0 },
      uDisk: { value: 0 },
      uGrow: { value: 0 },
      uChaos: { value: 0 },
      uBaseY: { value: baseY },
      uSizeBoost: { value: 1 },
    }),
    [baseY]
  );

  useFrame((state, delta) => {
    const metrics = computeIntroMetrics(introTimeRef.current);
    const targetChaos = mode === 'CHAOS' ? 1 : 0;
    chaosRef.current = MathUtils.damp(chaosRef.current, targetChaos, 2.0, delta);

    const mat = matRef.current;
    if (mat) {
      mat.uniforms.uTime.value = state.clock.elapsedTime;
      mat.uniforms.uOrigin.value = metrics.originCharge;
      mat.uniforms.uDisk.value = metrics.diskExpand;
      mat.uniforms.uGrow.value = metrics.upwardGrow;
      mat.uniforms.uChaos.value = chaosRef.current;
      mat.uniforms.uSizeBoost.value = QUALITY_PROFILES[quality].foliageSizeBoost;
    }
  });

  return (
    <points key={count} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[singularityPositions, 3]} />
        <bufferAttribute attach="attributes-aGalaxyPos" args={[galaxyPositions, 3]} />
        <bufferAttribute attach="attributes-aTreePos" args={[treePositions, 3]} />
        <bufferAttribute attach="attributes-aChaosPos" args={[chaosPositions, 3]} />
        <bufferAttribute attach="attributes-aTreeColor" args={[treeColors, 3]} />
        <bufferAttribute attach="attributes-aCosmicColor" args={[cosmicColors, 3]} />
        <bufferAttribute attach="attributes-aMeta" args={[metas, 4]} />
        <bufferAttribute attach="attributes-aSoftness" args={[softnesses, 1]} />
      </bufferGeometry>
      <shaderMaterial
        ref={matRef}
        vertexShader={FOLIAGE_VERTEX}
        fragmentShader={FOLIAGE_FRAGMENT}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}
