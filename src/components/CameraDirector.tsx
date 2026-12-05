import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  TREE_CONFIG,
  smoothstep,
  type TreeMode,
} from '../config/treeConfig';

interface CameraDirectorProps {
  mode: TreeMode;
  introTimeRef: MutableRefObject<number>;
  freezeIntro: boolean;
  pauseAutoRotate?: boolean;
  rotationSpeed: number;
  pitchSpeed: number;
  onIntroComplete: () => void;
}

const tmpPos = new THREE.Vector3();
const tmpTarget = new THREE.Vector3();

const KNOT_TIMES = [0.0, 1.8, 4.5, 7.2, 9.6, 11.4, 13.0, TREE_CONFIG.intro.totalDuration] as const;

const POS_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0.0, -10.4, 21.5),
    new THREE.Vector3(3.8, -9.2, 23.2),
    new THREE.Vector3(15.5, -3.2, 29.5),
    new THREE.Vector3(18.5, 2.4, 27.5),
    new THREE.Vector3(10.8, 8.2, 23.0),
    new THREE.Vector3(2.8, 10.6, 21.8),
    new THREE.Vector3(0.5, 4.4, 36.5),
    TREE_CONFIG.camera.heroPos.clone(),
  ],
  false,
  'centripetal'
);

const TARGET_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0.0, -11.4, 0.0),
    new THREE.Vector3(0.0, -11.2, 0.0),
    new THREE.Vector3(0.0, -9.2, 0.0),
    new THREE.Vector3(0.0, -3.2, 0.0),
    new THREE.Vector3(0.0, 4.2, 0.0),
    new THREE.Vector3(0.0, 8.2, 0.0),
    new THREE.Vector3(0.0, 1.6, 0.0),
    TREE_CONFIG.camera.heroTarget.clone(),
  ],
  false,
  'centripetal'
);

// Monotone C1 spline mapping KNOT_TIMES[i] -> i / (n - 1) with gentle start/end rest
const KNOT_TANGENTS = (() => {
  const n = KNOT_TIMES.length;
  const du = 1 / (n - 1);
  const slopes = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    slopes[i] = du / (KNOT_TIMES[i + 1] - KNOT_TIMES[i]);
  }
  const m = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    m[i] = (2 * slopes[i - 1] * slopes[i]) / (slopes[i - 1] + slopes[i]);
  }
  return m;
})();

function mapTimeToSplineU(t: number): number {
  const n = KNOT_TIMES.length;
  if (t <= 0) return 0;
  if (t >= KNOT_TIMES[n - 1]) return 1;

  let i = 0;
  while (i < n - 2 && t >= KNOT_TIMES[i + 1]) {
    i++;
  }
  const h = KNOT_TIMES[i + 1] - KNOT_TIMES[i];
  const s = (t - KNOT_TIMES[i]) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  const du = 1 / (n - 1);
  const u0 = i * du;

  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;

  return Math.max(0, Math.min(1, u0 * (h00 + h01) + du * h01 + h * (h10 * KNOT_TANGENTS[i] + h11 * KNOT_TANGENTS[i + 1])));
}

function sampleIntroCamera(t: number, outPos: THREE.Vector3, outTarget: THREE.Vector3): void {
  if (t >= TREE_CONFIG.intro.totalDuration) {
    outPos.copy(TREE_CONFIG.camera.heroPos);
    outTarget.copy(TREE_CONFIG.camera.heroTarget);
    return;
  }
  const u = mapTimeToSplineU(t);
  POS_CURVE.getPoint(u, outPos);
  TARGET_CURVE.getPoint(u, outTarget);
}

