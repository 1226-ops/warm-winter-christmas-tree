import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Float } from '@react-three/drei';
import * as THREE from 'three';
import { MathUtils } from 'three';
import {
  TREE_CONFIG,
  computeIntroMetrics,
  createSeededRandom,
  smoothstep,
  type TreeMode,
} from '../config/treeConfig';

// --- 1. Luminous Crystal Glass Galaxy Sphere Shader ---
const ORB_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  void main() {
    vLocalPos = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const ORB_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uIgnite;
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
          mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
          mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.04 + vec3(1.7, 9.2, 4.3);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewDir);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(max(0.0001, 1.0 - ndotv), 3.6);

    // Domain-warped swirling miniature Milky Way spiral inside the crystal glass
    float a = uTime * 0.24;
    mat2 rot = mat2(cos(a), -sin(a), sin(a), cos(a));
    vec3 p = vLocalPos;
    p.xz = rot * p.xz;

    float warp = fbm(p * 2.2 + vec3(0.0, uTime * 0.08, 0.0));
    float neb1 = fbm(p * 3.1 + warp * 1.45);
    float neb2 = fbm(p * 5.4 - vec3(uTime * 0.12, 0.0, uTime * 0.09) + neb1 * 1.6);
    float swirl = smoothstep(0.34, 0.82, neb2);
    float wisps = smoothstep(0.50, 0.86, neb1 * neb2 * 2.1);

    // Warm peach-gold miniature sun-core glowing in lower-left interior
    vec3 sunPos = normalize(vec3(-0.36, -0.22, 0.78));
    float sunDot = max(0.0, dot(vLocalPos, sunPos));
    float sunCore = pow(max(0.0001, sunDot), 10.0);
    float sunHalo = pow(max(0.0001, sunDot), 2.8) * 0.52;

    // Ignition glow rising from bottom-center where the orb kisses the tree apex
    vec3 apexKiss = normalize(vec3(0.0, -0.82, 0.57));
    float apexGlow = pow(max(0.0001, dot(vLocalPos, apexKiss)), 5.0) * uIgnite;

    float stars = pow(max(0.0001, noise3(p * 26.0 + uTime * 0.08)), 16.0) * 3.2;

    // Upper-right crystal glass specular highlight
    vec3 keyDir = normalize(vec3(0.45, 0.65, 0.62));
    float glassSpec = pow(max(0.0, dot(N, keyDir)), 36.0) * 0.90;

    vec3 deepIndigo = vec3(0.02, 0.04, 0.11);
    vec3 iceBlue = vec3(0.24, 0.48, 0.92);
    vec3 champagneNebula = vec3(0.72, 0.56, 0.74);
    vec3 pearlWisp = vec3(0.98, 0.95, 1.08);
    vec3 peachSun = vec3(1.18, 0.78, 0.42);
    vec3 rimPearlGold = vec3(1.10, 1.06, 1.04);

    vec3 col = mix(deepIndigo, iceBlue, neb1 * 0.74);
    col = mix(col, champagneNebula, swirl * 0.56);
    col += pearlWisp * wisps * 0.66;
    col += peachSun * (sunCore * 0.44 + sunHalo * 0.22);
    col += vec3(1.18, 1.12, 0.98) * (stars * 0.84 + apexGlow * 0.10);
    col += rimPearlGold * fresnel * (1.12 + 0.12 * uIgnite);
    col += vec3(1.18, 1.16, 1.12) * (glassSpec * 0.52);

    col = clamp(col, 0.0, 1.28);
    float alpha = clamp(0.84 + fresnel * 0.16, 0.0, 0.98);
    gl_FragColor = vec4(col, alpha);
  }
