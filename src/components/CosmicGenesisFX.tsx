import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { MathUtils } from 'three';
import {
  TREE_CONFIG,
  computeIntroMetrics,
  createSeededRandom,
  getTreeEnvelopeRadius,
  smootherstep,
  smoothstep,
  type TreeMode,
} from '../config/treeConfig';

// --- 1. Crisp Diamond Starlight Origin Point -> Ascending Crest Seed ---
const ORIGIN_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ORIGIN_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uCharge;
  uniform float uRipples;
  uniform float uFade;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0 || uFade <= 0.002) discard;

    float angle = atan(p.y, p.x);
    float edgeFade = smoothstep(0.95, 0.20, r);

    float coreSharp = mix(140.0, 48.0, uCharge);
    float core = exp(-r * r * coreSharp);
    float softAura = exp(-r * r * 12.0) * 0.28;
    float rayLen = mix(12.0, 5.4, uCharge);
    float rays4 = pow(max(0.0001, abs(cos(angle * 2.0))), 48.0) * exp(-r * rayLen);
    float rays8 = pow(max(0.0001, abs(cos(angle * 4.0 + 0.3927))), 56.0) * exp(-r * (rayLen * 1.4));

    float w1 = fract(uTime * 0.52);
    float rip1 = exp(-pow((r - w1 * 0.78) * 26.0, 2.0)) * (1.0 - w1) * uRipples * 0.28;
    float w2 = fract(uTime * 0.52 + 0.5);
    float rip2 = exp(-pow((r - w2 * 0.78) * 28.0, 2.0)) * (1.0 - w2) * uRipples * 0.20;

    vec3 warmIvory = vec3(1.0, 0.96, 0.94);
    vec3 softLav = vec3(0.76, 0.84, 1.15);
    vec3 champagne = vec3(1.15, 0.96, 0.66);

    vec3 col = warmIvory * (core * 2.2 + rays4 * 1.35 + rays8 * 0.85);
    col += champagne * (softAura * 0.95 + rays4 * 0.35);
    col += softLav * (rip1 + rip2) * 1.05;

    col = clamp(col, 0.0, 2.25);
    float alpha = clamp((core + softAura + rays4 * 0.85 + rays8 * 0.55 + rip1 + rip2) * edgeFade * uFade, 0.0, 0.95);
    gl_FragColor = vec4(col, alpha);
  }
`;

// --- 2. Subtle Cosmic Bokeh Orbs Drifting in the Initial Galactic Plane ---
const BOKEH_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float a = uTime * 0.055;
    mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
    vec3 pos = position;
    pos.xz = rot * pos.xz;
    pos.y += sin(uTime * 0.7 + aPhase * 6.2831) * 0.5;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(4.0, -mvPos.z);
    gl_PointSize = clamp((aSize * 540.0) / dist, 8.0, 56.0);
    vColor = aColor;
    vAlpha = uOpacity * (0.48 + 0.52 * sin(uTime * 1.5 + aPhase * 6.2831));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BOKEH_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 p = (gl_PointCoord - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;
    float core = exp(-r * r * 8.0);
    float edge = smoothstep(1.0, 0.30, r);
    float shape = clamp(core * edge, 0.0, 1.0);
    gl_FragColor = vec4(clamp(vColor * 0.95, 0.0, 1.25), clamp(shape * vAlpha * 0.40, 0.0, 0.48));
  }
`;

