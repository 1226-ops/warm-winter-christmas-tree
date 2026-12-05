import * as THREE from 'three';

export type TreeMode = 'INTRO' | 'FORMED' | 'CHAOS';
export type QualityPreset = 'auto' | 'smooth' | 'high';
export type ResolvedQuality = 'smooth' | 'high';

export const QUALITY_PROFILES = {
  high: {
    foliage: 82000,
    foliageSizeBoost: 1.0,
    milkyStars: 5200,
    skyStars: 3800,
    snow: 1400,
    dpr: [1, 2] as [number, number],
  },
  smooth: {
    foliage: 34000,
    foliageSizeBoost: 1.28,
    milkyStars: 2400,
    skyStars: 1800,
    snow: 650,
    dpr: [1, 1.5] as [number, number],
  },
} as const;

export function detectIsMobileDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|MicroMessenger/i.test(navigator.userAgent);
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  return uaMobile || (coarse && window.innerWidth <= 1024) || window.innerWidth <= 640;
}

export const TREE_CONFIG = {
  tree: {
    height: 23,
    radius: 9.8,
    yOffset: -1.4,
    tiers: 11.0,
  },
  counts: {
    foliage: 82000, // Full lush 11-tier pure-particle frosted spruce + inner sapphire-gold volume + stardust streams
    flares: 380,    // Multi-scale photographic diamond optical cross-flares
    ornaments: 24,  // Curated floating Polaroid photos + live character videos
    elements: 54,   // Delicate champagne-gold micro-pearls & tiny crystal drops
    lights: 680,    // Pinpoint starlight micro-glints
  },
  colors: {
    bg: '#09132b',
    silverCore: '#2c488a',
    silverBright: '#eef5ff',
    frostSilver: '#eef5ff',
    diamondWhite: '#ffffff',
    champagneGold: '#ffe3a1',
    warmAmber: '#ffba5c',
    festiveRed: '#d93248',
    twilightBlue: '#3b65bf',
    iceSapphire: '#5ea8ff',
    lavenderViolet: '#b48cff',
    roseSpark: '#f49ac8',
    roseGold: '#f7b2c4',
    emeraldGlint: '#5ce8d4',
    lights: ['#fff8e6', '#ffe099', '#ffd16e', '#ffffff', '#ff9e8a', '#bae6fd', '#f9d5a7'],
    borders: ['#fffcf5', '#f8f5ff', '#fff8e8', '#f2f7ff'],
    giftColors: ['#d62839', '#ffd479', '#fff4df', '#e898a8', '#2a7a56', '#f4b95a'],
  },
  // Smooth 14.2s cinematic flow:
  // 0.0-1.8s: Serene origin starlight point in obsidian space
  // 1.8-4.5s: Galactic spiral disk & razor-fine luminous rings unfold
  // 4.5-10.2s: Helical streamline ascension weaves 11-tier frosted spruce & silk auroras
  // 10.2-11.8s: Crystal Glass Galaxy Orb ignites at summit with anamorphic sunburst
  // 11.8-14.2s: Uninterrupted pull-back reveal into hero framing & curated gallery unfurl
  intro: {
    originEnd: 1.8,
    diskRotateEnd: 4.5,
    upwardGrowEnd: 10.2,
    orbBloomEnd: 11.8,
    totalDuration: 14.2,
  },
  camera: {
    heroPos: new THREE.Vector3(0, 1.2, 47),
    heroTarget: new THREE.Vector3(0, -0.4, 0),
    fov: 44,
  },
} as const;

export function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function getTreeEnvelopeRadius(normY: number, theta?: number): number {
  const { radius, tiers } = TREE_CONFIG.tree;
  const clamped = clamp01(normY);
  const baseCone = radius * (Math.pow(1 - clamped, 0.88) + 0.12 * Math.pow(1 - clamped, 3.2));

  const tierPos = clamped * tiers;
  const tierFrac = tierPos - Math.floor(tierPos);
  const fringe = Math.pow(1 - tierFrac, 1.45);
  const tierFlare = 1 + (0.36 * fringe - 0.14) * (1 - clamped * 0.35);

  let branchLobe = 1.0;
  if (theta !== undefined) {
    const branchCount = 6 + Math.floor((1 - clamped) * 7);
    const wave = Math.sin(theta * branchCount + Math.floor(tierPos) * 1.72);
    branchLobe = 1 + 0.13 * wave * (0.4 + 0.6 * fringe) * (1 - clamped * 0.3);
  }

  return Math.max(clamped > 0.98 ? 0.06 : 0.08, baseCone * tierFlare * branchLobe);
}

export interface IntroTimelineMetrics {
  t: number;
  originCharge: number;
  diskExpand: number;
  upwardGrow: number;
  orbIgnite: number;
  galleryUnfurl: number;
  skyReveal: number;
  isDone: boolean;
}

export function computeIntroMetrics(elapsed: number): IntroTimelineMetrics {
  const { originEnd, diskRotateEnd, upwardGrowEnd, totalDuration } = TREE_CONFIG.intro;
  const t = Math.max(0, elapsed);

  const originCharge = smoothstep(0.0, originEnd, t);
  const diskRaw = clamp01((t - originEnd) / (diskRotateEnd - originEnd));
  const diskExpand = 1 - Math.pow(1 - diskRaw, 2.5);
  const upwardGrow = smootherstep(diskRotateEnd - 0.2, upwardGrowEnd, t);
  const orbIgnite = smootherstep(upwardGrowEnd - 0.45, upwardGrowEnd + 0.95, t);
  const galleryUnfurl = smootherstep(diskRotateEnd, upwardGrowEnd, t);
  const skyReveal = smoothstep(originEnd - 0.1, originEnd + 1.6, t);

  return {
    t,
    originCharge,
    diskExpand,
    upwardGrow,
    orbIgnite,
    galleryUnfurl,
    skyReveal,
    isDone: t >= totalDuration,
  };
}
