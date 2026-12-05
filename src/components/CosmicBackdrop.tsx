import { useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  QUALITY_PROFILES,
  TREE_CONFIG,
  computeIntroMetrics,
  createSeededRandom,
  type ResolvedQuality,
} from '../config/treeConfig';

// Fine photographic pinpoint starfield
const STARS_VERTEX = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aPhase;
  uniform float uTime;
  uniform float uReveal;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float twinkle = 0.62 + 0.38 * sin(uTime * 1.6 + aPhase);
    vAlpha = twinkle * uReveal;
    gl_PointSize = clamp(aSize * (150.0 / max(1.0, -mvPos.z)), 0.85, 4.2);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const STARS_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.004) discard;
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float glow = exp(-d * d * 32.0);
    gl_FragColor = vec4(clamp(vColor, 0.0, 1.45), clamp(glow * vAlpha * 0.86, 0.0, 0.94));
  }
`;

// 3D Falling Warm-Winter Snowflakes
const SNOW_VERTEX = /* glsl */ `
  attribute float aSpeed;
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uReveal;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    float spanY = 44.0;
    float y = mod(position.y - uTime * aSpeed + 22.0, spanY) - 22.0;
    float swayX = sin(uTime * 0.7 + aPhase * 6.2831) * 1.15;
    float swayZ = cos(uTime * 0.58 + aPhase * 5.1) * 0.95;
    vec3 pos = vec3(position.x + swayX, y, position.z + swayZ);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(3.5, -mvPos.z);
    gl_PointSize = clamp((aSize * 210.0) / dist, 1.8, 16.0);

    float edgeFade = smoothstep(22.0, 17.0, abs(y));
    vColor = aColor;
    vAlpha = uReveal * edgeFade * (0.48 + 0.36 * sin(uTime * 1.4 + aPhase * 6.2831));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SNOW_FRAGMENT = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 p = gl_PointCoord - 0.5;
    float r = length(p);
    if (r > 0.5) discard;
    float soft = exp(-r * r * 9.0) * smoothstep(0.5, 0.18, r);
    gl_FragColor = vec4(clamp(vColor, 0.0, 1.15), clamp(soft * vAlpha * 0.80, 0.0, 0.78));
  }