// --- 3. Three Razor-Fine Luminous Orbital Stardust Rings ---
const RING_DISC_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_DISC_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    if (uOpacity <= 0.004) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 0.96) discard;

    float angle = atan(p.y, p.x);
    float swirl1 = 0.72 + 0.28 * cos(angle * 4.0 + uTime * 1.2);
    float swirl2 = 0.68 + 0.32 * sin(angle * 3.0 - r * 10.0 + uTime * 1.0);
    float swirl3 = 0.70 + 0.30 * cos(angle * 5.0 - uTime * 0.9);

    float ring1 = exp(-pow((r - 0.42) * 58.0, 2.0)) * swirl1;
    float ring2 = exp(-pow((r - 0.66) * 52.0, 2.0)) * swirl2;
    float ring3 = exp(-pow((r - 0.84) * 64.0, 2.0)) * swirl3;

    vec3 iceSapphire = vec3(0.75, 0.90, 1.32);
    vec3 warmGold = vec3(1.30, 1.08, 0.68);
    vec3 diamondWhite = vec3(1.35, 1.35, 1.38);

    vec3 col = warmGold * ring1 * 0.92 + iceSapphire * ring2 * 0.95 + diamondWhite * ring3 * 0.78;

    float edgeFade = smoothstep(0.95, 0.72, r);
    float alpha = clamp((ring1 * 0.64 + ring2 * 0.62 + ring3 * 0.54) * edgeFade * uOpacity, 0.0, 0.68);
    gl_FragColor = vec4(clamp(col, 0.0, 1.45), alpha);
  }
`;

// --- 4. 11-Tier Scalloped Contour Light Bands + Pearl-Gold Bead Garlands ---
const CONTOUR_BAND_VERTEX = /* glsl */ `
  attribute float aTierNormY;
  attribute float aThetaNorm;
  attribute float aSide;
  uniform float uGrow;
  uniform float uChaos;
  varying float vTierNormY;
  varying float vThetaNorm;
  varying float vSide;
  varying float vReveal;

  void main() {
    float chaosEase = uChaos * uChaos * (3.0 - 2.0 * uChaos);
    vec3 pos = position * (1.0 - chaosEase);

    vTierNormY = aTierNormY;
    vThetaNorm = aThetaNorm;
    vSide = aSide;
    vReveal = smoothstep(aTierNormY * 0.50, aTierNormY * 0.50 + 0.28, uGrow) *
      (1.0 - smoothstep(0.0, 0.45, uChaos));

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const CONTOUR_BAND_FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying float vTierNormY;
  varying float vThetaNorm;
  varying float vSide;
  varying float vReveal;

  void main() {
    if (vReveal <= 0.004) discard;
    float spine = exp(-vSide * vSide * 5.2);
    float pulse = 0.68 + 0.32 * sin(vThetaNorm * 18.8495 - uTime * 2.2 + vTierNormY * 12.0);
    vec3 goldTint = vec3(1.16, 0.95, 0.54);
    vec3 whiteCore = vec3(1.18, 1.14, 1.08);
    vec3 col = mix(goldTint, whiteCore, spine * 0.55) * pulse;
    float alpha = clamp(spine * vReveal * 0.54 * (0.76 + 0.24 * pulse), 0.0, 0.54);
    gl_FragColor = vec4(clamp(col, 0.0, 1.18), alpha);
  }
`;

const CONTOUR_BULB_VERTEX = /* glsl */ `
  attribute float aTierNormY;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uGrow;
  uniform float uChaos;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float chaosEase = uChaos * uChaos * (3.0 - 2.0 * uChaos);
    vec3 pos = position * (1.0 - chaosEase);
    float reveal = smoothstep(aTierNormY * 0.50, aTierNormY * 0.50 + 0.28, uGrow) *
      (1.0 - smoothstep(0.0, 0.45, uChaos));
    float twinkle = 0.54 + 0.46 * sin(uTime * 3.0 + aPhase * 6.2831);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(2.0, -mvPos.z);
    gl_PointSize = clamp((150.0 / dist) * (0.75 + 0.35 * twinkle) * reveal, 0.0, 13.0);
    vColor = aColor * (0.90 + 0.52 * twinkle);
    vAlpha = reveal * (0.58 + 0.42 * twinkle);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CONTOUR_BULB_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p);
    if (r > 0.5) discard;
    float glow = exp(-r * r * 18.0);
    gl_FragColor = vec4(clamp(vColor * glow, 0.0, 1.48), clamp(glow * vAlpha * 0.88, 0.0, 0.88));
  }