export function CameraDirector({
  mode,
  introTimeRef,
  freezeIntro,
  pauseAutoRotate = false,
  rotationSpeed,
  pitchSpeed,
  onIntroComplete,
}: CameraDirectorProps) {
  const { camera, size } = useThree();
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const completedRef = useRef(false);
  const formedElapsedRef = useRef(0);
  const aspect = size.width / Math.max(1, size.height);
  const portraitScale = aspect < 0.88 ? Math.min(1.88, 0.90 / Math.max(0.40, aspect)) : 1.0;
  const appliedScaleRef = useRef<number | null>(null);

  useEffect(() => {
    if (mode === 'INTRO') {
      completedRef.current = false;
      formedElapsedRef.current = 0;
      appliedScaleRef.current = portraitScale;
      return;
    }
    if (appliedScaleRef.current === null || Math.abs(appliedScaleRef.current - portraitScale) > 0.01) {
      tmpPos
        .copy(TREE_CONFIG.camera.heroPos)
        .sub(TREE_CONFIG.camera.heroTarget)
        .multiplyScalar(portraitScale)
        .add(TREE_CONFIG.camera.heroTarget);
      camera.position.copy(tmpPos);
      camera.lookAt(TREE_CONFIG.camera.heroTarget);
      appliedScaleRef.current = portraitScale;
    }
    if (controlsRef.current) {
      controlsRef.current.target.copy(TREE_CONFIG.camera.heroTarget);
      controlsRef.current.update();
    }
  }, [mode, portraitScale, camera]);

  useFrame((_, delta) => {
    const clampedDelta = Math.min(delta, 0.05);

    if (mode === 'INTRO') {
      formedElapsedRef.current = 0;
      if (!freezeIntro) {
        introTimeRef.current += clampedDelta;
      }
      const t = introTimeRef.current;

      sampleIntroCamera(t, tmpPos, tmpTarget);
      if (portraitScale > 1.001) {
        const u = mapTimeToSplineU(t);
        const introZoom = THREE.MathUtils.lerp(
          1 + (portraitScale - 1) * 0.65,
          portraitScale,
          smoothstep(0.65, 1.0, u)
        );
        tmpPos.sub(tmpTarget).multiplyScalar(introZoom).add(tmpTarget);
      }
      camera.position.copy(tmpPos);
      camera.lookAt(tmpTarget);

      if (controlsRef.current) {
        controlsRef.current.target.copy(tmpTarget);
      }

      if (t >= TREE_CONFIG.intro.totalDuration && !completedRef.current) {
        completedRef.current = true;
        tmpPos
          .copy(TREE_CONFIG.camera.heroPos)
          .sub(TREE_CONFIG.camera.heroTarget)
          .multiplyScalar(portraitScale)
          .add(TREE_CONFIG.camera.heroTarget);
        camera.position.copy(tmpPos);
        camera.lookAt(TREE_CONFIG.camera.heroTarget);
        appliedScaleRef.current = portraitScale;
        if (controlsRef.current) {
          controlsRef.current.target.copy(TREE_CONFIG.camera.heroTarget);
          controlsRef.current.autoRotateSpeed = 0;
          controlsRef.current.update();
        }
        onIntroComplete();
      }
      return;
    }

    if (introTimeRef.current < TREE_CONFIG.intro.totalDuration + 3.0) {
      introTimeRef.current += clampedDelta;
    }
    if (mode === 'FORMED') {
      formedElapsedRef.current += clampedDelta;
    }

    const ctrl = controlsRef.current;
    if (ctrl) {
      ctrl.autoRotateSpeed = smoothstep(0.0, 2.2, formedElapsedRef.current) * 0.24;
      if (Math.abs(rotationSpeed) > 0.0005) {
        ctrl.setAzimuthalAngle(ctrl.getAzimuthalAngle() + rotationSpeed);
      }
      if (Math.abs(pitchSpeed) > 0.0005) {
        const nextPolar = THREE.MathUtils.clamp(
          ctrl.getPolarAngle() + pitchSpeed,
          0.35,
          Math.PI / 1.75
        );
        ctrl.setPolarAngle(nextPolar);
      }
      ctrl.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enabled={mode !== 'INTRO'}
      enablePan={false}
      enableZoom
      enableDamping
      dampingFactor={0.06}
      minDistance={22 * portraitScale}
      maxDistance={98 * portraitScale}
      autoRotate={mode === 'FORMED' && !pauseAutoRotate && Math.abs(rotationSpeed) < 0.001}
      autoRotateSpeed={0}
      maxPolarAngle={Math.PI / 1.7}
      minPolarAngle={0.28}
    />
  );
}