`;

interface CosmicBackdropProps {
  introTimeRef: MutableRefObject<number>;
  quality?: ResolvedQuality;
}

export function CosmicBackdrop({ introTimeRef, quality = 'high' }: CosmicBackdropProps) {
  const starMatRef = useRef<THREE.ShaderMaterial>(null);
  const snowMatRef = useRef<THREE.ShaderMaterial>(null);
  const profile = QUALITY_PROFILES[quality];
  const milkyStars = profile.milkyStars;
  const skyStars = profile.skyStars;
  const snowCount = profile.snow;

  const { positions, colors, sizes, phases } = useMemo(() => {
    const rand = createSeededRandom(20251225);
    const total = milkyStars + skyStars;

    const positions = new Float32Array(total * 3);
    const colors = new Float32Array(total * 3);
    const sizes = new Float32Array(total);
    const phases = new Float32Array(total);

    const palette = [
      new THREE.Color('#fff4dc'),
      new THREE.Color('#d2e2ff'),
      new THREE.Color('#ffffff'),
      new THREE.Color('#ffe0a8'),
      new THREE.Color('#bcd4ff'),
    ];

    for (let i = 0; i < milkyStars; i++) {
      const u = (rand() - 0.5) * 2.0;
      const az = u * 1.48;
      const wingY = Math.pow(Math.abs(az), 1.45) * 0.26 - 0.06 + Math.sin(az * 2.1) * 0.05;
      const spread = (rand() + rand() - 1.0) * 0.14;
      const dy = Math.max(-0.92, Math.min(0.92, wingY + spread));
      const horiz = Math.sqrt(Math.max(0.01, 1 - dy * dy));
      const r = 122 + rand() * 44;

      positions[i * 3] = r * horiz * Math.sin(az);
      positions[i * 3 + 1] = r * dy;
      positions[i * 3 + 2] = -r * horiz * Math.cos(az);

      const c = palette[Math.floor(rand() * palette.length)];
      const b = 0.42 + rand() * 0.70;
      colors[i * 3] = c.r * b;
      colors[i * 3 + 1] = c.g * b;
      colors[i * 3 + 2] = c.b * b;
      sizes[i] = 0.65 + Math.pow(rand(), 3.2) * 2.45;
      phases[i] = rand() * Math.PI * 2;
    }

    for (let j = 0; j < skyStars; j++) {
      const i = milkyStars + j;
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const horiz = Math.sqrt(Math.max(0, 1 - u * u));
      const r = 115 + rand() * 60;

      positions[i * 3] = r * horiz * Math.cos(phi);
      positions[i * 3 + 1] = r * u;
      positions[i * 3 + 2] = r * horiz * Math.sin(phi);

      const c = palette[Math.floor(rand() * palette.length)];
      const b = 0.45 + rand() * 0.65;
      colors[i * 3] = c.r * b;
      colors[i * 3 + 1] = c.g * b;
      colors[i * 3 + 2] = c.b * b;
      sizes[i] = 0.7 + Math.pow(rand(), 3.4) * 2.3;
      phases[i] = rand() * Math.PI * 2;
    }

    return { positions, colors, sizes, phases };
  }, [milkyStars, skyStars]);

  // Drifting warm-winter snowflakes
  const snowData = useMemo(() => {
    const rand = createSeededRandom(12242026);
    const count = snowCount;
    const snowPos = new Float32Array(count * 3);
    const snowCols = new Float32Array(count * 3);
    const snowSpeeds = new Float32Array(count);
    const snowSizes = new Float32Array(count);
    const snowPhases = new Float32Array(count);

    const snowPalette = [
      new THREE.Color('#fffaf0'),
      new THREE.Color('#ffecc2'),
      new THREE.Color('#e8f3ff'),
    ];

    for (let i = 0; i < count; i++) {
      snowPos[i * 3] = (rand() - 0.5) * 76;
      snowPos[i * 3 + 1] = (rand() - 0.5) * 44;
      snowPos[i * 3 + 2] = -24 + rand() * 60;

      const c = snowPalette[Math.floor(rand() * snowPalette.length)];
      snowCols[i * 3] = c.r;
      snowCols[i * 3 + 1] = c.g;
      snowCols[i * 3 + 2] = c.b;

      snowSpeeds[i] = 1.1 + rand() * 1.5;
      snowSizes[i] = rand() < 0.18 ? 1.1 + rand() * 1.0 : 0.42 + rand() * 0.55;
      snowPhases[i] = rand();
    }
    return { snowPos, snowCols, snowSpeeds, snowSizes, snowPhases };
  }, [snowCount]);

  const starUniforms = useMemo(() => ({ uTime: { value: 0 }, uReveal: { value: 0 } }), []);
  const snowUniforms = useMemo(() => ({ uTime: { value: 0 }, uReveal: { value: 0 } }), []);

  useFrame((state) => {
    const metrics = computeIntroMetrics(introTimeRef.current);
    const t = state.clock.elapsedTime;
    if (starMatRef.current) {
      starMatRef.current.uniforms.uTime.value = t;
      starMatRef.current.uniforms.uReveal.value = metrics.skyReveal;
    }
    if (snowMatRef.current) {
      snowMatRef.current.uniforms.uTime.value = t;
      snowMatRef.current.uniforms.uReveal.value = metrics.skyReveal;
    }
  });

  return (
    <group>
      <color attach="background" args={[TREE_CONFIG.colors.bg]} />
      {/* Crisp Pinpoint Stars in front of Video Scrim */}
      <points key={milkyStars + skyStars} frustumCulled={false} renderOrder={-8}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[colors, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[sizes, 1]} />
          <bufferAttribute attach="attributes-aPhase" args={[phases, 1]} />
        </bufferGeometry>
        <shaderMaterial
          ref={starMatRef}
          vertexShader={STARS_VERTEX}
          fragmentShader={STARS_FRAGMENT}
          uniforms={starUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
      {/* Drifting 3D Warm-Winter Snowflakes */}
      <points key={snowCount} frustumCulled={false} renderOrder={-7}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[snowData.snowPos, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[snowData.snowCols, 3]} />
          <bufferAttribute attach="attributes-aSpeed" args={[snowData.snowSpeeds, 1]} />
          <bufferAttribute attach="attributes-aSize" args={[snowData.snowSizes, 1]} />
          <bufferAttribute attach="attributes-aPhase" args={[snowData.snowPhases, 1]} />
        </bufferGeometry>
        <shaderMaterial
          ref={snowMatRef}
          vertexShader={SNOW_VERTEX}
          fragmentShader={SNOW_FRAGMENT}
          uniforms={snowUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