`;

// --- 5. Parameterized Multi-Layer Woven Ribbons (Aurora + 4 Red/Gold Satin Ribbons) ---
const SILK_RIBBON_VERTEX = /* glsl */ `
  attribute vec2 aRibbon; // x: u (0..1), y: side (-1|+1)
  uniform float uTime;
  uniform float uGrow;
  uniform float uChaos;
  uniform float uTreeHeight;
  uniform float uTreeRadius;
  uniform float uTurns;
  uniform float uBaseOffset;
  uniform float uRadOffset;
  uniform float uBaseWidth;
  uniform float uMaxU;
  uniform float uRibbonPhase;

  varying vec2 vUv;
  varying float vHeadGlow;
  varying float vVisible;

  float smoothContourRadius(float normY) {
    float c = clamp(normY, 0.0, 1.0);
    return uTreeRadius * (pow(max(0.0001, 1.0 - c), 0.88) + 0.12 * pow(max(0.0001, 1.0 - c), 3.2));
  }

  vec3 computePoint(float effU) {
    float c = clamp(effU, 0.0, 1.0);
    float th = uBaseOffset + c * uTurns * 6.283185 + uTime * 0.055;
    float drape = 0.18 * sin(effU * 18.0 + uRibbonPhase);
    float y = c * uTreeHeight - uTreeHeight * 0.5 + drape;
    float r = max(0.10, smoothContourRadius(c) * 1.02 + uRadOffset);
    return vec3(r * cos(th), y, r * sin(th));
  }

  void main() {
    float u = aRibbon.x;
    float side = aRibbon.y;
    float effU = u * uMaxU;

    vec3 center = computePoint(effU);
    vec3 nextCenter = computePoint(min(uMaxU, effU + 0.005));
    vec3 tangent = normalize(nextCenter - center + vec3(0.0001, 0.0001, 0.0));
    vec3 radial = normalize(vec3(center.x, 0.35, center.z) + vec3(0.0001, 0.0, 0.0));
    vec3 ribbonDir = normalize(cross(tangent, radial) + vec3(0.0, 0.001, 0.0));

    float headU = uGrow;
    float endTaper = smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.84, u);
    float tipTaper = smoothstep(headU + 0.01, max(0.0, headU - 0.14), effU);
    float width = uBaseWidth * (0.28 + 0.72 * endTaper) * tipTaper;

    float chaosEase = uChaos * uChaos * (3.0 - 2.0 * uChaos);
    vec3 finalPos = (center + ribbonDir * side * width) * (1.0 + chaosEase * 1.45);

    vUv = vec2(u, side * 0.5 + 0.5);
    vHeadGlow = exp(-pow((effU - max(0.0, headU - 0.02)) * 22.0, 2.0)) *
      smoothstep(0.02, 0.10, uGrow) *
      (1.0 - smoothstep(0.93, 1.0, uGrow));
    vVisible = smoothstep(headU + 0.02, headU - 0.14, effU) * smoothstep(0.01, 0.08, uGrow);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(finalPos, 1.0);
  }