`;

// --- 2. Clean Photographic Anamorphic Starburst & Apex-Kiss Sunburst ---
const ORB_FLARE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ORB_FLARE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform float uSurge;
  uniform float uSteady;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0 || (uSurge + uSteady) <= 0.002) discard;

    float edgeFade = smoothstep(0.98, 0.22, r);
    float outsideOrb = smoothstep(0.14, 0.24, r);
    float rimHalo = exp(-pow((r - 0.19) * 26.0, 2.0)) * 0.48;

    float horizStreak = exp(-abs(p.y) * 44.0) * exp(-abs(p.x) * 2.1) * outsideOrb;
    float vertStreak = exp(-abs(p.x) * 50.0) * exp(-abs(p.y) * 3.4) * outsideOrb;

    vec2 d = vec2(p.x + p.y, p.x - p.y) * 0.7071;
    float diag1 = exp(-abs(d.y) * 58.0) * exp(-abs(d.x) * 4.2) * outsideOrb;
    float diag2 = exp(-abs(d.x) * 58.0) * exp(-abs(d.y) * 4.2) * outsideOrb;

    // Crisp small apex-kiss starlight spark + gentle halo (eliminates whiteout U-glare at t=11.4)
    vec2 kissP = p - vec2(0.0, -0.17);
    float kissR = length(kissP);
    float kissGlow = exp(-kissR * kissR * 82.0) + exp(-kissR * kissR * 24.0) * 0.16;

    float rayStrength = uSteady * 0.58 + uSurge * 0.44;
    vec3 whiteHot = vec3(1.38, 1.36, 1.38);
    vec3 champagneWhite = vec3(1.35, 1.18, 0.90);
    vec3 iceLav = vec3(0.94, 1.02, 1.28);

    vec3 col = whiteHot * (horizStreak * 1.0 + vertStreak * 0.72 + (diag1 + diag2) * 0.50) * rayStrength;
    col += iceLav * rimHalo * (0.48 + 0.26 * uSurge);
    col += champagneWhite * kissGlow * (uSurge * 0.32 + uSteady * 0.14);

    col = clamp(col, 0.0, 1.55);
    float alpha = clamp(
      (rimHalo * 0.44 + kissGlow * (uSurge * 0.28 + uSteady * 0.14) +
        (horizStreak * 0.80 + vertStreak * 0.54 + (diag1 + diag2) * 0.40) * rayStrength) * edgeFade,
      0.0,
      0.76
    );
    gl_FragColor = vec4(col, alpha);
  }
`;

// --- 3. 650 Ultra-Fine Twinkling Crystal-Dust Corona Sparks ---
const CORONA_VERTEX = /* glsl */ `
  attribute float aPhase;
  attribute float aSize;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uScale;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float twinkle = 0.40 + 0.60 * sin(uTime * 3.2 + aPhase * 6.2831);
    vec3 pos = position * (1.0 + 0.03 * sin(uTime * 1.7 + aPhase * 6.2831));
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = clamp((aSize * uScale * 128.0) / max(1.5, -mvPos.z), 1.2, 11.0);
    vColor = aColor * (0.95 + 0.65 * twinkle);
    vAlpha = twinkle * 0.86;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const CORONA_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p);
    if (r > 0.5) discard;
    float core = exp(-r * r * 24.0);
    float crossSpark = (exp(-abs(p.y) * 32.0) * exp(-abs(p.x) * 6.5) + exp(-abs(p.x) * 32.0) * exp(-abs(p.y) * 6.5)) * 0.42;
    float v = clamp(core + crossSpark, 0.0, 1.0);
    gl_FragColor = vec4(clamp(vColor * v, 0.0, 1.6), clamp(v * vAlpha * 0.82, 0.0, 0.78));
  }
`;

interface TopStarProps {
  mode: TreeMode;
  introTimeRef: MutableRefObject<number>;
}