`;

const AURORA_RIBBON_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uChaos;
  varying vec2 vUv;
  varying float vHeadGlow;
  varying float vVisible;

  void main() {
    if (vVisible <= 0.004) discard;
    float u = vUv.x;
    float v = vUv.y;

    float distEdge = abs(v - 0.5) * 2.0;
    float softEdge = pow(max(0.0, 1.0 - distEdge), 2.1);
    float spine = exp(-distEdge * distEdge * 12.0);
    float fibers = 0.78 + 0.22 * sin(v * 16.0 + u * 20.0 - uTime * 2.4);
    float pulse = 0.68 + 0.32 * sin(u * 10.0 - uTime * 2.0);
    float endFade = smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.84, u);

    vec3 cIvory = vec3(0.84, 0.82, 0.78);
    vec3 cGold = vec3(0.94, 0.78, 0.44);
    vec3 col = mix(cIvory, cGold, 0.45 + 0.35 * sin(u * 7.5 - uTime * 0.9)) *
      fibers * (0.76 + 0.24 * pulse + 0.32 * vHeadGlow);
    col = clamp(col, 0.0, 0.95);

    float chaosFade = 1.0 - smoothstep(0.0, 0.45, uChaos);
    float alpha = clamp((softEdge * 0.34 + spine * 0.26) * endFade * vVisible * 0.38 * chaosFade, 0.0, 0.30);

    if (alpha <= 0.003) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

const SATIN_RIBBON_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uChaos;
  uniform float uRibbonPhase;
  uniform vec3 uCoreColor;
  uniform vec3 uBorderColor;
  varying vec2 vUv;
  varying float vHeadGlow;
  varying float vVisible;

  void main() {
    float u = vUv.x;
    float v = vUv.y;
    float endFade = smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.84, u);
    float chaosFade = 1.0 - smoothstep(0.0, 0.42, uChaos);
    float vis = endFade * vVisible * chaosFade;
    if (vis <= 0.08) discard;

    float distEdge = abs(v - 0.5) * 2.0;
    float sheen = 0.78 + 0.22 * sin(u * 16.0 - uTime * 1.4 + v * 4.0 + uRibbonPhase);
    vec3 coreVelvet = uCoreColor * sheen;
    vec3 borderTrim = uBorderColor * (0.85 + 0.15 * sheen);

    float borderMask = smoothstep(0.68, 0.76, distEdge);
    vec3 col = mix(coreVelvet, borderTrim, borderMask);
    col += vec3(0.28, 0.20, 0.10) * vHeadGlow;

    float edgeAlpha = smoothstep(1.0, 0.90, distEdge);
    float alpha = clamp(0.95 * vis * edgeAlpha, 0.0, 0.96);
    if (alpha < 0.05) discard;
    gl_FragColor = vec4(clamp(col, 0.0, 1.05), alpha);
  }
`;

interface SatinRibbonSpec {
  turns: number;
  baseOffset: number;
  radOffset: number;
  baseWidth: number;
  maxU: number;
  phase: number;
  coreColor: string;
  borderColor: string;
}

const SATIN_RIBBON_SPECS: SatinRibbonSpec[] = [
  {
    turns: 3.25,
    baseOffset: -Math.PI * 0.5,
    radOffset: 0.34,
    baseWidth: 0.46,
    maxU: 0.98,
    phase: 1.0,
    coreColor: '#c2142b',
    borderColor: '#ffe080',
  },
  {
    turns: 2.85,
    baseOffset: Math.PI * 0.5,
    radOffset: 0.37,
    baseWidth: 0.40,
    maxU: 0.95,
    phase: 2.3,
    coreColor: '#b51228',
    borderColor: '#ffe080',
  },
  {
    turns: -2.35,
    baseOffset: 0.2,
    radOffset: 0.31,
    baseWidth: 0.34,
    maxU: 0.94,
    phase: 3.7,
    coreColor: '#f0c05a',
    borderColor: '#b8162c',
  },
  {
    turns: 2.15,
    baseOffset: 0.0,
    radOffset: 0.40,
    baseWidth: 0.42,
    maxU: 0.78,
    phase: 5.1,
    coreColor: '#9c1026',
    borderColor: '#ffdf78',
  },
];

interface CosmicGenesisFXProps {
  mode: TreeMode;
  introTimeRef: MutableRefObject<number>;
}