export function TopStar({ mode, introTimeRef }: TopStarProps) {
  const groupRef = useRef<THREE.Group>(null);
  const orbMatRef = useRef<THREE.ShaderMaterial>(null);
  const coronaRef = useRef<THREE.Points>(null);
  const coronaMatRef = useRef<THREE.ShaderMaterial>(null);
  const flareRef = useRef<THREE.Mesh>(null);
  const flareMatRef = useRef<THREE.ShaderMaterial>(null);
  const chaosRef = useRef(0);

  const orbUniforms = useMemo(() => ({ uTime: { value: 0 }, uIgnite: { value: 0 } }), []);
  const flareUniforms = useMemo(() => ({ uTime: { value: 0 }, uSurge: { value: 0 }, uSteady: { value: 0 } }), []);
  const coronaUniforms = useMemo(() => ({ uTime: { value: 0 }, uScale: { value: 1 } }), []);

  // 650 ultra-fine twinkling crystal-dust sparks hugging the orb rim closely
  const { coronaPos, coronaColors, coronaSizes, coronaPhases } = useMemo(() => {
    const rand = createSeededRandom(10102026);
    const count = 650;
    const coronaPos = new Float32Array(count * 3);
    const coronaColors = new Float32Array(count * 3);
    const coronaSizes = new Float32Array(count);
    const coronaPhases = new Float32Array(count);

    const palette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#e6f0ff'),
      new THREE.Color('#ffe6b0'),
      new THREE.Color('#d8c8ff'),
      new THREE.Color('#bae6fd'),
    ];

    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const horiz = Math.sqrt(Math.max(0, 1 - u * u));
      const r = 1.98 + Math.pow(rand(), 1.65) * 0.67;
      coronaPos[i * 3] = r * horiz * Math.cos(phi);
      coronaPos[i * 3 + 1] = r * u;
      coronaPos[i * 3 + 2] = r * horiz * Math.sin(phi);

      const c = palette[Math.floor(rand() * palette.length)];
      coronaColors[i * 3] = c.r;
      coronaColors[i * 3 + 1] = c.g;
      coronaColors[i * 3 + 2] = c.b;
      coronaSizes[i] = 0.38 + Math.pow(rand(), 1.85) * 0.88;
      coronaPhases[i] = rand();
    }
    return { coronaPos, coronaColors, coronaSizes, coronaPhases };
  }, []);

  useFrame((state, delta) => {
    const metrics = computeIntroMetrics(introTimeRef.current);
    const t = metrics.t;
    const elapsed = state.clock.elapsedTime;
    const { upwardGrowEnd, orbBloomEnd, totalDuration } = TREE_CONFIG.intro;

    // Deterministic intro scale (zero lag on frozen seek frames); damp only CHAOS toggle
    const targetChaos = mode === 'CHAOS' ? 1 : 0;
    chaosRef.current = MathUtils.damp(chaosRef.current, targetChaos, 3.0, delta);
    const scale = metrics.orbIgnite * (1 - chaosRef.current);

    if (groupRef.current) {
      groupRef.current.scale.setScalar(Math.max(0.0001, scale));
      groupRef.current.visible = scale > 0.005;
    }

    const ignitionPeak =
      smoothstep(upwardGrowEnd - 0.15, upwardGrowEnd + 0.65, t) *
      (1 - smoothstep(orbBloomEnd - 0.1, totalDuration - 0.5, t));
    const steadyGlow = smoothstep(upwardGrowEnd - 0.35, upwardGrowEnd + 0.6, t) * (1 - chaosRef.current);

    if (orbMatRef.current) {
      orbMatRef.current.uniforms.uTime.value = elapsed;
      orbMatRef.current.uniforms.uIgnite.value = ignitionPeak;
    }

    if (coronaRef.current && coronaMatRef.current) {
      coronaRef.current.rotation.y += delta * 0.20;
      coronaRef.current.rotation.z += delta * 0.07;
      coronaMatRef.current.uniforms.uTime.value = elapsed;
      coronaMatRef.current.uniforms.uScale.value = scale;
    }

    if (flareRef.current && flareMatRef.current) {
      flareRef.current.quaternion.copy(state.camera.quaternion);
      const flareScale = 20.0 + ignitionPeak * 5.5;
      flareRef.current.scale.setScalar(flareScale);
      flareMatRef.current.uniforms.uTime.value = elapsed;
      flareMatRef.current.uniforms.uSurge.value = ignitionPeak * (1 - chaosRef.current);
      flareMatRef.current.uniforms.uSteady.value = steadyGlow;
    }
  });

  return (
    <group ref={groupRef} position={[0, TREE_CONFIG.tree.height / 2 + 1.85, 0]}>
      <mesh ref={flareRef} renderOrder={1}>
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          ref={flareMatRef}
          vertexShader={ORB_FLARE_VERTEX}
          fragmentShader={ORB_FLARE_FRAGMENT}
          uniforms={flareUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      <Float speed={1.5} rotationIntensity={0.04} floatIntensity={0.11}>
        <mesh renderOrder={2}>
          <sphereGeometry args={[1.95, 56, 56]} />
          <shaderMaterial
            ref={orbMatRef}
            vertexShader={ORB_VERTEX}
            fragmentShader={ORB_FRAGMENT}
            uniforms={orbUniforms}
            transparent
            depthWrite={false}
          />
        </mesh>

        <points ref={coronaRef} renderOrder={3}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[coronaPos, 3]} />
            <bufferAttribute attach="attributes-aColor" args={[coronaColors, 3]} />
            <bufferAttribute attach="attributes-aSize" args={[coronaSizes, 1]} />
            <bufferAttribute attach="attributes-aPhase" args={[coronaPhases, 1]} />
          </bufferGeometry>
          <shaderMaterial
            ref={coronaMatRef}
            vertexShader={CORONA_VERTEX}
            fragmentShader={CORONA_FRAGMENT}
            uniforms={coronaUniforms}
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>
      </Float>
    </group>
  );
}