function buildRibbonStrip(segments = 200): THREE.BufferGeometry {
  const vertsPerRibbon = (segments + 1) * 2;
  const positions = new Float32Array(vertsPerRibbon * 3);
  const attrs = new Float32Array(vertsPerRibbon * 2);
  const indices: number[] = [];

  for (let s = 0; s <= segments; s++) {
    const u = s / segments;
    const v0 = s * 2;
    const v1 = v0 + 1;
    attrs[v0 * 2] = u;
    attrs[v0 * 2 + 1] = -1;
    attrs[v1 * 2] = u;
    attrs[v1 * 2 + 1] = 1;
    if (s < segments) {
      indices.push(v0, v1, v0 + 2, v1, v1 + 2, v0 + 2);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('aRibbon', new THREE.BufferAttribute(attrs, 2));
  geom.setIndex(indices);
  return geom;
}

export function CosmicGenesisFX({ mode, introTimeRef }: CosmicGenesisFXProps) {
  const originSeedRef = useRef<THREE.Mesh>(null);
  const originMatRef = useRef<THREE.ShaderMaterial>(null);
  const bokehMatRef = useRef<THREE.ShaderMaterial>(null);
  const ringDiscRef = useRef<THREE.Mesh>(null);
  const ringDiscMatRef = useRef<THREE.ShaderMaterial>(null);
  const contourBandMatRef = useRef<THREE.ShaderMaterial>(null);
  const contourBulbMatRef = useRef<THREE.ShaderMaterial>(null);
  const auroraRibbonMatRef = useRef<THREE.ShaderMaterial>(null);
  const satinMatRefs = useRef<(THREE.ShaderMaterial | null)[]>([]);
  const chaosRef = useRef(0);

  const baseY = -TREE_CONFIG.tree.height * 0.5;
  const apexOrbY = TREE_CONFIG.tree.height * 0.5 + 1.85;

  const originUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uCharge: { value: 0 }, uRipples: { value: 1 }, uFade: { value: 1 } }),
    []
  );
  const bokehUniforms = useMemo(() => ({ uTime: { value: 0 }, uOpacity: { value: 0 } }), []);
  const ringDiscUniforms = useMemo(() => ({ uTime: { value: 0 }, uOpacity: { value: 0 } }), []);
  const contourBandUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uGrow: { value: 0 }, uChaos: { value: 0 } }),
    []
  );
  const contourBulbUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uGrow: { value: 0 }, uChaos: { value: 0 } }),
    []
  );
  const auroraRibbonUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uGrow: { value: 0 },
      uChaos: { value: 0 },
      uTreeHeight: { value: TREE_CONFIG.tree.height },
      uTreeRadius: { value: TREE_CONFIG.tree.radius },
      uTurns: { value: 3.1 },
      uBaseOffset: { value: -Math.PI * 0.5 },
      uRadOffset: { value: 0.24 },
      uBaseWidth: { value: 0.44 },
      uMaxU: { value: 1.0 },
      uRibbonPhase: { value: 0.0 },
    }),
    []
  );

  const satinUniformsList = useMemo(
    () =>
      SATIN_RIBBON_SPECS.map((spec) => ({
        uTime: { value: 0 },
        uGrow: { value: 0 },
        uChaos: { value: 0 },
        uTreeHeight: { value: TREE_CONFIG.tree.height },
        uTreeRadius: { value: TREE_CONFIG.tree.radius },
        uTurns: { value: spec.turns },
        uBaseOffset: { value: spec.baseOffset },
        uRadOffset: { value: spec.radOffset },
        uBaseWidth: { value: spec.baseWidth },
        uMaxU: { value: spec.maxU },
        uRibbonPhase: { value: spec.phase },
        uCoreColor: { value: new THREE.Color(spec.coreColor) },
        uBorderColor: { value: new THREE.Color(spec.borderColor) },
      })),
    []
  );

  // Soft cosmic bokeh orbs drifting slowly during galactic plane unfold
  const bokehGeometry = useMemo(() => {
    const rand = createSeededRandom(202026);
    const count = 32;
    const pos = new Float32Array(count * 3);
    const cols = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const palette = [
      new THREE.Color('#4b6bf5'),
      new THREE.Color('#8a60e8'),
      new THREE.Color('#e6b85c'),
      new THREE.Color('#6ca8f5'),
    ];
    for (let i = 0; i < count; i++) {
      const th = rand() * Math.PI * 2;
      const r = 7 + rand() * 21;
      pos[i * 3] = r * Math.cos(th);
      pos[i * 3 + 1] = baseY + 1.4 + (rand() - 0.5) * 7.2;
      pos[i * 3 + 2] = r * Math.sin(th);
      const c = palette[Math.floor(rand() * palette.length)];
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
      sizes[i] = 0.42 + Math.pow(rand(), 1.6) * 1.15;
      phases[i] = rand();
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('aColor', new THREE.BufferAttribute(cols, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    return geom;
  }, [baseY]);

  // 11-Tier Scalloped Contour Light Bands + ~460 Twinkling Pearl-Gold Contour Beads
  const { contourBandGeometry, contourBulbGeometry } = useMemo(() => {
    const rand = createSeededRandom(7772026);
    const h = TREE_CONFIG.tree.height;
    const tierCount = 11;
    const segs = 84;
    const vertsPerTier = (segs + 1) * 2;
    const totalBandVerts = tierCount * vertsPerTier;

    const bandPos = new Float32Array(totalBandVerts * 3);
    const bandTierY = new Float32Array(totalBandVerts);
    const bandTheta = new Float32Array(totalBandVerts);
    const bandSide = new Float32Array(totalBandVerts);
    const bandIndices: number[] = [];

    const bulbPositions: number[] = [];
    const bulbTierY: number[] = [];
    const bulbPhases: number[] = [];
    const bulbColors: number[] = [];
    const bulbPalette = [
      new THREE.Color('#fff8dc'),
      new THREE.Color('#ffe08a'),
      new THREE.Color('#ff9e8a'),
      new THREE.Color('#ffffff'),
    ];

    for (let tIdx = 0; tIdx < tierCount; tIdx++) {
      const tierNormY = (tIdx + 0.16) / 11.15;
      const tierY = tierNormY * h - h * 0.5;
      const swagCount = 6 + Math.floor((1 - tierNormY) * 7);
      const halfWidth = 0.14;
      const baseV = tIdx * vertsPerTier;

      for (let s = 0; s <= segs; s++) {
        const thetaNorm = s / segs;
        const theta = thetaNorm * Math.PI * 2;
        const r = getTreeEnvelopeRadius(tierNormY, theta) * 1.02 + 0.10;
        const swagY = tierY - 0.28 * Math.abs(Math.sin(theta * swagCount * 0.5));
        const cx = r * Math.cos(theta);
        const cz = r * Math.sin(theta);

        const v0 = baseV + s * 2;
        const v1 = v0 + 1;
        bandPos[v0 * 3] = cx * 0.992;
        bandPos[v0 * 3 + 1] = swagY - halfWidth;
        bandPos[v0 * 3 + 2] = cz * 0.992;
        bandTierY[v0] = tierNormY;
        bandTheta[v0] = thetaNorm;
        bandSide[v0] = -1;

        bandPos[v1 * 3] = cx * 1.008;
        bandPos[v1 * 3 + 1] = swagY + halfWidth;
        bandPos[v1 * 3 + 2] = cz * 1.008;
        bandTierY[v1] = tierNormY;
        bandTheta[v1] = thetaNorm;
        bandSide[v1] = 1;

        if (s < segs) {
          bandIndices.push(v0, v1, v0 + 2, v1, v1 + 2, v0 + 2);
        }
      }

      const bulbsInTier = Math.max(22, Math.round(58 - tIdx * 3.0));
      for (let b = 0; b < bulbsInTier; b++) {
        const theta = (b / bulbsInTier) * Math.PI * 2;
        const r = getTreeEnvelopeRadius(tierNormY, theta) * 1.02 + 0.13;
        const swagY = tierY - 0.28 * Math.abs(Math.sin(theta * swagCount * 0.5));
        bulbPositions.push(r * Math.cos(theta), swagY, r * Math.sin(theta));
        bulbTierY.push(tierNormY);
        bulbPhases.push(rand());
        const c = bulbPalette[Math.floor(rand() * bulbPalette.length)];
        bulbColors.push(c.r, c.g, c.b);
      }
    }

    const bandGeom = new THREE.BufferGeometry();
    bandGeom.setAttribute('position', new THREE.BufferAttribute(bandPos, 3));
    bandGeom.setAttribute('aTierNormY', new THREE.BufferAttribute(bandTierY, 1));
    bandGeom.setAttribute('aThetaNorm', new THREE.BufferAttribute(bandTheta, 1));
    bandGeom.setAttribute('aSide', new THREE.BufferAttribute(bandSide, 1));
    bandGeom.setIndex(bandIndices);

    const bulbGeom = new THREE.BufferGeometry();
    bulbGeom.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bulbPositions), 3));
    bulbGeom.setAttribute('aTierNormY', new THREE.BufferAttribute(new Float32Array(bulbTierY), 1));
    bulbGeom.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(bulbPhases), 1));
    bulbGeom.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(bulbColors), 3));

    return { contourBandGeometry: bandGeom, contourBulbGeometry: bulbGeom };
  }, []);

  const sharedRibbonGeometry = useMemo(() => buildRibbonStrip(200), []);

  useFrame((state, delta) => {
    const metrics = computeIntroMetrics(introTimeRef.current);
    const t = metrics.t;
    const elapsed = state.clock.elapsedTime;
    const { originEnd, diskRotateEnd, upwardGrowEnd } = TREE_CONFIG.intro;

    const targetChaos = mode === 'CHAOS' ? 1 : 0;
    chaosRef.current = MathUtils.damp(chaosRef.current, targetChaos, 2.0, delta);

    if (originSeedRef.current && originMatRef.current) {
      originSeedRef.current.quaternion.copy(state.camera.quaternion);
      const ascendT = smootherstep(0.0, 1.0, metrics.upwardGrow);
      const ascendY = MathUtils.lerp(baseY + 0.6, apexOrbY, ascendT);
      const driftR = Math.sin(metrics.upwardGrow * Math.PI) * 0.18;
      const driftA = metrics.upwardGrow * Math.PI * 2.2;
      originSeedRef.current.position.set(Math.cos(driftA) * driftR, ascendY, Math.sin(driftA) * driftR);

      const fadeIntoOrb = 1 - smoothstep(upwardGrowEnd - 0.35, upwardGrowEnd + 0.45, t);
      const scale = 3.8 + metrics.originCharge * 3.4 + Math.sin(metrics.upwardGrow * Math.PI) * 1.1;
      originSeedRef.current.scale.setScalar(scale);
      originSeedRef.current.visible = fadeIntoOrb > 0.005;

      originMatRef.current.uniforms.uTime.value = elapsed;
      originMatRef.current.uniforms.uCharge.value = metrics.originCharge;
      originMatRef.current.uniforms.uRipples.value = 1 - smoothstep(originEnd, diskRotateEnd - 0.1, t);
      originMatRef.current.uniforms.uFade.value = fadeIntoOrb;
    }

    if (bokehMatRef.current) {
      const bokehOp =
        smoothstep(originEnd, originEnd + 0.75, t) *
        (1 - smoothstep(diskRotateEnd + 0.2, upwardGrowEnd - 2.2, t));
      bokehMatRef.current.uniforms.uTime.value = elapsed;
      bokehMatRef.current.uniforms.uOpacity.value = bokehOp;
    }

    const ringAppear = smoothstep(originEnd - 0.05, originEnd + 0.65, t);
    const ringFadeOut = 1 - smoothstep(diskRotateEnd + 0.5, upwardGrowEnd - 1.5, t);
    const ringOp = ringAppear * ringFadeOut * (1 - chaosRef.current * 0.9);

    if (ringDiscRef.current && ringDiscMatRef.current) {
      const s = 14 + metrics.diskExpand * 46 - metrics.upwardGrow * 16;
      ringDiscRef.current.scale.setScalar(Math.max(2, s));
      ringDiscRef.current.position.y = baseY + 0.2;
      ringDiscRef.current.rotation.set(-Math.PI / 2, 0, elapsed * 0.08);
      ringDiscRef.current.visible = ringOp > 0.004;
      ringDiscMatRef.current.uniforms.uTime.value = elapsed;
      ringDiscMatRef.current.uniforms.uOpacity.value = ringOp * 0.85;
    }

    if (contourBandMatRef.current) {
      contourBandMatRef.current.uniforms.uTime.value = elapsed;
      contourBandMatRef.current.uniforms.uGrow.value = metrics.upwardGrow;
      contourBandMatRef.current.uniforms.uChaos.value = chaosRef.current;
    }
    if (contourBulbMatRef.current) {
      contourBulbMatRef.current.uniforms.uTime.value = elapsed;
      contourBulbMatRef.current.uniforms.uGrow.value = metrics.upwardGrow;
      contourBulbMatRef.current.uniforms.uChaos.value = chaosRef.current;
    }
    if (auroraRibbonMatRef.current) {
      auroraRibbonMatRef.current.uniforms.uTime.value = elapsed;
      auroraRibbonMatRef.current.uniforms.uGrow.value = metrics.upwardGrow;
      auroraRibbonMatRef.current.uniforms.uChaos.value = chaosRef.current;
    }
    for (const mat of satinMatRefs.current) {
      if (!mat) continue;
      mat.uniforms.uTime.value = elapsed;
      mat.uniforms.uGrow.value = metrics.upwardGrow;
      mat.uniforms.uChaos.value = chaosRef.current;
    }
  });

  return (
    <group>
      {/* Serene Origin Starlight Point -> Ascending Crest Seed */}
      <mesh ref={originSeedRef} position={[0, baseY + 0.6, 0]} renderOrder={5}>
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          ref={originMatRef}
          vertexShader={ORIGIN_VERTEX}
          fragmentShader={ORIGIN_FRAGMENT}
          uniforms={originUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Soft Cosmic Bokeh Orbs */}
      <points geometry={bokehGeometry} frustumCulled={false}>
        <shaderMaterial
          ref={bokehMatRef}
          vertexShader={BOKEH_VERTEX}
          fragmentShader={BOKEH_FRAGMENT}
          uniforms={bokehUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      {/* Razor-Fine Luminous Orbital Stardust Rings */}
      <mesh ref={ringDiscRef} position={[0, baseY + 0.2, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          ref={ringDiscMatRef}
          vertexShader={RING_DISC_VERTEX}
          fragmentShader={RING_DISC_FRAGMENT}
          uniforms={ringDiscUniforms}
          transparent
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* 11-Tier Scalloped Contour Light Bands */}
      <mesh geometry={contourBandGeometry} frustumCulled={false}>
        <shaderMaterial
          ref={contourBandMatRef}
          vertexShader={CONTOUR_BAND_VERTEX}
          fragmentShader={CONTOUR_BAND_FRAGMENT}
          uniforms={contourBandUniforms}
          transparent
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* ~460 Warm Twinkling Pearl-Gold Contour Beads */}
      <points geometry={contourBulbGeometry} frustumCulled={false}>
        <shaderMaterial
          ref={contourBulbMatRef}
          vertexShader={CONTOUR_BULB_VERTEX}
          fragmentShader={CONTOUR_BULB_FRAGMENT}
          uniforms={contourBulbUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      {/* Ribbon 0: Dreamy Champagne-Gold Starlight Aurora */}
      <mesh geometry={sharedRibbonGeometry} frustumCulled={false}>
        <shaderMaterial
          ref={auroraRibbonMatRef}
          vertexShader={SILK_RIBBON_VERTEX}
          fragmentShader={AURORA_RIBBON_FRAGMENT}
          uniforms={auroraRibbonUniforms}
          transparent
          side={THREE.DoubleSide}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Ribbons 1-4: Multi-Layer Woven Velvet-Crimson & Champagne-Gold Holiday Satin Ribbons */}
      {satinUniformsList.map((uniforms, idx) => (
        <mesh key={idx} geometry={sharedRibbonGeometry} frustumCulled={false}>
          <shaderMaterial
            ref={(el) => {
              satinMatRefs.current[idx] = el;
            }}
            vertexShader={SILK_RIBBON_VERTEX}
            fragmentShader={SATIN_RIBBON_FRAGMENT}
            uniforms={uniforms}
            transparent
            side={THREE.DoubleSide}
            depthWrite
            blending={THREE.NormalBlending}
          />
        </mesh>
      ))}
    </group>
  );
}
