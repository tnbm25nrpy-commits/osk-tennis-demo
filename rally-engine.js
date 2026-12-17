/**
 * OSK Tennis â€” Real-Time Overhead Photorealistic-Lit Rally Physics Engine
 * Features:
 * - Photographic golden-hour shaded overhead players (articulated anatomy, clothing creases,
 *   head-on-shoulder occlusion, ponytails/caps, grounded foot AO, feathered afternoon shadows)
 * - True 3D parabolic ball physics with bounce-point shadow convergence & terracotta clay dust
 * - Click-to-Launch transition: clicking a court queues the very next player impact to launch
 *   a spinning, felt-textured tennis ball straight into the overhead lens until it fills the
 *   entire court screen and transports the visitor into the booking view.
 */

(function () {
  const canvas = document.getElementById('court-rally-canvas');
  const launchCanvas = document.getElementById('court-launch-canvas');
  const stageEl = document.getElementById('court-stage');
  if (!canvas) return;

  let ctx = canvas.getContext('2d', { alpha: true });
  const lctx = launchCanvas ? launchCanvas.getContext('2d', { alpha: true }) : ctx;
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = false;
  let prefersReducedMotion = reducedMotionQuery.matches;

  // Exact normalized court geometry matching courts-empty.jpg (16:9)
  const COURTS = [
    {
      id: 1,
      mode: 'doubles',
      xLeft: 0.217,
      xRight: 0.445,
      yTop: 0.138,
      yBottom: 0.854,
      yNet: 0.496,
    },
    {
      id: 2,
      mode: 'singles',
      xLeft: 0.556,
      xRight: 0.785,
      yTop: 0.138,
      yBottom: 0.854,
      yNet: 0.496,
    },
  ];

  // Exact late-afternoon sunlight vector matching the real net & tree shadows
  const SUN_X = 0.60;
  const SUN_Y = 0.86;
  const PLAYER_SCALE = 1.42;   // Matches true photographic player scale in drone plate
  const CAM_Z_TO_Y = 0.21;     // ~78° overhead drone camera foreshortening
  const SHADOW_Z_SCALE = 1.28; // Matches real net-post & player shadow lengths
  // Player feet envelope (court u/v): keeps every player inside the visible stage, clear of the dark .court-stage__fade edges
  const PLAYER_MAX_U = 1.16;
  const PLAYER_MAX_V = 1.12;
  // Deepest ground-stroke contact behind the baseline (receiver stands ~0.05 further back => PLAYER_MAX_V)
  const STRIKE_MAX_V = PLAYER_MAX_V - 0.05;

  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const rand = (min, max) => min + Math.random() * (max - min);

  // =========================================================================
  // PHOTO-INTEGRATION HELPERS (WARM FILM GRAIN, 0.5px OPTICAL SOFTNESS &
  // TREE-SHADOW LUMINANCE MASK DERIVED FROM courts-empty.webp)
  // =========================================================================
  const playerLayer = document.createElement('canvas');
  const playerLayerCtx = playerLayer.getContext('2d', { alpha: true });

  const GRAIN_TILE_SIZE = 96;
  const grainTileCanvas = (function createPhotoGrainTile() {
    const c = document.createElement('canvas');
    c.width = GRAIN_TILE_SIZE;
    c.height = GRAIN_TILE_SIZE;
    const gctx = c.getContext('2d');
    const img = gctx.createImageData(GRAIN_TILE_SIZE, GRAIN_TILE_SIZE);
    const d = img.data;
    // Deterministic warm monochrome film grain (no frame-to-frame shimmer)
    let seed = 0x51a7c3d9;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < d.length; i += 4) {
      // Triangular noise centered around 128 for organic photographic grain
      const n = (nextRand() + nextRand() - 1) * 86;
      const luma = 128 + n;
      d[i] = clamp(Math.round(luma + 8), 0, 255);
      d[i + 1] = clamp(Math.round(luma + 2), 0, 255);
      d[i + 2] = clamp(Math.round(luma - 10), 0, 255);
      d[i + 3] = 255;
    }
    gctx.putImageData(img, 0, 0);
    return c;
  })();

  const grainPatternCache = new WeakMap();

  // Optional `rect` ({x, y, w, h} in the context's user space) limits the fill to a sub-rectangle.
  // The pattern origin stays at canvas 0,0 so the grain alignment is identical to a full fill.
  function applyPhotoGrainToCanvas(targetCtx, w, h, alpha = 0.105, rect = null) {
    if (!targetCtx || w <= 0 || h <= 0 || alpha <= 0) return;
    let pattern = grainPatternCache.get(targetCtx);
    if (!pattern) {
      pattern = targetCtx.createPattern(grainTileCanvas, 'repeat');
      if (pattern) grainPatternCache.set(targetCtx, pattern);
    }
    if (!pattern) return;
    targetCtx.save();
    targetCtx.globalCompositeOperation = 'source-atop';
    targetCtx.globalAlpha = alpha;
    targetCtx.fillStyle = pattern;
    if (rect) targetCtx.fillRect(rect.x, rect.y, rect.w, rect.h);
    else targetCtx.fillRect(0, 0, w, h);
    targetCtx.restore();
  }

  // Optional `rect` ({x, y, w, h} in user space of the w x h area) composites only that part of the layer.
  function compositePhotoLayer(destCtx, srcCanvas, w, h, blurPx = 0.5, rect = null) {
    if (!destCtx || !srcCanvas || w <= 0 || h <= 0) return;
    destCtx.save();
    if ('filter' in destCtx && blurPx > 0) {
      destCtx.filter = `blur(${blurPx}px)`;
    }
    if (rect) {
      const kx = srcCanvas.width / w;
      const ky = srcCanvas.height / h;
      const sx0 = Math.max(0, Math.floor(rect.x * kx));
      const sy0 = Math.max(0, Math.floor(rect.y * ky));
      const sx1 = Math.min(srcCanvas.width, Math.ceil((rect.x + rect.w) * kx));
      const sy1 = Math.min(srcCanvas.height, Math.ceil((rect.y + rect.h) * ky));
      if (sx1 > sx0 && sy1 > sy0) {
        destCtx.drawImage(srcCanvas, sx0, sy0, sx1 - sx0, sy1 - sy0, sx0 / kx, sy0 / ky, (sx1 - sx0) / kx, (sy1 - sy0) / ky);
      }
    } else {
      destCtx.drawImage(srcCanvas, 0, 0, w, h);
    }
    if ('filter' in destCtx) {
      destCtx.filter = 'none';
    }
    destCtx.restore();
  }

  // Tree-shadow sunlight mask (0 = deep tree shade, 1 = direct golden-hour sun)
  const SUN_MASK_W = 172;
  const SUN_MASK_H = 96;

  function boxBlurGrid(src, w, h, radius) {
    const tmp = new Float32Array(w * h);
    const dst = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let cnt = 0;
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(w - 1, x + radius);
        for (let k = x0; k <= x1; k++) {
          sum += src[row + k];
          cnt++;
        }
        tmp[row + x] = sum / cnt;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let cnt = 0;
        const y0 = Math.max(0, y - radius);
        const y1 = Math.min(h - 1, y + radius);
        for (let k = y0; k <= y1; k++) {
          sum += tmp[k * w + x];
          cnt++;
        }
        dst[y * w + x] = sum / cnt;
      }
    }
    return dst;
  }

  function buildAnalyticalSunMask(w, h) {
    const raw = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const ny = y / (h - 1);
      for (let x = 0; x < w; x++) {
        const nx = x / (w - 1);
        let sun = 1.0;

        // Diagonal pine-branch notches aligned with late-afternoon sun direction
        const diag = nx * 0.86 - ny * 0.60;
        const branchWave =
          0.036 * Math.sin(diag * 38.0 + 0.4) +
          0.022 * Math.sin(diag * 79.0 + 1.9);

        // 1. Top shaded canopy edge across both courts (ny < ~0.22)
        const topDepth =
          0.165 +
          branchWave +
          (nx < 0.36 ? 0.085 * smoothstep(0.36, 0.20, nx) : 0) +
          (nx > 0.39 && nx < 0.51 ? 0.065 * smoothstep(0.39, 0.48, nx) : 0) +
          (nx > 0.50 && nx < 0.60 ? 0.070 * smoothstep(0.60, 0.52, nx) : 0);
        sun *= smoothstep(topDepth - 0.04, topDepth + 0.055, ny);

        // 2. Left side & lower-left pine shadow on Court 1 (nx < ~0.26)
        const leftDepth =
          0.215 +
          0.024 * Math.sin(ny * 26.0 + 0.8) +
          0.075 * smoothstep(0.68, 0.94, ny);
        sun *= smoothstep(leftDepth - 0.045, leftDepth + 0.045, nx);

        // 3. Center fence shadow strip along nx ≈ 0.50–0.56
        const fenceCenter = 0.522;
        const fenceDist = Math.abs(nx - fenceCenter);
        const fenceShade = 1.0 - 0.72 * (1.0 - smoothstep(0.012, 0.042, fenceDist));
        sun *= fenceShade;

        // 4. Top-right pine canopy shadow on Court 2 (nx > 0.70 && ny < 0.26)
        const trDiag = (nx - 0.70) * 0.75 + (0.28 - ny) * 0.95;
        if (nx > 0.66 && ny < 0.34) {
          sun *= 1.0 - 0.88 * smoothstep(0.01, 0.14, trDiag);
        }

        // 5. Bottom dark vignette edge (ny > 0.90)
        sun *= smoothstep(0.97, 0.88, ny);

        raw[y * w + x] = clamp(sun, 0, 1);
      }
    }
    return boxBlurGrid(boxBlurGrid(raw, w, h, 2), w, h, 2);
  }

  function buildSunMaskFromImage(img) {
    try {
      const off = document.createElement('canvas');
      off.width = SUN_MASK_W;
      off.height = SUN_MASK_H;
      const mctx = off.getContext('2d', { willReadFrequently: true });
      mctx.drawImage(img, 0, 0, SUN_MASK_W, SUN_MASK_H);
      const data = mctx.getImageData(0, 0, SUN_MASK_W, SUN_MASK_H).data;
      const total = SUN_MASK_W * SUN_MASK_H;
      const warmLuma = new Float32Array(total);
      const isLine = new Uint8Array(total);

      for (let i = 0; i < total; i++) {
        const idx = i * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC > 1 ? (maxC - minC) / maxC : 0;
        const luma = r * 0.6 + g * 0.3 + b * 0.1;
        warmLuma[i] = luma;
        // Detect desaturated high-luma court lines / net tape so they never cause false sun spikes
        if ((sat < 0.34 && luma > 88) || (r - b < 34 && luma > 102)) {
          isLine[i] = 1;
        }
      }

      // Suppress line pixels by replacing them with local non-line clay neighbor average
      const cleaned = new Float32Array(warmLuma);
      for (let y = 0; y < SUN_MASK_H; y++) {
        for (let x = 0; x < SUN_MASK_W; x++) {
          const i = y * SUN_MASK_W + x;
          if (!isLine[i]) continue;
          let sum = 0;
          let cnt = 0;
          const y0 = Math.max(0, y - 2);
          const y1 = Math.min(SUN_MASK_H - 1, y + 2);
          const x0 = Math.max(0, x - 2);
          const x1 = Math.min(SUN_MASK_W - 1, x + 2);
          for (let yy = y0; yy <= y1; yy++) {
            const row = yy * SUN_MASK_W;
            for (let xx = x0; xx <= x1; xx++) {
              const ni = row + xx;
              if (!isLine[ni]) {
                sum += warmLuma[ni];
                cnt++;
              }
            }
          }
          if (cnt > 0) cleaned[i] = sum / cnt;
        }
      }

      // 2-pass box blur (radius 2) for smooth penumbra transitions
      const blurred = boxBlurGrid(boxBlurGrid(cleaned, SUN_MASK_W, SUN_MASK_H, 2), SUN_MASK_W, SUN_MASK_H, 2);
      const mask = new Float32Array(total);
      for (let i = 0; i < total; i++) {
        // Shaded clay (~40-72) -> 0.0, sunlit clay (~100-135) -> 1.0
        mask[i] = smoothstep(66, 114, blurred[i]);
      }
      return mask;
    } catch (_err) {
      // file:// CORS SecurityError or tainted canvas -> keep analytical fallback
      return null;
    }
  }

  let sunMaskGrid = buildAnalyticalSunMask(SUN_MASK_W, SUN_MASK_H);

  (function initSunMask() {
    const trySample = (img) => {
      if (!img || !img.naturalWidth || !img.naturalHeight) return;
      const derived = buildSunMaskFromImage(img);
      if (derived) sunMaskGrid = derived;
    };
    const stillImg = document.querySelector('.court-stage__still');
    if (stillImg) {
      if (stillImg.complete && stillImg.naturalWidth > 0) {
        trySample(stillImg);
      } else {
        stillImg.addEventListener('load', () => trySample(stillImg), { once: true });
      }
      return;
    }
    const probe = new Image();
    probe.addEventListener('load', () => trySample(probe), { once: true });
    probe.src = './assets/courts-empty.webp';
  })();

  function sampleSunFactor(nx, ny) {
    if (!sunMaskGrid) return 1;
    const cx = clamp(nx, 0, 1) * (SUN_MASK_W - 1);
    const cy = clamp(ny, 0, 1) * (SUN_MASK_H - 1);
    const x0 = Math.floor(cx);
    const y0 = Math.floor(cy);
    const x1 = Math.min(SUN_MASK_W - 1, x0 + 1);
    const y1 = Math.min(SUN_MASK_H - 1, y0 + 1);
    const tx = cx - x0;
    const ty = cy - y0;
    const row0 = y0 * SUN_MASK_W;
    const row1 = y1 * SUN_MASK_W;
    const v00 = sunMaskGrid[row0 + x0];
    const v10 = sunMaskGrid[row0 + x1];
    const v01 = sunMaskGrid[row1 + x0];
    const v11 = sunMaskGrid[row1 + x1];
    const top = v00 + (v10 - v00) * tx;
    const bot = v01 + (v11 - v01) * tx;
    return clamp(top + (bot - top) * ty, 0, 1);
  }

  const hexRgbCache = new Map();
  function parseHexRgb(hex) {
    let rgb = hexRgbCache.get(hex);
    if (rgb) return rgb;
    const h = hex.charCodeAt(0) === 35 ? hex.slice(1) : hex;
    const n = parseInt(h, 16);
    rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    hexRgbCache.set(hex, rgb);
    return rgb;
  }

  function shadeHexForSun(hex, sunFactor, towardHex, towardStrength, mulR, mulG, mulB) {
    const shade = 1 - clamp(sunFactor, 0, 1);
    if (shade <= 0.01) return hex;
    let [r, g, b] = parseHexRgb(hex);
    if (towardHex && towardStrength > 0) {
      const [tr, tg, tb] = parseHexRgb(towardHex);
      const k = shade * towardStrength;
      r = lerp(r, tr, k);
      g = lerp(g, tg, k);
      b = lerp(b, tb, k);
    }
    const rr = Math.round(clamp(r * lerp(1, mulR, shade), 0, 255));
    const gg = Math.round(clamp(g * lerp(1, mulG, shade), 0, 255));
    const bb = Math.round(clamp(b * lerp(1, mulB, shade), 0, 255));
    return `rgb(${rr},${gg},${bb})`;
  }

  function getSunShadedPalette(p, sunFactor) {
    const sf = clamp(sunFactor === undefined ? 1 : sunFactor, 0, 1);
    const palKey = sf >= 0.99 ? 255 : Math.round(sf * 255);
    if (p._sunPalKey === palKey && p._sunPal) return p._sunPal;
    const baseSock = p.isGroundsman ? '#22252A' : '#E2D6C3';
    if (sf >= 0.99) {
      const fullSunPal = {
        shirtLit: p.shirtLit,
        shirtMid: p.shirtMid,
        shirtDark: p.shirtDark,
        poloCollar: p.poloCollar || null,
        poloTrim: p.poloTrim || null,
        shoulderPanel: p.shoulderPanel,
        cap: p.cap,
        shortsLit: p.shortsLit,
        shortsDark: p.shortsDark,
        shoeLit: p.shoeLit,
        shoeDark: p.shoeDark,
        shoeAccent: p.shoeAccent,
        skinLit: p.skinLit,
        skinMid: p.skinMid,
        skinDark: p.skinDark,
        hairLit: p.hairLit,
        hairMid: p.hairMid,
        hairDark: p.hairDark,
        wristband: p.wristband,
        racketFrame: p.racketFrame,
        racketAccent: p.racketAccent,
        sockColor: baseSock,
        gripColor: '#DDD0BC',
      };
      p._sunPalKey = palKey;
      p._sunPal = fullSunPal;
      return fullSunPal;
    }
    const lit = (c, mid) => shadeHexForSun(c, sf, mid, 0.48, 0.56, 0.59, 0.67);
    const mid = (c) => shadeHexForSun(c, sf, null, 0, 0.59, 0.62, 0.70);
    const dark = (c) => shadeHexForSun(c, sf, null, 0, 0.68, 0.71, 0.78);
    const shadedPal = {
      shirtLit: lit(p.shirtLit, p.shirtMid),
      shirtMid: mid(p.shirtMid),
      shirtDark: dark(p.shirtDark),
      poloCollar: p.poloCollar ? dark(p.poloCollar) : null,
      poloTrim: p.poloTrim ? lit(p.poloTrim, '#9A8E7B') : null,
      shoulderPanel: p.shoulderPanel
        ? {
            lit: lit(p.shoulderPanel.lit, p.shoulderPanel.mid || p.shoulderPanel.dark),
            mid: mid(p.shoulderPanel.mid || p.shoulderPanel.lit),
            dark: dark(p.shoulderPanel.dark),
          }
        : null,
      cap: p.cap
        ? {
            lit: lit(p.cap.lit, p.cap.mid),
            mid: mid(p.cap.mid),
            dark: dark(p.cap.dark),
            brim: mid(p.cap.brim || p.cap.dark),
          }
        : null,
      shortsLit: lit(p.shortsLit, p.shortsDark),
      shortsDark: dark(p.shortsDark),
      shoeLit: lit(p.shoeLit, p.shoeDark),
      shoeDark: dark(p.shoeDark),
      shoeAccent: mid(p.shoeAccent),
      skinLit: lit(p.skinLit, p.skinMid),
      skinMid: mid(p.skinMid),
      skinDark: dark(p.skinDark),
      hairLit: lit(p.hairLit, p.hairMid),
      hairMid: mid(p.hairMid),
      hairDark: dark(p.hairDark),
      wristband: p.wristband ? lit(p.wristband, '#B8AB98') : null,
      racketFrame: dark(p.racketFrame),
      racketAccent: mid(p.racketAccent),
      sockColor: p.isGroundsman ? dark(baseSock) : lit(baseSock, '#B8AB98'),
      gripColor: lit('#DDD0BC', '#B5A894'),
    };
    p._sunPalKey = palKey;
    p._sunPal = shadedPal;
    return shadedPal;
  }

  // =========================================================================
  // DISTINCT GOLDEN-HOUR CHARACTER ARCHETYPES
  // Warm, desaturated late-afternoon palette with capped whites (<= #E8DCCB),
  // varied proportions, handedness, two-handed backhand, and doubles cues.
  // =========================================================================
  const CHARACTER_PRESETS = {
    // Doubles Top Team (Blue base): Tall, narrow left-hander with warm cream cap (baseline)
    blueLeftyCap: {
      id: 'blueLeftyCap',
      label: 'Tall Narrow Left-Hander (Blue + Light Cap)',
      gender: 'male',
      handedness: -1,
      twoHandedBackhand: true,
      heightScale: 1.09,
      torsoScale: 0.96,
      legScale: 1.13,
      shoulderW: 5.7,
      waistW: 4.0,
      hipW: 4.1,
      sleeveStyle: 'short',
      bottomStyle: 'shorts',
      shirtLit: '#547AA3',
      shirtMid: '#395C84',
      shirtDark: '#1E3654',
      shoulderPanel: null,
      cap: {
        lit: '#E5D9C7',
        mid: '#D0C2AE',
        dark: '#A09380',
        brim: '#C8B9A3',
      },
      shortsLit: '#DDD0BC',
      shortsDark: '#AA9C88',
      shoeLit: '#E2D6C4',
      shoeDark: '#A59886',
      shoeAccent: '#395C84',
      skinLit: '#D9A781',
      skinMid: '#BE8964',
      skinDark: '#956445',
      hairLit: '#DABE7C',
      hairMid: '#B89652',
      hairDark: '#745626',
      hairSheen: 'rgba(232, 214, 172, 0.36)',
      hairStyle: 'short-textured',
      wristband: '#E2D6C4',
      racketFrame: '#242222',
      racketAccent: '#466D99',
    },
    // Doubles Top Team (Blue base): Compact, broad-shouldered right-hander with broad shoulder panel (net)
    blueCompactPanel: {
      id: 'blueCompactPanel',
      label: 'Compact Broad Partner (Blue + Shoulder Panel)',
      gender: 'male',
      handedness: 1,
      twoHandedBackhand: true,
      heightScale: 0.94,
      torsoScale: 1.04,
      legScale: 0.90,
      shoulderW: 7.3,
      waistW: 5.0,
      hipW: 4.9,
      sleeveStyle: 'short',
      bottomStyle: 'shorts',
      shirtLit: '#547AA3',
      shirtMid: '#395C84',
      shirtDark: '#1E3654',
      shoulderPanel: {
        lit: '#E4D8C5',
        mid: '#CEC0AC',
        dark: '#A09380',
      },
      cap: null,
      shortsLit: '#2C3039',
      shortsDark: '#181B22',
      shoeLit: '#E2D6C4',
      shoeDark: '#A59886',
      shoeAccent: '#466D99',
      skinLit: '#D39E79',
      skinMid: '#B6815D',
      skinDark: '#8E5E3F',
      hairLit: '#694933',
      hairMid: '#442C1D',
      hairDark: '#23160E',
      hairSheen: 'rgba(208, 172, 136, 0.28)',
      hairStyle: 'short-textured',
      wristband: '#E2D6C4',
      racketFrame: '#262324',
      racketAccent: '#C99542',
    },
    // Doubles Bottom Team (Green base): Tall athletic right-hander with warm cream cap (baseline)
    greenTallCap: {
      id: 'greenTallCap',
      label: 'Tall Right-Hander (Green + Light Cap)',
      gender: 'male',
      handedness: 1,
      twoHandedBackhand: true,
      heightScale: 1.06,
      torsoScale: 1.02,
      legScale: 1.09,
      shoulderW: 6.6,
      waistW: 4.5,
      hipW: 4.5,
      sleeveStyle: 'short',
      bottomStyle: 'shorts',
      shirtLit: '#5A996F',
      shirtMid: '#3B7250',
      shirtDark: '#1E452C',
      shoulderPanel: null,
      cap: {
        lit: '#E4D8C6',
        mid: '#CFC1AC',
        dark: '#9E917E',
        brim: '#C5B7A1',
      },
      shortsLit: '#383B40',
      shortsDark: '#1F2126',
      shoeLit: '#DFD3C1',
      shoeDark: '#A39684',
      shoeAccent: '#3B7250',
      skinLit: '#D7A47E',
      skinMid: '#BA8662',
      skinDark: '#926143',
      hairLit: '#6C4C35',
      hairMid: '#482F1F',
      hairDark: '#26180F',
      hairSheen: 'rgba(208, 172, 136, 0.26)',
      hairStyle: 'short-textured',
      wristband: null,
      racketFrame: '#252323',
      racketAccent: '#778F4A',
    },
    // Doubles Bottom Team (Green base): Compact left-hander with broad shoulder panel (net)
    greenCompactPanel: {
      id: 'greenCompactPanel',
      label: 'Compact Left-Hander (Green + Shoulder Panel)',
      gender: 'female',
      handedness: -1,
      twoHandedBackhand: true,
      heightScale: 0.93,
      torsoScale: 0.97,
      legScale: 0.92,
      shoulderW: 6.0,
      waistW: 4.0,
      hipW: 4.6,
      sleeveStyle: 'cap',
      bottomStyle: 'skirt',
      shirtLit: '#5A996F',
      shirtMid: '#3B7250',
      shirtDark: '#1E452C',
      shoulderPanel: {
        lit: '#E3D3A6',
        mid: '#CBB985',
        dark: '#9B8958',
      },
      cap: null,
      shortsLit: '#E3D7C5',
      shortsDark: '#B4A693',
      shoeLit: '#E3D7C5',
      shoeDark: '#A89B89',
      shoeAccent: '#346E4B',
      skinLit: '#DFAE89',
      skinMid: '#C4906B',
      skinDark: '#9D6C4C',
      hairLit: '#DFC584',
      hairMid: '#C09D57',
      hairDark: '#7D5E29',
      hairSheen: 'rgba(234, 218, 178, 0.40)',
      hairStyle: 'ponytail-wavy',
      tieColor: '#1E452C',
      wristband: '#E3D7C5',
      racketFrame: '#232222',
      racketAccent: '#468259',
    },
    // Singles Top: Tall, lean right-hander in warm terracotta-crimson
    blondeRed: {
      id: 'blondeRed',
      label: 'Tall Lean Woman (Red Shirt)',
      gender: 'female',
      handedness: 1,
      twoHandedBackhand: true,
      heightScale: 1.02,
      torsoScale: 0.97,
      legScale: 1.08,
      shoulderW: 5.5,
      waistW: 3.6,
      hipW: 4.3,
      sleeveStyle: 'cap',
      bottomStyle: 'skirt',
      shirtLit: '#C85B55',
      shirtMid: '#A13A39',
      shirtDark: '#631D20',
      shoulderPanel: null,
      cap: null,
      shortsLit: '#E3D7C4',
      shortsDark: '#B5A895',
      shoeLit: '#E4D8C6',
      shoeDark: '#ABA08E',
      shoeAccent: '#A64240',
      skinLit: '#DFAE89',
      skinMid: '#C4906B',
      skinDark: '#9D6C4C',
      hairLit: '#DFC584',
      hairMid: '#C09D57',
      hairDark: '#7D5E29',
      hairSheen: 'rgba(234, 218, 178, 0.40)',
      hairStyle: 'ponytail-wavy',
      tieColor: '#2E2626',
      wristband: '#E3D7C4',
      racketFrame: '#252324',
      racketAccent: '#B04A46',
    },
    // Singles Bottom: Compact athletic left-hander in dusty rose with navy shoulder panel
    redheadPink: {
      id: 'redheadPink',
      label: 'Compact Left-Hander (Pink Shirt)',
      gender: 'female',
      handedness: -1,
      twoHandedBackhand: true,
      heightScale: 0.94,
      torsoScale: 1.03,
      legScale: 0.92,
      shoulderW: 6.2,
      waistW: 4.0,
      hipW: 4.7,
      sleeveStyle: 'cap',
      bottomStyle: 'skirt',
      shirtLit: '#D67D92',
      shirtMid: '#B55972',
      shirtDark: '#743146',
      shoulderPanel: {
        lit: '#353E4E',
        mid: '#262E3C',
        dark: '#171C26',
      },
      cap: null,
      shortsLit: '#353E4E',
      shortsDark: '#1E2430',
      shoeLit: '#E4D8C7',
      shoeDark: '#A99E8D',
      shoeAccent: '#AD536C',
      skinLit: '#E2B89A',
      skinMid: '#C99877',
      skinDark: '#A27355',
      hairLit: '#CA6D3E',
      hairMid: '#9E4B26',
      hairDark: '#5F2612',
      hairSheen: 'rgba(234, 188, 144, 0.36)',
      hairStyle: 'ponytail-bouncy',
      tieColor: '#353E4E',
      wristband: '#E4D8C7',
      racketFrame: '#252324',
      racketAccent: '#B85E78',
    },
  };

  // Dedicated authentic Platzwart (groundsman) preset — never reuses tennis outfits
  const GROUNDSMAN_PRESET = {
    id: 'groundsman',
    label: 'OSK Platzwart',
    isGroundsman: true,
    gender: 'male',
    handedness: 1,
    twoHandedBackhand: false,
    heightScale: 1.03,
    torsoScale: 1.05,
    legScale: 1.0,
    shoulderW: 6.5,
    waistW: 4.8,
    hipW: 4.7,
    sleeveStyle: 'short',
    bottomStyle: 'trousers',
    // Muted warm-evening OSK club polo (#355d73 mid / #244152 shaded)
    shirtLit: '#48758E',
    shirtMid: '#355D73',
    shirtDark: '#244152',
    poloCollar: '#244152',
    poloTrim: '#C9BEA8',
    shoulderPanel: null,
    // Muted dark club cap (#293440, never bright white)
    cap: {
      lit: '#3A4858',
      mid: '#293440',
      dark: '#1A222B',
      brim: '#222C37',
    },
    // Long dark work trousers (#2b2e33 charcoal/navy work pants)
    shortsLit: '#363A40',
    shortsDark: '#1F2227',
    // Dusty dark work shoes/sneakers (#3c342e)
    shoeLit: '#4C423A',
    shoeDark: '#2B2520',
    shoeAccent: '#5E4F42',
    skinLit: '#D4A17B',
    skinMid: '#B8835F',
    skinDark: '#8F5E40',
    hairLit: '#6E523C',
    hairMid: '#4C3626',
    hairDark: '#2A1D14',
    hairSheen: 'rgba(205, 174, 142, 0.24)',
    hairStyle: 'short-textured',
    wristband: null,
    racketFrame: '#252323',
    racketAccent: '#355D73',
  };

  function courtToNorm(court, u, v) {
    const cx = (court.xLeft + court.xRight) * 0.5;
    const halfW = (court.xRight - court.xLeft) * 0.5;
    const halfH = (court.yBottom - court.yTop) * 0.5;
    return {
      nx: cx + u * halfW,
      ny: court.yNet + v * halfH,
    };
  }

  // Project a ball with the same camera lift as the 3D player pose. Its shadow
  // remains on the ground; only the visible ball/trail follows its altitude.
  function ballToNorm(court, u, v, z, w, h, scale = w / 1600) {
    const ground = courtToNorm(court, u, v);
    const liftNorm = (Math.max(0, z) * 24.5 * CAM_Z_TO_Y * PLAYER_SCALE * scale) / h;
    return { nx: ground.nx, ny: ground.ny - liftNorm };
  }

  function createPlayer(opts) {
    const preset = opts.preset || CHARACTER_PRESETS.blueLeftyCap;
    return {
      side: opts.side,
      role: opts.role,
      u: opts.u,
      v: opts.v,
      homeU: opts.u,
      homeV: opts.v,
      targetU: opts.u,
      targetV: opts.v,
      vx: 0,
      vy: 0,
      speed: opts.speed || 1.45,
      facing: opts.side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5,
      moveAngle: opts.side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5,
      stepPhase: rand(0, Math.PI * 2),
      idlePhase: rand(0, Math.PI * 2),
      strideBlend: 0,
      swingTimer: 0,
      swingDuration: 0.42,
      swingSide: preset.handedness || 1, // Anatomical side of ball (+1 right, -1 left)
      isVolleyStroke: opts.role === 'net',
      isServeSwing: false,
      prepAmount: 0,
      prepTurn: 0,
      prepSide: preset.handedness || 1,
      torsoTwist: 0,
      ponytailSwing: 0,
      ponytailVel: 0,
      // Footwork, recovery & stance states
      splitStepTimer: 0,
      splitStepDuration: 0.16,
      splitStepHop: 0,
      adjustStepBlend: 0,
      netStanceBlend: opts.role === 'net' ? 1 : 0,
      timeSinceHit: 99,
      ballTouches: 0,
      recoveryPending: false,
      recoveryTargetU: opts.u,
      recoveryTargetV: opts.v,
      // Clay sliding state (Rutschen auf Sand)
      slideTimer: 0,
      slideDuration: 0.34,
      slideIntensity: 0,
      slideDirX: 0,
      slideDirY: 0,
      slideVelU: 0,
      slideVelV: 0,
      slideDustAccum: 0,
      slideCooldown: 0,
      // Serve & point-end walk-back posture states
      servePose: null, // null | 'bounce' | 'toss' | 'trophy' | 'swing'
      servePoseT: 0,
      walkBackMode: false,
      // Character archetype styling & anatomy
      ...preset,
    };
  }

  function getServeFormation(sim) {
    const { court, players, serverIndex, serveSide } = sim;
    const isDoubles = court.mode === 'doubles';
    const server = players[serverIndex % players.length] || players[0];
    const sSide = server.side;
    const rSide = -sSide;
    const serverU = sSide * serveSide * (isDoubles ? 0.38 : 0.24);
    const serverV = sSide * 1.03;
    const serverSign = Math.sign(serverU || 1);

    const positions = new Map();
    let receiver = null;

    if (!isDoubles) {
      receiver = players.find((p) => p !== server) || players[0];
      positions.set(server, {
        u: serverU,
        v: serverV,
        homeU: 0,
        homeV: sSide * 0.96,
        role: 'singles',
      });
      positions.set(receiver, {
        u: -sSide * serveSide * 0.36,
        v: rSide * 1.02,
        homeU: 0,
        homeV: rSide * 0.96,
        role: 'singles',
      });
    } else {
      const serverPartner = players.find((p) => p.side === sSide && p !== server);
      const opponents = players.filter((p) => p.side === rSide);
      // Pick receiver consistently by serveSide so diagonal receiver is always opposite the server
      const recvIdx = serveSide > 0 ? 0 : 1;
      receiver = opponents[recvIdx] || opponents[0];
      const recvPartner = opponents.find((p) => p !== receiver);

      positions.set(server, {
        u: serverU,
        v: serverV,
        homeU: serverSign * 0.42,
        homeV: sSide * 0.95,
        role: 'baseline',
      });
      if (serverPartner) {
        positions.set(serverPartner, {
          u: -serverSign * 0.42,
          v: sSide * 0.35,
          homeU: -serverSign * 0.42,
          homeV: sSide * 0.35,
          role: 'net',
        });
      }
      if (receiver) {
        positions.set(receiver, {
          u: -serverSign * 0.48,
          v: rSide * 1.01,
          homeU: -serverSign * 0.44,
          homeV: rSide * 0.95,
          role: 'baseline',
        });
      }
      if (recvPartner) {
        positions.set(recvPartner, {
          u: serverSign * 0.42,
          v: rSide * 0.42,
          homeU: serverSign * 0.42,
          homeV: rSide * 0.36,
          role: 'net',
        });
      }
    }

    return { server, receiver, positions };
  }

  function setupPointPositions(sim, snap = false) {
    const { server, receiver, positions } = getServeFormation(sim);
    sim.players.forEach((p) => {
      const pos = positions.get(p);
      if (!pos) return;
      p.role = pos.role;
      p.homeU = pos.homeU;
      p.homeV = pos.homeV;
      p.targetU = pos.u;
      p.targetV = pos.v;
      p.recoveryPending = false;
      p.slideTimer = 0;
      p.slideIntensity = 0;
      p.splitStepTimer = 0;
      p.splitStepHop = 0;
      p.prepAmount = 0;
      p.prepTurn = 0;
      p.isServeSwing = false;
      p.servePose = null;
      if (snap) {
        p.u = pos.u;
        p.v = pos.v;
        p.vx = 0;
        p.vy = 0;
        p.strideBlend = 0;
        p.walkBackMode = false;
        p.facing = p.side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
        p.netStanceBlend = p.role === 'net' ? 1 : 0;
      }
    });
    if (snap && server) {
      const tossOffU = -(server.handedness || 1) * server.side * 0.05;
      sim.ball.u = server.u + tossOffU;
      sim.ball.v = server.v - server.side * 0.06;
      sim.ball.z = 0.92;
    }
    return { server, receiver };
  }

  function advancePointServer(sim) {
    sim.serveSide = -(sim.serveSide || 1);
    if (sim.court.mode === 'doubles') {
      // Alternate teams cleanly across all 4 players: Bottom-A -> Top-A -> Bottom-B -> Top-B
      const order = [2, 0, 3, 1];
      const idx = order.indexOf(sim.serverIndex);
      sim.serverIndex = order[(idx + 1 + order.length) % order.length];
    } else {
      sim.serverIndex = (sim.serverIndex + 1) % sim.players.length;
    }
  }

  function createCourtSim(court, initialDelay) {
    // Doubles (Court 1): Shared team jersey colors (Blue vs Green), paired with
    // distant-readable individual cues (bright cap vs broad shoulder panel),
    // contrasting body proportions, and mixed left/right handedness.
    // Singles (Court 2): Distinct silhouettes & handedness (Red vs Pink/Navy).
    const players =
      court.mode === 'doubles'
        ? [
            // Top team (Blue): Tall narrow left-hander with light cap at baseline,
            // compact broad right-hander with shoulder panel at the net
            createPlayer({
              side: -1,
              role: 'baseline',
              u: -0.44,
              v: -0.96,
              preset: CHARACTER_PRESETS.blueLeftyCap,
              speed: 1.50,
            }),
            createPlayer({
              side: -1,
              role: 'net',
              u: 0.44,
              v: -0.34,
              preset: CHARACTER_PRESETS.blueCompactPanel,
              speed: 1.34,
            }),
            // Bottom team (Green): Tall right-hander with light cap at baseline,
            // compact left-hander with shoulder panel at the net
            createPlayer({
              side: 1,
              role: 'baseline',
              u: -0.44,
              v: 0.96,
              preset: CHARACTER_PRESETS.greenTallCap,
              speed: 1.50,
            }),
            createPlayer({
              side: 1,
              role: 'net',
              u: 0.44,
              v: 0.35,
              preset: CHARACTER_PRESETS.greenCompactPanel,
              speed: 1.36,
            }),
          ]
        : [
            // Singles: Top (Tall lean right-hander) vs Bottom (Compact left-hander)
            createPlayer({
              side: -1,
              role: 'singles',
              u: 0.24,
              v: -0.98,
              preset: CHARACTER_PRESETS.blondeRed,
              speed: 1.66,
            }),
            createPlayer({
              side: 1,
              role: 'singles',
              u: -0.22,
              v: 0.98,
              preset: CHARACTER_PRESETS.redheadPink,
              speed: 1.66,
            }),
          ];

    const startWithServe = court.id === 2;
    const sim = {
      court,
      players,
      ball: { u: 0, v: 0, z: 0.95, exposure: 0 },
      shot: null,
      lastShot: null,
      dust: [],
      dustPuffs: [],
      scuffs: [],
      clock: initialDelay,
      lastHitter: players[court.mode === 'doubles' ? 2 : 1],
      pendingLaunch: null, // Queued when user clicks this court
      // Authentic tennis point lifecycle
      pointPhase: startWithServe ? 'serve_prep' : 'rally',
      pointPhaseTimer: 0,
      pointPhaseDuration: startWithServe ? 0.7 : 0,
      rallyShots: 0,
      targetRallyShots: court.id === 1 ? 4 : Math.floor(rand(4, 10)),
      serveSide: 1,
      serverIndex: court.mode === 'doubles' ? 2 : 1,
      serveToss: {
        active: false,
        t: 0,
        duration: 1.15,
        startU: 0,
        startV: 0,
        startZ: 1.0,
        peakZ: 3.1,
        strikeZ: 2.15,
        driftU: 0,
        driftV: 0,
      },
      deadBall: {
        active: false,
        u: 0,
        v: 0,
        z: 0,
        vu: 0,
        vv: 0,
        vz: 0,
        bounces: 0,
        settled: false,
      },
      hideBall: false,
    };

    if (startWithServe) {
      setupPointPositions(sim, true);
    } else {
      launchNextShot(sim, sim.lastHitter);
    }
    return sim;
  }

  // Global anime power-charge focus state (converging white rings + bullet-time before strike)
  let activeCharge = null;

  // Global sky-launch transition state (when the clicked court launches the ball into the lens)
  let activeLaunch = null;
  let focusZoom = 0;
  let focusShiftX = 0;
  let focusShiftY = 0;

  function setStageFocus(zoom, shiftX, shiftY) {
    if (!stageEl) return;
    focusZoom = zoom;
    focusShiftX = shiftX;
    focusShiftY = shiftY;
    stageEl.style.setProperty('--focus-zoom', zoom.toFixed(4));
    stageEl.style.setProperty('--focus-shift-x', `${shiftX.toFixed(3)}%`);
    stageEl.style.setProperty('--focus-shift-y', `${shiftY.toFixed(3)}%`);
  }

  function resetStageFocus() {
    if (!stageEl) return;
    focusZoom = 0;
    focusShiftX = 0;
    focusShiftY = 0;
    stageEl.style.setProperty('--focus-zoom', '0');
    stageEl.style.setProperty('--focus-shift-x', '0%');
    stageEl.style.setProperty('--focus-shift-y', '0%');
  }

  // Keep the world at 1x while the selected court's ball naturally reaches its top player,
  // then ease into a velocity-continuous deep slow-mo charge.
  const CHARGE_TRIGGER_WINDOW = 0.28;
  const CHARGE_SLOWMO_EXP = 1.8;
  const CHARGE_STRIKE_START = 0.78;
  const SWING_CONTACT_PROGRESS = 0.25;
  const SERVE_WHIP_WINDOW = 0.16;

  function estimateSimTimeToCharge(sim) {
    const shot = sim.shot;
    const livePhase = sim.pointPhase === 'rally' && shot && shot.receiver;
    if (!livePhase) {
      // ensureLiveShotForBookingLaunch feeds a normal bottom-to-top shot. Use its
      // midpoint flight estimate without mutating this court while comparing choices.
      const feedFlight = sim.court.mode === 'doubles' ? 0.42 : 0.46;
      const feedPost = sim.court.mode === 'doubles' ? 0 : 0.20;
      return Math.max(0, feedFlight + feedPost - CHARGE_TRIGGER_WINDOW);
    }
    const remCurrent = Math.max(0, shot.tFlight + shot.tPost - shot.elapsed);
    if (shot.receiver.side === -1) {
      return Math.max(0, remCurrent - CHARGE_TRIGGER_WINDOW);
    }
    // Bottom player is receiving: add the fast-tracked return flight before charge window
    const fastReturnPreCharge = sim.court.mode === 'doubles' ? 0.14 : 0.36;
    return remCurrent + fastReturnPreCharge;
  }

  function chooseBookingLaunchSim(clickedSim) {
    const estimates = sims.map((sim) => ({ sim, time: estimateSimTimeToCharge(sim) }));
    const best = estimates.reduce((a, b) => (b.time < a.time ? b : a));
    const clicked = estimates.find((entry) => entry.sim === clickedSim);
    // Avoid surprising flips for practically identical trajectories.
    return clicked && clicked.time <= best.time + 0.1 ? clicked.sim : best.sim;
  }

  function createPendingLaunch(sim, callbacks) {
    if (sim.shot?.receiver?.side === -1) {
      const target = fitLiveShotToStance(sim, sim.shot);
      sim.shot.receiver.targetU = target.u;
      sim.shot.receiver.targetV = target.v;
    }
    return {
      callbacks,
      elapsed: 0,
      zoom: 0,
      shiftX: 0,
      shiftY: 0,
      vigAlpha: 0,
      spotX: null,
      spotY: null,
      clickX: null,
      clickY: null,
    };
  }

  function getChargeTimeScale(chargeT, startSpeedup = 1) {
    return Math.max(0.05, startSpeedup * Math.pow(1 - clamp(chargeT, 0, 1), CHARGE_SLOWMO_EXP - 1));
  }

  // Torso twist the swing model settles on at SWING_CONTACT_PROGRESS (mirrors targetTwist in updateSim).
  // The stance solve and the pre-contact blend share it so the racket head is where the solve assumed.
  function getContactTorsoTwist(p) {
    const isForehand = (p.swingSide || 1) * (p.handedness || 1) > 0;
    const coilMag = p.isVolleyStroke ? 0.48 : isForehand ? 0.86 : 0.90;
    const finishMag = p.isVolleyStroke ? -0.28 : -0.58;
    const uncoil = 1 - Math.pow(1 - SWING_CONTACT_PROGRESS, 2.8);
    if (p.isServeSwing) return (p.handedness || 1) * lerp(0.90, -0.60, uncoil);
    return p.swingSide * lerp(coilMag, finishMag, uncoil);
  }

  function getLaunchContactTarget(sim, shot) {
    const player = shot.receiver;
    // Set the planted stance from the actual projected racket head at contact.
    // Court coordinates have different horizontal and vertical scales, so solve
    // this in the same 1600 × 900 reference space used by the renderer.
    const contactFacing = player.side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
    const contactPlayer = {
      ...player,
      facing: contactFacing,
      swingTimer: player.swingDuration * (1 - SWING_CONTACT_PROGRESS),
      torsoTwist: getContactTorsoTwist({ ...player, isServeSwing: false }),
      prepAmount: 0,
      prepTurn: 0,
      strideBlend: 0,
      splitStepHop: 0,
      slideIntensity: 0,
      servePose: null,
      isServeSwing: false,
      walkBackMode: false,
      pointReaction: null,
      pointReactionAge: 0,
    };
    const courtWidth = (sim.court.xRight - sim.court.xLeft) * 0.5 * 1600;
    const courtHeight = (sim.court.yBottom - sim.court.yTop) * 0.5 * 900;
    const ballLift = Math.max(0, shot.strikeZ || 0) * 24.5 * CAM_Z_TO_Y * PLAYER_SCALE;
    const solve = (netStanceBlend) => {
      const contactPose = computePlayerPose({ ...contactPlayer, netStanceBlend }, 0, 0, PLAYER_SCALE);
      const racketContact = contactPose.projCam(contactPose.racketHead);
      return {
        u: shot.strikeU - racketContact.x / courtWidth,
        v: shot.strikeV - (racketContact.y + ballLift) / courtHeight,
      };
    };
    // The racket sits differently in the net-ready posture (updateSim wantsNetStance), so solve for the posture
    // the player will actually be in at the stance: net role, or a singles player inside |v| < 0.60.
    const first = solve(player.netStanceBlend || 0);
    const wantsNet = player.role === 'net' || (sim.court.mode === 'singles' && Math.abs(first.v) < 0.60) ? 1 : 0;
    const solved = wantsNet === Math.round(player.netStanceBlend || 0) ? first : solve(wantsNet);
    return { u: solved.u, v: solved.v, facing: contactFacing };
  }

  // The solved stance stands ~1.2 m behind the strike point (racket reach), so a strike near the back
  // fence would need a stance outside the player envelope and the clamp would pull the racket off the
  // ball. Shift the strike inward instead so the solved stance always fits; returns that stance.
  function fitStrikeToStance(sim, receiver, strike, moveTime = Infinity) {
    let target = getLaunchContactTarget(sim, { receiver, strikeU: strike.u, strikeV: strike.v, strikeZ: strike.z });
    const cu = clamp(target.u, -PLAYER_MAX_U + 0.01, PLAYER_MAX_U - 0.01);
    const cv = clamp(target.v, -PLAYER_MAX_V + 0.01, PLAYER_MAX_V - 0.01);
    if (cu !== target.u || cv !== target.v) {
      strike.u += cu - target.u;
      strike.v += cv - target.v;
      target = { ...target, u: cu, v: cv };
    }
    // A ball the receiver cannot physically reach (sprint cap ~1.5 x speed over the time left) would leave the
    // racket short of it: pull the strike point toward the receiver by the unreachable part instead.
    const maxRun = receiver.speed * 1.5 * Math.max(0.05, moveTime);
    const gapU = target.u - receiver.u;
    const gapV = target.v - receiver.v;
    const gap = Math.hypot(gapU, gapV);
    if (gap > maxRun) {
      const k = maxRun / gap;
      const du = gapU * (1 - k);
      const dv = gapV * (1 - k);
      strike.u -= du;
      strike.v -= dv;
      target = { ...target, u: target.u - du, v: target.v - dv };
    }
    return target;
  }

  // Live-shot variant for the booking launch (winner made playable, charge start). Before the bounce a groundstroke's
  // ball path does not depend on the strike point, so it can still be pulled inward without moving the ball.
  function fitLiveShotToStance(sim, shot) {
    if (shot.bounced || shot.isVolley) return getLaunchContactTarget(sim, shot);
    const fit = { u: shot.strikeU, v: shot.strikeV, z: shot.strikeZ };
    const target = fitStrikeToStance(sim, shot.receiver, fit);
    shot.strikeU = fit.u;
    shot.strikeV = fit.v;
    return target;
  }

  function getServeContactPoint(sim, server) {
    const contactPlayer = {
      ...server,
      torsoTwist: getContactTorsoTwist({ ...server, isServeSwing: true }),
      swingTimer: server.swingDuration * (1 - SWING_CONTACT_PROGRESS),
      prepAmount: 0,
      prepTurn: 0,
      isServeSwing: true,
      servePose: 'swing',
      walkBackMode: false,
      pointReaction: null,
      pointReactionAge: 0,
    };
    const pose = computePlayerPose(contactPlayer, 0, 0, PLAYER_SCALE);
    const racket = pose.projCam(pose.racketHead);
    const courtWidth = (sim.court.xRight - sim.court.xLeft) * 0.5 * 1600;
    const courtHeight = (sim.court.yBottom - sim.court.yTop) * 0.5 * 900;
    const lift = (sim.serveToss?.strikeZ || 2.15) * 24.5 * CAM_Z_TO_Y * PLAYER_SCALE;
    return { u: server.u + racket.x / courtWidth, v: server.v + (racket.y + lift) / courtHeight };
  }

  function ensureLiveShotForBookingLaunch(sim) {
    // Immediately cancel any non-rally point phase so booking launch ALWAYS has a live shot
    sim.serveToss.active = false;
    sim.deadBall.active = false;
    sim.hideBall = false;
    sim.pointPhase = 'rally';
    sim.pointPhaseTimer = 0;

    sim.players.forEach((p) => {
      p.walkBackMode = false;
      p.pointReaction = null;
      p.pointReactionAge = 0;
      p.servePose = null;
      p.isServeSwing = false;
      p.slideTimer = 0;
      p.slideIntensity = 0;
      p.recoveryPending = false;
    });

    // If a live shot already exists and isn't expired, make sure it's playable (never a missed winner)
    if (sim.shot && sim.shot.receiver) {
      const rem = sim.shot.tFlight + sim.shot.tPost - sim.shot.elapsed;
      if (rem > 0.03) {
        if (sim.shot.isWinner) {
          sim.shot.isWinner = false;
          const r = sim.shot.receiver;
          const target = fitLiveShotToStance(sim, sim.shot);
          r.targetU = target.u;
          r.targetV = target.v;
        }
        return;
      }
    }

    // No live shot (serve_prep, serve_toss, point_end, point_pause, point_reset):
    // immediately feed a crisp live shot from a bottom player straight to a top (side === -1) player!
    const bottomPlayers = sim.players.filter((p) => p.side === 1);
    const topPlayers = sim.players.filter((p) => p.side === -1);
    const hitter = bottomPlayers.find((p) => p.role !== 'net') || bottomPlayers[0] || sim.players[0];
    const receiver =
      (sim.court.mode === 'doubles' && topPlayers.find((p) => p.role === 'net')) ||
      topPlayers[0] ||
      sim.players[0];

    const isVolley = sim.court.mode === 'doubles' && receiver.role === 'net';
    const startU = clamp(hitter.u, -0.78, 0.78);
    const startV = clamp(hitter.v - 0.05, 0.25, 1.05);
    const startZ = 0.96;

    let bounceU, bounceV, strikeU, strikeV, strikeZ, tFlight, tPost, peakZ;
    if (isVolley) {
      strikeU = bounceU = clamp(receiver.u + rand(-0.18, 0.18), -0.68, 0.68);
      strikeV = bounceV = -rand(0.30, 0.42);
      strikeZ = 1.24;
      tFlight = rand(0.38, 0.45);
      tPost = 0;
      peakZ = rand(1.48, 1.70);
    } else {
      bounceU = clamp(receiver.u + rand(-0.24, 0.24), -0.54, 0.54);
      bounceV = -rand(0.56, 0.72);
      tFlight = rand(0.42, 0.50);
      tPost = rand(0.18, 0.22);
      const dU = bounceU - startU;
      const dV = bounceV - startV;
      const postScale = (tPost / tFlight) * 0.60;
      strikeU = clamp(bounceU + dU * postScale, -0.72, 0.72);
      strikeV = clamp(bounceV + dV * postScale, -1.04, -0.68);
      strikeZ = 0.95;
      peakZ = rand(1.52, 1.85);
    }

    hitter.swingTimer = hitter.swingDuration * (1 - SWING_CONTACT_PROGRESS);
    hitter.prepAmount = 0;
    hitter.prepTurn = 0;
    hitter.timeSinceHit = 0;

    receiver.swingSide = (strikeU - receiver.u) * receiver.side >= 0 ? 1 : -1;
    receiver.isVolleyStroke = isVolley;
    receiver.splitStepTimer = 0;
    receiver.splitStepHop = 0;

    const feedFit = { u: strikeU, v: strikeV, z: strikeZ };
    const feedTarget = fitStrikeToStance(sim, receiver, feedFit, tFlight + tPost - 0.04);
    strikeU = feedFit.u;
    strikeV = feedFit.v;
    if (isVolley) {
      bounceU = strikeU;
      bounceV = strikeV;
    }

    sim.lastShot = sim.shot;
    sim.shot = {
      startU,
      startV,
      startZ,
      bounceU,
      bounceV,
      strikeU,
      strikeV,
      strikeZ,
      peakZ,
      tFlight,
      tPost,
      elapsed: 0,
      bounced: false,
      isVolley,
      isShortAttackable: false,
      isWinner: false,
      shotType: 'launchFeed',
      receiver,
    };

    receiver.targetU = feedTarget.u;
    receiver.targetV = feedTarget.v;
    sim.ball.u = startU;
    sim.ball.v = startV;
    sim.ball.z = startZ;
    sim.lastHitter = hitter;
  }

  function startPlayerCharge(sim, callbacks, pending = null) {
    const shot = sim.shot;
    if (!shot || !shot.receiver) {
      startBallLaunchTransition(sim, sim.lastHitter, callbacks);
      return;
    }

    const player = shot.receiver;
    player.swingTimer = 0;
    player.slideTimer = 0;
    player.slideIntensity = 0;
    player.servePose = null;
    player.isServeSwing = false;
    player.walkBackMode = false;
    const target = fitLiveShotToStance(sim, shot);
    const shotTotal = shot.tFlight + shot.tPost;
    const remaining = Math.max(0, shotTotal - shot.elapsed);
    const chargeDuration = clamp(remaining * CHARGE_SLOWMO_EXP, 0.34, 0.56);

    activeCharge = {
      sim,
      courtId: sim.court.id,
      player,
      callbacks,
      elapsed: 0,
      chargeDuration,
      hitstopDuration: 0.05,
      startZoom: pending ? pending.zoom : 0,
      startShiftX: pending ? pending.shiftX : 0,
      startShiftY: pending ? pending.shiftY : 0,
      startVigAlpha: pending ? pending.vigAlpha : 0,
      startSpotX: pending ? pending.spotX : null,
      startSpotY: pending ? pending.spotY : null,
      startShotElapsed: shot.elapsed,
      shotTotal,
      startPlayerU: player.u,
      startPlayerV: player.v,
      contactTargetU: target.u,
      contactTargetV: target.v,
      contactFacing: target.facing,
      hitstopTriggered: false,
    };
  }

  // Load original photographic OSK tennis ball + exact extracted stamp wordmark
  // (exact normalized stamp geometry in 1024x1024 ball: cx=0.51660, cy=0.50732, w=0.49609, h=0.26660)
  const STAMP_CX_NORM = 0.51660;
  const STAMP_CY_NORM = 0.50732;
  const STAMP_W_NORM = 0.49609;
  const STAMP_H_NORM = 0.26660;

  let oskBallSprite = null;
  let oskStampSprite = null;
  let spritesRequested = false;
  function loadSprites() {
    if (spritesRequested) return;
    spritesRequested = true;
    const ballImg = new Image();
    ballImg.src = './assets/osk-tennis-ball.webp';
    ballImg.onload = () => {
      oskBallSprite = ballImg;
    };

    const stampImg = new Image();
    stampImg.src = './assets/osk-stamp-wordmark.png';
    stampImg.onload = () => {
      oskStampSprite = stampImg;
    };
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function emitHit(sim, kind) {
    stageEl?.dispatchEvent(new CustomEvent('osk-hit', { detail: { courtId: sim.court.id, kind } }));
  }

  function startBallLaunchTransition(sim, hitter, callbacks) {
    emitHit(sim, 'launch');
    const originU = sim.shot ? sim.ball.u : hitter.u + hitter.swingSide * hitter.side * 0.08;
    const originV = sim.shot ? sim.ball.v : hitter.v - hitter.side * 0.05;
    const { nx, ny } = courtToNorm(sim.court, originU, originV);
    // Continue seamlessly from racket-ball contact into a full follow-through
    hitter.swingTimer = hitter.swingDuration * (1 - SWING_CONTACT_PROGRESS);
    hitter.prepAmount = 0;

    // Exact screen-space origin directly from the rendered court canvas (accounts for scroll & CSS scale)
    const mediaRect = focusedMediaRect();
    const startVx = mediaRect.left + nx * mediaRect.width;
    const startVy = mediaRect.top + ny * mediaRect.height;
    const startR = Math.max(2.6, 3.2 * (mediaRect.width / 1600));

    activeLaunch = {
      courtId: sim.court.id,
      startVx,
      startVy,
      startR,
      mediaScale: mediaRect.width / 1600,
      elapsed: 0,
      duration: 0.52, // Explosive post-slowmo shot straight into the lens -> seamless felt handoff
      impactDuration: 0.22,
      peakTriggered: false,
      markMetrics: callbacks.markMetrics || null,
      onProgress: callbacks.onProgress,
      onPeakFill: callbacks.onPeakFill,
      onComplete: callbacks.onComplete,
      // Brisk spin off the racket that locks cleanly to 0 rad ("gerade") on lens fill
      startSpin: -(hitter.swingSide || 1) * Math.PI * 2,
    };
  }

  function launchServeShot(sim, server, receiver) {
    emitHit(sim, 'serve');
    const { court, players } = sim;
    const targetSide = -server.side;
    const diagSign = -Math.sign(server.side * sim.serveSide || 1);

    const startU = sim.ball.u;
    const startV = sim.ball.v;
    const startZ = sim.serveToss.strikeZ || 2.15;

    // Crisp diagonal serve into the proper receiver service box (wide, body, or down the T)
    const bounceU = clamp(diagSign * rand(0.10, 0.56), -0.62, 0.62);
    const bounceV = targetSide * rand(0.32, 0.47);
    const tFlight = rand(0.48, 0.60);
    // Downward-clearing serve trajectory from z ≈ 2.15 over net (~1.35) into service box
    const peakZ = rand(1.24, 1.46);

    const dU = bounceU - startU;
    const dV = bounceV - startV;
    const clayDamp = 0.68;
    let tPost = rand(0.32, 0.42);
    let postScale = (tPost / tFlight) * clayDamp;
    if (dU !== 0) {
      const maxUReach = dU > 0 ? 0.98 - bounceU : -0.98 - bounceU;
      if (Math.abs(dU * postScale) > Math.abs(maxUReach)) {
        postScale = Math.max(0.10, maxUReach / dU);
      }
    }
    if (dV !== 0) {
      const maxVReach = dV > 0 ? STRIKE_MAX_V - bounceV : -STRIKE_MAX_V - bounceV;
      if (Math.abs(dV * postScale) > Math.abs(maxVReach)) {
        postScale = Math.max(0.10, maxVReach / dV);
      }
    }
    let strikeU = bounceU + dU * postScale;
    let strikeV = bounceV + dV * postScale;
    const strikeZ = rand(0.92, 1.06);
    tPost = clamp((postScale / clayDamp) * tFlight, 0.24, 0.44);

    // Server strikes overhead serve
    server.swingTimer = server.swingDuration * (1 - SWING_CONTACT_PROGRESS);
    server.swingSide = server.handedness || 1;
    server.isVolleyStroke = false;
    server.isServeSwing = true;
    server.servePose = 'swing';
    server.servePoseT = 0;
    server.prepAmount = 0;
    server.prepTurn = 0;
    server.timeSinceHit = 0;

    // Schedule smooth recovery into ready baseline position after landing the serve
    if (court.mode === 'singles') {
      server.recoveryTargetU = clamp(bounceU * 0.14, -0.10, 0.10);
      server.recoveryTargetV = server.side * 0.94;
    } else {
      server.recoveryTargetU = clamp(Math.sign(server.homeU || 1) * 0.42 + bounceU * 0.08, -0.58, 0.58);
      server.recoveryTargetV = server.side * 0.94;
    }
    server.recoveryPending = true;
    server.targetU = server.u;
    server.targetV = server.v - server.side * 0.05; // Natural small landing step inside baseline

    // Receiver split-steps and prepares return
    receiver.swingSide = (strikeU - receiver.u) * targetSide >= 0 ? 1 : -1;
    receiver.prepSide = receiver.swingSide;
    receiver.isVolleyStroke = false;
    receiver.isServeSwing = false;
    receiver.servePose = null;
    const fitServe = { u: strikeU, v: strikeV, z: strikeZ };
    const receiverTarget = fitStrikeToStance(sim, receiver, fitServe, tFlight + tPost - 0.14 - 0.04);
    strikeU = fitServe.u;
    strikeV = fitServe.v;
    receiver.targetU = receiverTarget.u;
    receiver.targetV = receiverTarget.v;
    receiver.splitStepDuration = 0.14;
    receiver.splitStepTimer = receiver.splitStepDuration;

    // Doubles partners subtly ready into their active net lanes
    players.forEach((p) => {
      if (p === server || p === receiver) return;
      p.servePose = null;
      p.isServeSwing = false;
      p.walkBackMode = false;
      if (p.role === 'net') {
        p.targetU = clamp(p.homeU + bounceU * 0.12, -0.60, 0.60);
        p.targetV = p.side * 0.35;
      }
    });

    sim.lastShot = sim.shot;
    sim.shot = {
      startU,
      startV,
      startZ,
      bounceU,
      bounceV,
      strikeU,
      strikeV,
      strikeZ,
      peakZ,
      tFlight,
      tPost,
      elapsed: 0,
      bounced: false,
      isVolley: false,
      isShortAttackable: false,
      isWinner: false,
      shotType: 'serve',
      receiver,
    };
    sim.rallyShots = 1;
    sim.targetRallyShots = Math.floor(rand(4, 10));
    sim.lastHitter = server;
    server.ballTouches = (server.ballTouches || 0) + 1;
  }

  function launchNextShot(sim, hitter) {
    hitter.ballTouches = (hitter.ballTouches || 0) + 1;
    // Only top players (side === -1) launch the ball into the camera!
    if (sim.pendingLaunch && hitter.side === -1) {
      const callbacks = sim.pendingLaunch.callbacks;
      sim.pendingLaunch = null;
      startBallLaunchTransition(sim, hitter, callbacks);
      return;
    }

    const { court, players } = sim;
    const prevShot = sim.shot;
    const targetSide = -hitter.side;
    const opponents = players.filter((p) => p.side === targetSide);
    const isFastSetupReturn = Boolean(sim.pendingLaunch && targetSide === -1);

    sim.rallyShots = (sim.rallyShots || 0) + 1;
    const isBookingActive =
      Boolean(sim.pendingLaunch) ||
      Boolean(activeCharge && activeCharge.courtId === court.id) ||
      Boolean(activeLaunch && activeLaunch.courtId === court.id);
    const isWinnerShot =
      !isBookingActive &&
      sim.pointPhase === 'rally' &&
      sim.rallyShots >= (sim.targetRallyShots || 6);

    const startU = hitter.u + hitter.swingSide * hitter.side * 0.08;
    const startV = hitter.v - hitter.side * 0.05;
    const isHitterAtNet = hitter.role === 'net' || Math.abs(hitter.v) < 0.56;
    const startZ = isHitterAtNet ? 1.25 : 0.92;
    const maxU = court.mode === 'doubles' ? 0.84 : 0.66;

    let isVolleyTarget = false;
    let isLob = false;
    let isShortAttackable = false;
    let shotType = isWinnerShot ? 'winner' : 'normal';
    let doublesEvent = null;
    let receiver = opponents[0];
    let bounceU = 0;
    let bounceV = targetSide * 0.76;
    let strikeU = 0;
    let strikeV = targetSide * 0.88;
    let strikeZ = 0.92;
    let tFlight = 0.82;
    let tPost = 0.34;
    let peakZ = 1.9;

    const finishGroundstrokePostBounce = () => {
      const dU = bounceU - startU;
      const dV = bounceV - startV;
      const clayDamp = isLob ? 0.42 : shotType === 'defensiveHighCross' ? 0.48 : isWinnerShot ? 0.68 : 0.62;
      tPost = isLob
        ? 0.42
        : isFastSetupReturn
          ? rand(0.16, 0.22)
          : isWinnerShot
            ? rand(0.24, 0.32)
            : isShortAttackable
              ? rand(0.24, 0.32)
              : rand(0.30, 0.40);
      let postScale = (tPost / tFlight) * clayDamp;
      if (dU !== 0) {
        const maxUReach = dU > 0 ? 1.04 - bounceU : -1.04 - bounceU;
        if (Math.abs(dU * postScale) > Math.abs(maxUReach)) {
          postScale = Math.max(0.06, maxUReach / dU);
        }
      }
      if (dV !== 0) {
        const maxVReach = dV > 0 ? STRIKE_MAX_V - bounceV : -STRIKE_MAX_V - bounceV;
        if (Math.abs(dV * postScale) > Math.abs(maxVReach)) {
          postScale = Math.max(0.06, maxVReach / dV);
        }
      }
      strikeU = bounceU + dU * postScale;
      strikeV = bounceV + dV * postScale;
      strikeZ = isLob ? 1.08 : isShortAttackable ? 1.14 : shotType === 'defensiveHighCross' ? 1.04 : isWinnerShot ? 0.84 : 0.92;
      tPost = clamp(
        (postScale / clayDamp) * tFlight,
        isFastSetupReturn ? 0.16 : 0.22,
        isLob ? 0.44 : isFastSetupReturn ? 0.22 : 0.38
      );
    };

    if (isWinnerShot) {
      // Decisive point-ending winner (sharp cross-court angle, down-the-line strike, or deep corner forcing shot)
      const oppBase = opponents.find((p) => p.role !== 'net') || opponents[0];
      receiver = oppBase;
      const openSign = Math.abs(receiver.u) > 0.14
        ? -Math.sign(receiver.u)
        : (Math.random() < 0.5 ? 1 : -1);
      const winnerStyle = Math.random();
      if (winnerStyle < 0.48) {
        // Sharp cross-court angle winner pulling defender wide
        bounceU = clamp(openSign * rand(maxU * 0.78, maxU * 0.99), -maxU, maxU);
        bounceV = targetSide * rand(0.62, 0.80);
        peakZ = rand(1.38, 1.72);
        tFlight = rand(0.56, 0.68);
      } else if (winnerStyle < 0.80) {
        // Crisp down-the-line winner right near the corner
        bounceU = clamp(openSign * rand(maxU * 0.72, maxU * 0.96), -maxU, maxU);
        bounceV = targetSide * rand(0.78, 0.93);
        peakZ = rand(1.42, 1.78);
        tFlight = rand(0.58, 0.70);
      } else {
        // Deep forcing baseline corner shot
        bounceU = clamp(openSign * rand(maxU * 0.66, maxU * 0.94), -maxU, maxU);
        bounceV = targetSide * rand(0.84, 0.96);
        peakZ = rand(1.52, 1.92);
        tFlight = rand(0.60, 0.74);
      }
      finishGroundstrokePostBounce();
    } else if (court.mode === 'doubles') {
      const oppBase = opponents.find((p) => p.role === 'baseline') || opponents[0];
      const oppNet = opponents.find((p) => p.role === 'net') || opponents[1];
      const netNeedsTouch = oppNet && oppBase && oppNet.ballTouches < oppBase.ballTouches;
      const baseNeedsTouch = oppNet && oppBase && oppBase.ballTouches < oppNet.ballTouches;

      if (isFastSetupReturn && oppNet) {
        // Fast-track the bottom->top setup directly to the top net player for a snappy handoff
        receiver = oppNet;
        isVolleyTarget = true;
        const vU = clamp(oppNet.homeU + rand(-0.26, 0.22), -maxU * 0.88, maxU * 0.88);
        const vV = targetSide * rand(0.28, 0.42);
        bounceU = strikeU = vU;
        bounceV = strikeV = vV;
        strikeZ = 1.25;
        tFlight = rand(0.36, 0.44);
        tPost = 0;
        peakZ = rand(1.42, 1.68);
      } else {
        // 1. Determine the intended ball trajectory FIRST
        // When one opponent has been involved less, shape this shot toward them.
        // A middle ball gives the net player a poach; a lob gives the baseline
        // partner a clear groundstroke. Keep the usual mix when touches are even.
        const r = netNeedsTouch
          ? rand(0.20, 0.55)
          : baseNeedsTouch
            ? rand(0, 0.17)
            : Math.random();
        const netSideSign = Math.sign(oppNet ? oppNet.homeU : 1) || 1;
        if (hitter.role === 'net') {
          if (r < 0.14 && !sim.pendingLaunch) {
            isLob = true;
            bounceU = clamp((oppNet ? oppNet.u : 0.4) + rand(-0.20, 0.20), -maxU * 0.84, maxU * 0.84);
            bounceV = targetSide * rand(0.74, 0.88);
            peakZ = rand(3.4, 4.1);
            tFlight = rand(1.12, 1.32);
          } else {
            // Crisp volley/punch across court, middle corridor, or at opposing net player
            bounceU = clamp(rand(-maxU * 0.88, maxU * 0.88), -maxU, maxU);
            bounceV = targetSide * rand(0.56, 0.84);
            peakZ = rand(1.48, 1.95);
            tFlight = rand(0.62, 0.82);
          }
        } else {
          if (r < 0.18 && !sim.pendingLaunch) {
            // Lob over the opposing net player
            isLob = true;
            bounceU = clamp((oppNet ? oppNet.u : 0.4) + rand(-0.20, 0.20), -maxU * 0.85, maxU * 0.85);
            bounceV = targetSide * rand(0.76, 0.90);
            peakZ = rand(3.5, 4.3);
            tFlight = rand(1.18, 1.40);
          } else if (r < 0.56) {
            // Ball through the middle corridor (prime poach opportunity for net player)
            bounceU = rand(-0.26, 0.26);
            bounceV = targetSide * rand(0.64, 0.86);
            peakZ = rand(1.62, 2.15);
            tFlight = rand(0.74, 0.92);
          } else if (r < 0.84) {
            // Cross-court away from the net player (outside volley reach -> partner hits)
            bounceU = clamp(-netSideSign * rand(0.44, maxU), -maxU, maxU);
            bounceV = targetSide * rand(0.66, 0.88);
            peakZ = rand(1.68, 2.25);
            tFlight = rand(0.76, 0.94);
          } else {
            // Down the line / right at the net player's alley
            bounceU = clamp(netSideSign * rand(0.30, maxU * 0.88), -maxU, maxU);
            bounceV = targetSide * rand(0.64, 0.86);
            peakZ = rand(1.60, 2.10);
            tFlight = rand(0.72, 0.90);
          }
        }

        // 2. Check whether the opposing net player can cross and intercept the trajectory in time
        const netLineV = targetSide * rand(0.28, 0.36);
        const denomV = bounceV - startV;
        const tCross = Math.abs(denomV) > 0.01 ? clamp((netLineV - startV) / denomV, 0.14, 0.90) : 0.5;
        const ballUAtNet = lerp(startU, bounceU, tCross);
        const ballZAtNet = (1 - tCross) * startZ + 4 * tCross * (1 - tCross) * (peakZ - startZ * 0.45);
        const timeToNet = tCross * tFlight;
        const horizDist = oppNet ? Math.abs(ballUAtNet - oppNet.u) : 99;
        const maxInterceptReach = oppNet ? oppNet.speed * timeToNet * 0.78 + 0.16 : 0;

        if (isLob || ballZAtNet > 2.15) {
          // Situation 3: Lob over the net player -> baseline partner chases diagonally, net player switches sides
          receiver = oppBase;
          doublesEvent = 'lobSwitch';
          if (oppNet && oppBase) {
            const tmp = oppNet.homeU;
            oppNet.homeU = oppBase.homeU;
            oppBase.homeU = tmp;
          }
          finishGroundstrokePostBounce();
        } else if (oppNet && horizDist <= maxInterceptReach) {
          // Situation 1: Ball through the middle or at net player -> intercept with diagonal step forward
          receiver = oppNet;
          isVolleyTarget = true;
          const vU = clamp(ballUAtNet, -maxU * 0.88, maxU * 0.88);
          bounceU = strikeU = vU;
          bounceV = strikeV = netLineV;
          strikeZ = clamp(ballZAtNet, 0.98, 1.52);
          tFlight = Math.max(0.32, timeToNet);
          tPost = 0;
          peakZ = Math.max(strikeZ + 0.16, ballZAtNet + 0.14);

          const isPoach =
            Math.sign(vU || oppNet.homeU) !== Math.sign(oppNet.homeU) ||
            Math.abs(vU - oppNet.homeU) > 0.32;
          if (isPoach && oppBase) {
            doublesEvent = 'poach';
            const tmp = oppNet.homeU;
            oppNet.homeU = oppBase.homeU;
            oppBase.homeU = tmp;
          } else {
            doublesEvent = 'volleyHold';
          }
        } else {
          // Situation 2: Ball outside volley reach -> net player lets it pass & covers the line, partner hits
          receiver = oppBase;
          doublesEvent = 'letPass';
          finishGroundstrokePostBounce();
        }
      }
    } else {
      // =====================================================================
      // SINGLES (1v1) TACTICAL SHOT SELECTION
      // =====================================================================
      receiver = opponents[0];
      const oppAtNet = Math.abs(receiver.v) < 0.56;
      const isAttackingShort = Boolean(prevShot && prevShot.isShortAttackable && !isFastSetupReturn);
      const isPushedWide = Math.abs(hitter.u) > 0.50 && !isHitterAtNet && !isFastSetupReturn;

      if (isFastSetupReturn) {
        bounceU = clamp(rand(-0.42, 0.42), -maxU, maxU);
        bounceV = targetSide * rand(0.46, 0.62);
        peakZ = rand(1.45, 1.85);
        tFlight = rand(0.42, 0.50);
        finishGroundstrokePostBounce();
      } else if (oppAtNet) {
        const rNet = Math.random();
        if (rNet < 0.45) {
          // Volleyable shot at the net rusher
          isVolleyTarget = true;
          shotType = 'volley';
          const vU = clamp(receiver.u + rand(-0.28, 0.28), -maxU * 0.88, maxU * 0.88);
          const vV = targetSide * rand(0.28, 0.42);
          bounceU = strikeU = vU;
          bounceV = strikeV = vV;
          strikeZ = rand(1.12, 1.38);
          tFlight = rand(0.48, 0.62);
          tPost = 0;
          peakZ = rand(1.42, 1.75);
        } else if (rNet < 0.72) {
          // Lob over the net rusher -> forces them back to baseline
          isLob = true;
          shotType = 'lob';
          bounceU = clamp(receiver.u + rand(-0.25, 0.25), -maxU * 0.88, maxU * 0.88);
          bounceV = targetSide * rand(0.76, 0.90);
          peakZ = rand(3.4, 4.2);
          tFlight = rand(1.16, 1.38);
          finishGroundstrokePostBounce();
        } else {
          // Passing shot into the open court
          shotType = 'passing';
          bounceU = clamp(-Math.sign(receiver.u || 1) * rand(0.36, maxU), -maxU, maxU);
          bounceV = targetSide * rand(0.72, 0.88);
          peakZ = rand(1.50, 1.95);
          tFlight = rand(0.66, 0.82);
          finishGroundstrokePostBounce();
        }
      } else if (isAttackingShort) {
        // Attack short high-bouncing ball early inside the court -> crisp approach shot + rush to net
        shotType = 'approach';
        const openSign = Math.random() < 0.65 ? -Math.sign(receiver.u || 1) : Math.sign(receiver.u || 1);
        bounceU = clamp(openSign * rand(0.32, maxU * 0.94), -maxU, maxU);
        bounceV = targetSide * rand(0.72, 0.88);
        peakZ = rand(1.45, 1.85);
        tFlight = rand(0.64, 0.78);
        finishGroundstrokePostBounce();
      } else if (isPushedWide && Math.random() < 0.72) {
        // Pushed wide -> play high cross-court defensive ball to buy time & recover to the open side
        shotType = 'defensiveHighCross';
        bounceU = clamp(-Math.sign(hitter.u) * rand(0.34, maxU * 0.94), -maxU, maxU);
        bounceV = targetSide * rand(0.74, 0.90);
        peakZ = rand(2.95, 3.65);
        tFlight = rand(1.06, 1.30);
        finishGroundstrokePostBounce();
      } else {
        const crossCourtBias = Math.random() < 0.68 ? -Math.sign(startU || 1) : Math.sign(startU || 1);
        bounceU = clamp(crossCourtBias * rand(0.24, maxU) + rand(-0.16, 0.16), -maxU, maxU);
        const r = Math.random();
        if (r < 0.10) {
          isLob = true;
          shotType = 'lob';
          bounceV = targetSide * rand(0.74, 0.90);
          peakZ = rand(3.4, 4.2);
          tFlight = rand(1.16, 1.38);
        } else if (r < 0.36 && !isHitterAtNet) {
          // Short, higher-bouncing ball inviting an early attack & net rush on the next shot
          isShortAttackable = true;
          shotType = 'short';
          bounceV = targetSide * rand(0.42, 0.56);
          peakZ = rand(2.15, 2.68);
          tFlight = rand(0.78, 0.94);
        } else {
          bounceV = targetSide * rand(0.66, 0.88);
          peakZ = rand(1.65, 2.28);
          tFlight = rand(0.74, 0.92);
        }
        finishGroundstrokePostBounce();
      }
    }

    hitter.swingTimer = hitter.swingDuration * (1 - SWING_CONTACT_PROGRESS);
    hitter.prepAmount = 0;
    hitter.prepTurn = 0;
    hitter.isServeSwing = false;
    hitter.servePose = null;
    hitter.timeSinceHit = 0;

    // Anatomical stroke side in the receiver's local frame: +1 = anatomical right, -1 = anatomical left
    receiver.swingSide = (strikeU - receiver.u) * targetSide >= 0 ? 1 : -1;
    receiver.prepSide = receiver.swingSide;
    receiver.isVolleyStroke = isVolleyTarget;
    receiver.recoveryPending = false;
    if (isWinnerShot) {
      // Defender sprints hard toward the winner and stretches/slides, arriving just a small margin short!
      const chaseSign = Math.sign(strikeU - receiver.u) || 1;
      receiver.targetU = strikeU - chaseSign * rand(0.18, 0.28);
      receiver.targetV = strikeV + targetSide * rand(0.02, 0.08);
    } else {
      const fit = { u: strikeU, v: strikeV, z: strikeZ };
      const receiverTarget = fitStrikeToStance(sim, receiver, fit, tFlight + tPost - (isFastSetupReturn ? 0 : isVolleyTarget ? 0.08 : 0.16) - 0.04);
      strikeU = fit.u;
      strikeV = fit.v;
      if (isVolleyTarget) {
        bounceU = strikeU;
        bounceV = strikeV;
      }
      receiver.targetU = receiverTarget.u;
      receiver.targetV = receiverTarget.v;
    }

    // Split-step timing: receiver hops on opponent's strike before accelerating to the ball
    if (!isFastSetupReturn) {
      receiver.splitStepDuration = isVolleyTarget ? 0.08 : 0.16;
      receiver.splitStepTimer = receiver.splitStepDuration;
    } else {
      receiver.splitStepTimer = 0;
    }

    // Post-shot recovery to center & partner positioning
    players.forEach((p) => {
      if (p === receiver) return;
      if (p === hitter) {
        if (court.mode === 'singles') {
          if (shotType === 'approach') {
            // Follow the approach shot directly in to the net, bisecting opponent's reply angle
            p.targetU = clamp(bounceU * 0.34, -0.30, 0.30);
            p.targetV = p.side * rand(0.32, 0.42);
            p.recoveryPending = false;
          } else if (isHitterAtNet) {
            // Hold net bisector after hitting a volley
            p.recoveryTargetU = clamp(bounceU * 0.28, -0.28, 0.28);
            p.recoveryTargetV = p.side * rand(0.30, 0.38);
            p.recoveryPending = true;
            p.targetU = p.u;
            p.targetV = p.v;
          } else {
            // Baseline singles: finish stroke for ~0.26s, then visibly jog back to center/bisector (u ≈ ±0.10, v ≈ ±0.94)
            const centerBias = clamp(bounceU * 0.14, -0.10, 0.10);
            p.recoveryTargetU = centerBias;
            p.recoveryTargetV = p.side * rand(0.92, 0.96);
            p.recoveryPending = true;
            p.targetU = p.u;
            p.targetV = p.v;
          }
        } else if (p.role === 'baseline') {
          // Doubles baseline: finish strike, then recover cleanly to own half-court lane center (±0.42)
          const laneSign = Math.sign(p.homeU || -1) || -1;
          p.recoveryTargetU = clamp(laneSign * 0.42 + bounceU * 0.10, -0.58, 0.58);
          p.recoveryTargetV = p.side * rand(0.92, 0.97);
          p.recoveryPending = true;
          p.targetU = p.u;
          p.targetV = p.v;
        } else {
          // Doubles net: recover cleanly to own net lane center (±0.42)
          const laneSign = Math.sign(p.homeU || 1) || 1;
          p.recoveryTargetU = clamp(laneSign * 0.42 + bounceU * 0.10, -0.56, 0.56);
          p.recoveryTargetV = p.side * rand(0.32, 0.38);
          p.recoveryPending = true;
          p.targetU = p.u;
          p.targetV = p.v;
        }
      } else {
        // Non-receiving partner (doubles)
        if (p.side === targetSide) {
          if (doublesEvent === 'poach' && p.role === 'baseline') {
            // Partner covers the side vacated by the poaching net player
            p.targetU = clamp(p.homeU, -0.62, 0.62);
            p.targetV = p.side * rand(0.88, 0.96);
          } else if (doublesEvent === 'letPass' && p.role === 'net') {
            // Net player lets the wide ball pass and steps over to cover the line
            p.targetU = Math.sign(p.homeU || 1) * rand(0.44, 0.56);
            p.targetV = p.side * rand(0.32, 0.38);
          } else if (doublesEvent === 'lobSwitch' && p.role === 'net') {
            // Lobbed net player switches to the opposite side so both partners have space
            p.targetU = clamp(p.homeU, -0.58, 0.58);
            p.targetV = p.side * rand(0.32, 0.40);
          } else if (p.role === 'net') {
            p.targetU = clamp(Math.sign(p.homeU || 1) * 0.42 + bounceU * 0.12, -0.58, 0.58);
            p.targetV = p.side * rand(0.32, 0.38);
          } else {
            p.targetU = clamp(Math.sign(p.homeU || -1) * 0.42, -0.56, 0.56);
            p.targetV = p.side * rand(0.90, 0.96);
          }
        } else {
          // Hitter's partner shifts subtly with the ball inside their lane
          if (p.role === 'net') {
            p.targetU = clamp(Math.sign(p.homeU || 1) * 0.42 + bounceU * 0.12, -0.58, 0.58);
            p.targetV = p.side * rand(0.32, 0.38);
          } else {
            p.targetU = clamp(Math.sign(p.homeU || -1) * 0.42 + bounceU * 0.10, -0.58, 0.58);
            p.targetV = p.side * rand(0.92, 0.97);
          }
        }
      }
    });

    sim.lastShot = prevShot;
    sim.shot = {
      startU,
      startV,
      startZ,
      bounceU,
      bounceV,
      strikeU,
      strikeV,
      strikeZ,
      peakZ,
      tFlight,
      tPost,
      elapsed: 0,
      bounced: false,
      isVolley: isVolleyTarget,
      isShortAttackable,
      isWinner: isWinnerShot,
      shotType,
      receiver,
    };
    if (sim.pendingLaunch && receiver.side === -1) {
      const target = getLaunchContactTarget(sim, sim.shot);
      receiver.targetU = target.u;
      receiver.targetV = target.v;
    }
    sim.lastHitter = hitter;
  }

  function spawnBounceDust(sim, u, v, intensity = 1) {
    emitHit(sim, 'bounce');
    // Measure the incoming vector on the court plate. The two axes in
    // simulation space represent different distances on the ground.
    const halfW = (sim.court.xRight - sim.court.xLeft) * 800;
    const halfH = (sim.court.yBottom - sim.court.yTop) * 450;
    const du = sim.shot ? u - sim.shot.startU : sim.deadBall.vu;
    const dv = sim.shot ? v - sim.shot.startV : sim.deadBall.vv;
    const heading = Math.atan2(dv * halfH, du * halfW);
    const count = Math.max(3, Math.round(8 * intensity));
    for (let i = 0; i < count; i++) {
      // Loose powder fans out ahead of the skid. Leave some at contact.
      const ang = heading + lerp(-1.3, 1.3, i / (count - 1)) + rand(-0.15, 0.15);
      const spd = (i % 3 === 0 ? 8 : rand(38, 90)) * intensity;
      sim.dust.push({
        u,
        v,
        du: Math.cos(ang) * spd / halfW,
        dv: Math.sin(ang) * spd / halfH,
        life: 0,
        maxLife: rand(0.36, 0.63),
        size: rand(1.8, 3.2) * (0.65 + intensity * 0.35),
      });
    }
    if (intensity >= 0.7) {
      sim.scuffs.push({ u, v, life: 0, maxLife: 4.5, angle: heading });
      if (sim.scuffs.length > 10) sim.scuffs.shift();
    }
  }

  function spawnSlideDust(sim, p, intensity) {
    const k = clamp(intensity, 0.2, 1);
    const count = k > 0.65 ? 3 : 2;
    // Screen-to-court aspect conversion so slide direction translates cleanly to (u, v)
    const dirU = p.slideDirX * 1.45;
    const dirV = p.slideDirY * 0.85;
    const perpU = -p.slideDirY * 0.9;
    const perpV = p.slideDirX * 0.55;
    for (let i = 0; i < count; i++) {
      const spread = rand(-1, 1);
      const back = rand(0.012, 0.042);
      const puffU = p.u - dirU * back + perpU * spread * 0.022;
      const puffV = p.v - dirV * back + perpV * spread * 0.022;
      const kickSpd = rand(0.03, 0.095) * (0.6 + k * 0.6);
      sim.dustPuffs.push({
        u: puffU,
        v: puffV,
        du: -dirU * kickSpd * 0.55 + perpU * spread * kickSpd * 0.65 + rand(-0.018, 0.018),
        dv: -dirV * kickSpd * 0.55 + perpV * spread * kickSpd * 0.65 + rand(-0.014, 0.014),
        life: 0,
        maxLife: rand(0.52, 0.92),
        size: rand(2.4, 4.5) * (0.72 + k * 0.48),
        alpha: rand(0.24, 0.42) * (0.55 + k * 0.5),
      });
    }
    if (sim.dustPuffs.length > 72) {
      sim.dustPuffs.splice(0, sim.dustPuffs.length - 72);
    }
  }

  function startPointEnd(sim, shot) {
    const ball = sim.ball;
    const tPostSafe = Math.max(0.10, shot.tPost || 0.26);
    const vu = clamp((shot.strikeU - shot.bounceU) / tPostSafe, -1.8, 1.8);
    const vv = clamp((shot.strikeV - shot.bounceV) / tPostSafe, -2.0, 2.0);
    const vz = rand(-0.45, 0.35);

    sim.pointPhase = 'point_end';
    sim.pointPhaseTimer = 0;
    sim.pointPhaseDuration = rand(1.25, 1.65);
    sim.shot = null;
    sim.deadBall = {
      active: true,
      u: ball.u,
      v: ball.v,
      z: Math.max(0.12, ball.z),
      vu,
      vv,
      vz,
      bounces: 1,
      settled: false,
    };

    // Defender does a late lunging swipe/deceleration; everyone else settles
    sim.players.forEach((p) => {
      p.recoveryPending = false;
      p.pointReactionStartSwingAngle = getSwingAngle(p);
      p.swingTimer = 0;
      p.prepAmount = 0;
      p.prepTurn = 0;
      p.pointReaction = p.side === -shot.receiver.side ? 'winner' : 'loser';
      p.pointReactionAge = 0;
      if (p === shot.receiver) {
        // Trigger a dramatic late braking slide if they were sprinting hard for the winner
        const spd = Math.hypot(p.vx, p.vy);
        if (spd > p.speed * 0.72 && p.slideTimer <= 0 && !p.cleaning) {
          startPlayerSlide(sim, p, true);
        }
        p.targetU = p.u;
        p.targetV = p.v;
      } else {
        p.targetU = p.u;
        p.targetV = p.v;
      }
    });
  }

  function updateDeadBall(sim, dt) {
    const db = sim.deadBall;
    if (!db || !db.active) return;

    const G = 7.4;
    if (!db.settled) {
      db.u += db.vu * dt;
      db.v += db.vv * dt;

      // Soft run-off / fence stop containment so dead ball stays plausibly inside court apron
      if (db.u > 1.24) {
        db.u = 1.24;
        db.vu = -Math.abs(db.vu) * 0.22;
      } else if (db.u < -1.24) {
        db.u = -1.24;
        db.vu = Math.abs(db.vu) * 0.22;
      }
      if (db.v > 1.24) {
        db.v = 1.24;
        db.vv = -Math.abs(db.vv) * 0.22;
      } else if (db.v < -1.24) {
        db.v = -1.24;
        db.vv = Math.abs(db.vv) * 0.22;
      }

      if (db.z > 0 || db.vz > 0) {
        db.z += db.vz * dt;
        db.vz -= G * dt;
        if (db.z <= 0) {
          db.z = 0;
          if (Math.abs(db.vz) > 0.62) {
            db.vz = Math.abs(db.vz) * 0.52;
            db.vu *= 0.72;
            db.vv *= 0.72;
            db.bounces++;
            spawnBounceDust(sim, db.u, db.v, clamp(0.65 / Math.max(1, db.bounces * 0.65), 0.35, 0.65));
          } else {
            db.vz = 0;
          }
        }
      } else {
        // Rolling cleanly to a stop on red clay
        db.z = 0;
        const drag = Math.exp(-3.2 * dt);
        db.vu *= drag;
        db.vv *= drag;
        if (Math.hypot(db.vu, db.vv) < 0.035) {
          db.vu = 0;
          db.vv = 0;
          db.settled = true;
        }
      }
    }

    sim.ball.u = db.u;
    sim.ball.v = db.v;
    sim.ball.z = db.z;
  }

  function startPlayerSlide(sim, p, isWinnerChase = false) {
    if (p.cleaning || p.walkBackMode) return;
    const courtHalfW = (sim.court.xRight - sim.court.xLeft) * 0.5 * 1600;
    const courtHalfH = (sim.court.yBottom - sim.court.yTop) * 0.5 * 900;
    const vxPx = p.vx * courtHalfW;
    const vyPx = p.vy * courtHalfH;
    const vLen = Math.hypot(vxPx, vyPx);
    if (vLen < 1) return;

    p.slideDirX = vxPx / vLen;
    p.slideDirY = vyPx / vLen;
    p.slideVelU = p.vx * (isWinnerChase ? 0.92 : 0.84);
    p.slideVelV = p.vy * (isWinnerChase ? 0.92 : 0.84);
    p.slideDuration = isWinnerChase ? rand(0.36, 0.48) : rand(0.28, 0.40);
    p.slideTimer = p.slideDuration;
    p.slideCooldown = p.slideDuration + 0.55;
    p.slideIntensity = 0.55;
    p.slideDustAccum = 0.035; // Emit an immediate initial plume right as shoes dig in

  }

  function updateSim(sim, rawDt) {
    const { players, ball } = sim;
    // Sample one frame of real motion. Keep the exposure in wall time so
    // that slow motion and the pre-launch freeze naturally sharpen the ball.
    const incoming = sim.shot;
    ball.prevU = ball.u;
    ball.prevV = ball.v;
    ball.prevZ = ball.z;
    ball.exposure = rawDt > 0 && incoming?.elapsed > 0
      ? Math.min(0.038, incoming.elapsed) / rawDt
      : 0;

    const isChargingThisCourt = Boolean(activeCharge && activeCharge.courtId === sim.court.id);
    const isLaunchingThisCourt = Boolean(activeLaunch && activeLaunch.courtId === sim.court.id);
    // The world remains at 1x while a pending launch waits; only the selected court's
    // charge applies the shared, velocity-continuous slow-mo curve.
    const activeChargeT = activeCharge
      ? clamp(activeCharge.elapsed / activeCharge.chargeDuration, 0, 1)
      : 0;
    const slowMoDt = activeCharge
      ? rawDt * getChargeTimeScale(activeChargeT)
      : rawDt;
    const dt = activeCharge ? slowMoDt : rawDt;
    players.forEach((p) => {
      if (p.pointReaction) p.pointReactionAge = (p.pointReactionAge || 0) + dt;
    });

    // -----------------------------------------------------------------------
    // 1. POINT LIFECYCLE STATE MACHINE
    // -----------------------------------------------------------------------
    if (sim.pointPhase === 'serve_prep') {
      sim.pointPhaseTimer += dt;
      const { server } = getServeFormation(sim);
      const t = clamp(sim.pointPhaseTimer / Math.max(0.1, sim.pointPhaseDuration || 0.85), 0, 1);
      const tossOffU = -(server.handedness || 1) * server.side * 0.055;
      ball.u = server.u + tossOffU;
      ball.v = server.v - server.side * 0.018;

      if (t < 0.62) {
        // Gentle single pre-serve bounce right in front of the server
        const bT = t / 0.62;
        const d = (bT - 0.5) * 2;
        ball.z = d * d * 0.92;
        server.servePose = 'bounce';
        server.servePoseT = bT;
      } else {
        const settleT = (t - 0.62) / 0.38;
        ball.z = lerp(0.92, 1.02, settleT);
        server.servePose = 'bounce';
        server.servePoseT = 1;
      }

      if (sim.pointPhaseTimer >= (sim.pointPhaseDuration || 0.85)) {
        const tossDur = rand(1.05, 1.25);
        sim.pointPhase = 'serve_toss';
        sim.pointPhaseTimer = 0;
        sim.pointPhaseDuration = tossDur;
        const tossStartU = ball.u;
        const tossStartV = ball.v;
        const tossStrikeZ = 2.15;
        const contact = getServeContactPoint(sim, server);
        sim.serveToss = {
          active: true,
          t: 0,
          duration: tossDur,
          startU: tossStartU,
          startV: tossStartV,
          startZ: 1.02,
          peakZ: rand(2.95, 3.32),
          strikeZ: tossStrikeZ,
          endU: contact.u,
          endV: contact.v,
          driftU: contact.u - tossStartU,
          driftV: contact.v - tossStartV,
        };
      }
    } else if (sim.pointPhase === 'serve_toss') {
      sim.pointPhaseTimer += dt;
      const { server, receiver } = getServeFormation(sim);
      const st = sim.serveToss;
      st.t += dt;
      const tau = clamp(st.t / Math.max(0.1, st.duration), 0, 1);
      // The server keeps drifting during the toss: re-solve the contact point from the live stance/facing so the
      // ball still arrives exactly at the racket head.
      const liveContact = getServeContactPoint(sim, server);
      st.endU = liveContact.u;
      st.endV = liveContact.v;
      st.driftU = liveContact.u - st.startU;
      st.driftV = liveContact.v - st.startV;

      // Exact kinematic gravity parabola through (0, startZ) -> peakZ -> (1, strikeZ)
      const a = Math.max(0.05, st.peakZ - st.startZ);
      const b = Math.max(0.05, st.peakZ - st.strikeZ);
      const v0 = 2 * (a + Math.sqrt(a * b));
      const halfG = v0 - (st.strikeZ - st.startZ);
      ball.u = st.startU + st.driftU * tau;
      ball.v = st.startV + st.driftV * tau;
      ball.z = Math.max(0, st.startZ + v0 * tau - halfG * tau * tau);

      // The overhead whip starts SERVE_WHIP_WINDOW before launch and reaches contact progress exactly at
      // tau = 1 with the same angular speed it keeps after contact (0.25 * 1.5 / 0.16 s ~ 1 / swingDuration).
      const whipTau = 1 - SERVE_WHIP_WINDOW / Math.max(0.1, st.duration);
      if (tau < 0.44) {
        server.servePose = 'toss';
        server.servePoseT = tau / 0.44;
        server.isServeSwing = false;
      } else if (tau < whipTau) {
        server.servePose = 'trophy';
        server.servePoseT = (tau - 0.44) / Math.max(0.05, whipTau - 0.44);
        server.isServeSwing = false;
      } else {
        const swingT = clamp((tau - whipTau) / Math.max(0.01, 1 - whipTau), 0, 1);
        server.servePose = 'swing';
        server.servePoseT = 0;
        server.isServeSwing = true;
        server.swingTimer = server.swingDuration * (1 - SWING_CONTACT_PROGRESS * Math.pow(swingT, 1.5));
        server.prepAmount = 0;
        server.prepTurn = 0;
      }
      server.targetV = server.side * lerp(1.03, 0.99, smoothstep(0.65, 1.0, tau));

      if (st.t >= st.duration) {
        st.active = false;
        sim.pointPhase = 'rally';
        sim.pointPhaseTimer = 0;
        launchServeShot(sim, server, receiver);
      }
    } else if (sim.pointPhase === 'point_end') {
      sim.pointPhaseTimer += dt;
      updateDeadBall(sim, dt);
      if ((sim.deadBall.settled && sim.pointPhaseTimer >= 0.72) || sim.pointPhaseTimer >= (sim.pointPhaseDuration || 1.45)) {
        sim.pointPhase = 'point_pause';
        sim.pointPhaseTimer = 0;
        sim.pointPhaseDuration = rand(1.05, 1.45);
        players.forEach((p) => {
          p.walkBackMode = true;
          p.prepAmount = 0;
          p.prepTurn = 0;
          p.splitStepTimer = 0;
          p.splitStepHop = 0;
          p.servePose = null;
          p.isServeSwing = false;
        });
      }
    } else if (sim.pointPhase === 'point_pause') {
      sim.pointPhaseTimer += dt;
      updateDeadBall(sim, dt);
      if (sim.pointPhaseTimer >= (sim.pointPhaseDuration || 1.25)) {
        advancePointServer(sim);
        setupPointPositions(sim, false);
        players.forEach((p) => {
          p.walkBackMode = true;
        });
        sim.deadBall.active = false;
        sim.hideBall = true;
        sim.pointPhase = 'point_reset';
        sim.pointPhaseTimer = 0;
        sim.pointPhaseDuration = rand(2.6, 3.2);
      }
    } else if (sim.pointPhase === 'point_reset') {
      sim.pointPhaseTimer += dt;
      const allArrived = players.every((p) => Math.hypot(p.targetU - p.u, p.targetV - p.v) < 0.045);
      if ((allArrived && sim.pointPhaseTimer >= 0.65) || sim.pointPhaseTimer >= (sim.pointPhaseDuration || 2.9)) {
        sim.pointPhase = 'serve_prep';
        sim.pointPhaseTimer = 0;
        sim.pointPhaseDuration = rand(0.75, 1.1);
        sim.hideBall = false;
        players.forEach((p) => {
          p.walkBackMode = false;
          p.pointReaction = null;
          p.pointReactionAge = 0;
          p.pointReactionStartSwingAngle = null;
        });
        const { server } = getServeFormation(sim);
        const tossOffU = -(server.handedness || 1) * server.side * 0.055;
        ball.u = server.u + tossOffU;
        ball.v = server.v - server.side * 0.018;
        ball.z = 0.92;
      }
    } else {
      // 'rally' phase: ensure a valid shot exists
      if (!sim.shot && !isLaunchingThisCourt) {
        launchNextShot(sim, sim.lastHitter || players[0]);
      }
      const shot = sim.shot;
      if (shot && isChargingThisCourt) {
        const ch = activeCharge;
        ch.elapsed += rawDt;
        const chargeT = clamp(ch.elapsed / ch.chargeDuration, 0, 1);
        const inHitstop = ch.elapsed >= ch.chargeDuration;

        // Gentle, subtle camera push-in toward the racket-ball impact point (seamless from pending focus)
        const zoomEase = smoothstep(0, 1, chargeT);
        const { nx: pnx, ny: pny } = ballToNorm(sim.court, shot.strikeU, shot.strikeV, shot.strikeZ, 1600, 900, 1);
        const targetShiftX = clamp((0.5 - pnx) * 3.0, -1.2, 1.2);
        const targetShiftY = clamp((0.5 - pny) * 3.0, -1.2, 1.2);
        const zoomAmt = lerp(ch.startZoom, 0.032, zoomEase);
        const shiftX = lerp(ch.startShiftX, targetShiftX, zoomEase);
        const shiftY = lerp(ch.startShiftY, targetShiftY, zoomEase);
        setStageFocus(zoomAmt, shiftX, shiftY);

        // Velocity-continuous deceleration into deep slow-mo right before contact
        const ballProg = 1 - Math.pow(1 - chargeT, CHARGE_SLOWMO_EXP);
        shot.elapsed = lerp(ch.startShotElapsed, ch.shotTotal, ballProg);

        if (shot.isVolley) {
          const t = clamp(shot.elapsed / Math.max(0.05, shot.tFlight), 0, 1);
          ball.u = lerp(shot.startU, shot.strikeU, t);
          ball.v = lerp(shot.startV, shot.strikeV, t);
          const baseZ = lerp(shot.startZ, shot.strikeZ, t);
          ball.z = baseZ + Math.sin(t * Math.PI) * (shot.peakZ - baseZ);
        } else if (shot.elapsed <= shot.tFlight) {
          const t = clamp(shot.elapsed / Math.max(0.05, shot.tFlight), 0, 1);
          ball.u = lerp(shot.startU, shot.bounceU, t);
          ball.v = lerp(shot.startV, shot.bounceV, t);
          const arc = 4 * t * (1 - t);
          ball.z = (1 - t) * shot.startZ + arc * (shot.peakZ - shot.startZ * 0.45);
        } else {
          if (!shot.bounced) {
            shot.bounced = true;
            spawnBounceDust(sim, shot.bounceU, shot.bounceV);
          }
          const t = clamp((shot.elapsed - shot.tFlight) / Math.max(0.05, shot.tPost), 0, 1);
          ball.u = lerp(shot.bounceU, shot.strikeU, t);
          ball.v = lerp(shot.bounceV, shot.strikeV, t);
          ball.z = Math.sin(t * Math.PI * 0.62) * shot.strikeZ * 1.08;
        }

        // Hitstop impact beat right at square racket-ball contact!
        if (inHitstop && !ch.hitstopTriggered) {
          ch.hitstopTriggered = true;
          ch.player.swingTimer = ch.player.swingDuration * (1 - SWING_CONTACT_PROGRESS);
          ch.player.prepAmount = 0;
          ch.player.prepTurn = 0;
          if (typeof ch.callbacks.onImpact === 'function') {
            ch.callbacks.onImpact();
          }
        }

        // Unleash the shot right after the crisp hitstop beat
        if (ch.elapsed >= ch.chargeDuration + ch.hitstopDuration) {
          const hitter = ch.player;
          const callbacks = ch.callbacks;
          activeCharge = null;
          startBallLaunchTransition(sim, hitter, callbacks);
          return;
        }
      } else if (shot && !isLaunchingThisCourt) {
        shot.elapsed += dt;

        const handleShotComplete = () => {
          const canTriggerPointEnd =
            shot.isWinner &&
            !sim.pendingLaunch &&
            (!activeCharge || activeCharge.courtId !== sim.court.id) &&
            (!activeLaunch || activeLaunch.courtId !== sim.court.id);
          if (canTriggerPointEnd) {
            startPointEnd(sim, shot);
          } else {
            if (!sim.pendingLaunch || shot.receiver.side !== -1) emitHit(sim, 'stroke');
            launchNextShot(sim, shot.receiver);
          }
        };

        if (shot.isVolley) {
          const t = clamp(shot.elapsed / shot.tFlight, 0, 1);
          ball.u = lerp(shot.startU, shot.strikeU, t);
          ball.v = lerp(shot.startV, shot.strikeV, t);
          const baseZ = lerp(shot.startZ, shot.strikeZ, t);
          ball.z = baseZ + Math.sin(t * Math.PI) * (shot.peakZ - baseZ);
          if (t >= 1) handleShotComplete();
        } else if (shot.elapsed <= shot.tFlight) {
          const t = clamp(shot.elapsed / shot.tFlight, 0, 1);
          ball.u = lerp(shot.startU, shot.bounceU, t);
          ball.v = lerp(shot.startV, shot.bounceV, t);
          const arc = 4 * t * (1 - t);
          ball.z = (1 - t) * shot.startZ + arc * (shot.peakZ - shot.startZ * 0.45);
        } else {
          if (!shot.bounced) {
            shot.bounced = true;
            spawnBounceDust(sim, shot.bounceU, shot.bounceV);
          }
          const t = clamp((shot.elapsed - shot.tFlight) / Math.max(0.05, shot.tPost), 0, 1);
          ball.u = lerp(shot.bounceU, shot.strikeU, t);
          ball.v = lerp(shot.bounceV, shot.strikeV, t);
          ball.z = Math.sin(t * Math.PI * 0.62) * shot.strikeZ * 1.08;
          if (t >= 1) handleShotComplete();
        }

        // Immediate visual lock-in while waiting for the ball to reach the top player:
        // gently begin the camera push-in toward the clicked court/ball right on click.
        if (sim.pendingLaunch && !activeCharge && !activeLaunch) {
          const pending = sim.pendingLaunch;
          const focusEase = smoothstep(0, 0.24, pending.elapsed);
          const focusU = lerp(0, ball.u, 0.45);
          const focusV = lerp(-0.35, ball.v, 0.45);
          const { nx: fnx, ny: fny } = courtToNorm(sim.court, focusU, focusV);
          const targetZoom = 0.015 * focusEase;
          const targetShiftX = clamp((0.5 - fnx) * 3.0, -1.2, 1.2) * (0.48 * focusEase);
          const targetShiftY = clamp((0.5 - fny) * 3.0, -1.2, 1.2) * (0.48 * focusEase);
          const follow = 1 - Math.exp(-rawDt * 12);
          pending.zoom = lerp(pending.zoom, targetZoom, follow);
          pending.shiftX = lerp(pending.shiftX, targetShiftX, follow);
          pending.shiftY = lerp(pending.shiftY, targetShiftY, follow);
          setStageFocus(pending.zoom, pending.shiftX, pending.shiftY);
        }

        // Once the ball has flown cleanly across the court and enters the top player's strike window,
        // seamlessly hand off into the smooth bullet-time focus charge.
        if (sim.pendingLaunch && sim.shot === shot && shot.receiver && shot.receiver.side === -1) {
          const remaining = shot.tFlight + shot.tPost - shot.elapsed;
          if (remaining <= CHARGE_TRIGGER_WINDOW && remaining > 0) {
            const pending = sim.pendingLaunch;
            sim.pendingLaunch = null;
            startPlayerCharge(sim, pending.callbacks, pending);
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // 2. PLAYER MOVEMENT, CLAY SLIDING, RECOVERY & SHOULDER COIL
    // -----------------------------------------------------------------------
    const activeShot = sim.pointPhase === 'rally' ? sim.shot : null;
    if (activeShot !== incoming) ball.exposure = 0;
    const timeToImpact = activeShot ? Math.max(0, activeShot.tFlight + activeShot.tPost - activeShot.elapsed) : 99;
    const isServePhase = sim.pointPhase === 'serve_prep' || sim.pointPhase === 'serve_toss';
    const serveFormation = isServePhase ? getServeFormation(sim) : null;

    players.forEach((p) => {
      const isChargedPlayer = Boolean(isChargingThisCourt && activeCharge && activeCharge.player === p);
      const pDt = isChargedPlayer ? rawDt : dt;
      const isReceiver = Boolean(activeShot && p === activeShot.receiver);
      const isServerNow = Boolean(serveFormation && p === serveFormation.server);

      p.timeSinceHit = (p.timeSinceHit || 0) + pDt;
      p.slideCooldown = Math.max(0, (p.slideCooldown || 0) - pDt);

      // Recovery to center: after ~0.26s follow-through window, hitter smoothly recovers toward center/lane bisector
      if (
        sim.pointPhase === 'rally' &&
        p.recoveryPending &&
        p.timeSinceHit >= 0.26 &&
        !isReceiver &&
        !isChargedPlayer &&
        !isLaunchingThisCourt
      ) {
        p.targetU = p.recoveryTargetU;
        p.targetV = p.recoveryTargetV;
        p.recoveryPending = false;
      }

      p.targetU = clamp(p.targetU, -PLAYER_MAX_U, PLAYER_MAX_U);
      p.targetV = clamp(p.targetV, -PLAYER_MAX_V, PLAYER_MAX_V);
      const du = p.targetU - p.u;
      const dv = p.targetV - p.v;
      const dist = Math.hypot(du, dv);

      // Smoothly blend net-ready posture (always 1 for doubles net role during active play, 0 during relaxed walk-back)
      const wantsNetStance =
        !p.walkBackMode &&
        !isServePhase &&
        (p.role === 'net' || (sim.court.mode === 'singles' && Math.abs(p.v) < 0.60));
      p.netStanceBlend = lerp(p.netStanceBlend || 0, wantsNetStance ? 1 : 0, Math.min(1, pDt * 6.5));

      let isAdjusting = false;

      // Detect clay slide trigger (ONLY during live rally / winner chase, NEVER during walk-back or serve)
      const canSlide =
        !p.cleaning &&
        !p.walkBackMode &&
        !isChargedPlayer &&
        !isLaunchingThisCourt &&
        (sim.pointPhase === 'rally' || sim.pointPhase === 'point_end') &&
        p.slideTimer <= 0 &&
        p.slideCooldown <= 0;

      if (canSlide) {
        const curSpd = Math.hypot(p.vx, p.vy);
        const fastWideArrival =
          isReceiver &&
          activeShot &&
          !activeShot.isVolley &&
          timeToImpact <= 0.38 &&
          timeToImpact >= 0.08 &&
          (curSpd > p.speed * 0.92 || Math.abs(p.vx) > p.speed * 0.74) &&
          (Math.abs(p.targetU) > 0.42 || dist > 0.14 || activeShot.isWinner);
        const hardCornerBrake =
          sim.pointPhase === 'rally' &&
          curSpd > p.speed * 1.04 &&
          dist < 0.14 &&
          (Math.abs(p.u) > 0.44 || Math.abs(p.v) > 0.86);
        if (fastWideArrival || hardCornerBrake) {
          startPlayerSlide(sim, p, Boolean(activeShot && activeShot.isWinner));
        }
      }

      if (isChargedPlayer && activeCharge) {
        // Plant smoothly into the strike spot over the first ~60% of the charge, then lock stance
        const ch = activeCharge;
        const chargeT = clamp(ch.elapsed / ch.chargeDuration, 0, 1);
        const moveT = smoothstep(0, 0.58, chargeT);
        const nextU = lerp(ch.startPlayerU, ch.contactTargetU, moveT);
        const nextV = lerp(ch.startPlayerV, ch.contactTargetV, moveT);
        p.vx = (nextU - p.u) / Math.max(rawDt, 0.001);
        p.vy = (nextV - p.v) / Math.max(rawDt, 0.001);
        const stepDist = Math.hypot(nextU - p.u, nextV - p.v);
        p.u = nextU;
        p.v = nextV;
        p.stepPhase += stepDist * 24;
        p.splitStepTimer = 0;
        p.splitStepHop = 0;
        p.slideTimer = 0;
        p.slideIntensity = 0;
      } else if (p.slideTimer > 0 && !p.walkBackMode && !isLaunchingThisCourt) {
        // Active clay slide: glide & brake along momentum vector, leaving scraped ribbon & dust plume
        p.slideTimer = Math.max(0, p.slideTimer - pDt);
        const slideProg = 1 - p.slideTimer / Math.max(0.05, p.slideDuration || 0.34);
        const rampIn = smoothstep(0, 0.14, slideProg);
        const rampOut = 1 - smoothstep(0.55, 1.0, slideProg);
        p.slideIntensity = clamp(rampIn * rampOut * 1.05, 0, 1);
        p.splitStepHop = lerp(p.splitStepHop || 0, 0, Math.min(1, pDt * 18));

        // Exponential clay friction along the slide vector
        const friction = Math.exp(-4.0 * pDt);
        p.slideVelU *= friction;
        p.slideVelV *= friction;

        let stepU = p.slideVelU * pDt;
        let stepV = p.slideVelV * pDt;

        // If sliding into a playable non-winner shot, steer gently into the hitting target so contact stays crisp
        // The pull ramps to 1 over the last ~0.3 s so the slide ends exactly on the stance the racket was solved for.
        if (isReceiver && activeShot && !activeShot.isWinner && timeToImpact > 0 && dist > 0.001) {
          const pull = Math.max(Math.min(1, pDt * 4.5) * 0.55, smoothstep(0, 1, 1 - timeToImpact / 0.30));
          const arrive = Math.min(1, pDt / Math.max(pDt, timeToImpact));
          stepU = lerp(stepU, du * arrive, pull);
          stepV = lerp(stepV, dv * arrive, pull);
        }

        const nextU = clamp(p.u + stepU, -PLAYER_MAX_U, PLAYER_MAX_U);
        const nextV = clamp(p.v + stepV, -PLAYER_MAX_V, PLAYER_MAX_V);
        p.vx = (nextU - p.u) / Math.max(pDt, 0.001);
        p.vy = (nextV - p.v) / Math.max(pDt, 0.001);
        p.u = nextU;
        p.v = nextV;

        // Emit warm terracotta clay dust plume while shoes scrape clay
        if (p.slideIntensity > 0.2) {
          p.slideDustAccum += pDt * (0.65 + p.slideIntensity * 1.35);
          while (p.slideDustAccum >= 0.034) {
            p.slideDustAccum -= 0.034;
            spawnSlideDust(sim, p, p.slideIntensity);
          }
        }

        if (p.slideTimer <= 0) {
        }
      } else if (isReceiver && p.splitStepTimer > 0 && !isLaunchingThisCourt && !p.walkBackMode) {
        // Phase 1 (Footwork): Split-step hop on opponent's hit before accelerating toward the ball
        p.splitStepTimer = Math.max(0, p.splitStepTimer - pDt);
        const hopProg = 1 - p.splitStepTimer / Math.max(0.05, p.splitStepDuration || 0.16);
        p.splitStepHop = Math.sin(clamp(hopProg, 0, 1) * Math.PI);
        p.vx *= Math.pow(0.72, dt * 60);
        p.vy *= Math.pow(0.72, dt * 60);
      } else if (dist > 0.004 && !isLaunchingThisCourt && p.timeSinceHit > pDt * 1.5) {
        // (the hitter stays planted on the frame the ball leaves the racket)
        p.splitStepHop = lerp(p.splitStepHop || 0, 0, Math.min(1, pDt * 18));

        let desiredSpeed;
        if (p.walkBackMode) {
          // Calm natural walking speed between points (never sprinting or sliding)
          desiredSpeed = Math.min(0.68, dist * 2.4);
        } else if (isServePhase) {
          desiredSpeed = Math.min(0.55, dist * 3.0);
        } else {
          // Phase 2 (Sprint) -> Phase 3 (1-2 short adjustment steps right before striking)
          const inAdjustZone =
            isReceiver && activeShot && !activeShot.isVolley && dist < 0.18 && timeToImpact < 0.44 && timeToImpact > 0.05;
          isAdjusting = inAdjustZone;

          if (isReceiver && activeShot && !activeShot.isWinner && timeToImpact <= 0.06) {
            // Last few frames: close whatever gap is left exactly at impact so the racket meets the ball
            desiredSpeed = Math.min(p.speed * 1.3, dist / Math.max(pDt, timeToImpact));
          } else if (isReceiver && timeToImpact > 0.06) {
            if (inAdjustZone) {
              // Controlled short adjustment steps to dial in swing spacing, settled right at the contact moment
              desiredSpeed = clamp(dist / Math.max(0.04, timeToImpact - 0.01), 0.28, p.speed * 1.3);
            } else {
              // Brisk sprint to arrive slightly early so adjustment steps are visible before contact
              const sprintBudget = Math.max(0.10, timeToImpact - 0.10);
              desiredSpeed = clamp(dist / sprintBudget, 0.42, p.speed * 1.65);
            }
          } else {
            // Crisp athletic recovery jog back toward center/lane bisector
            desiredSpeed = Math.min(p.speed * 0.96, dist * 3.4);
          }
        }

        const step = Math.min(dist, desiredSpeed * pDt);
        p.vx = (du / dist) * (step / Math.max(pDt, 0.001));
        p.vy = (dv / dist) * (step / Math.max(pDt, 0.001));
        p.u += (du / dist) * step;
        p.v += (dv / dist) * step;
        // Quicker cadence (shorter choppy steps) during adjustment phase, calm stride during walk-back
        p.stepPhase += step * (p.walkBackMode ? 19 : isAdjusting ? 46 : 26);

        const mAng = Math.atan2(p.vy, p.vx);
        let mDiff = mAng - p.moveAngle;
        while (mDiff > Math.PI) mDiff -= Math.PI * 2;
        while (mDiff < -Math.PI) mDiff += Math.PI * 2;
        p.moveAngle += mDiff * Math.min(1, pDt * 12);
      } else {
        p.splitStepHop = lerp(p.splitStepHop || 0, 0, Math.min(1, pDt * 18));
        p.vx *= Math.pow(0.80, dt * 60);
        p.vy *= Math.pow(0.80, dt * 60);
      }

      // Hard safety net: never let any movement branch carry a player into the dark stage edges
      p.u = clamp(p.u, -PLAYER_MAX_U, PLAYER_MAX_U);
      p.v = clamp(p.v, -PLAYER_MAX_V, PLAYER_MAX_V);

      if (p.slideTimer <= 0) {
        p.slideIntensity = lerp(p.slideIntensity || 0, 0, Math.min(1, pDt * 12));
        if (p.slideIntensity < 0.01) p.slideIntensity = 0;
      }

      p.adjustStepBlend = lerp(p.adjustStepBlend || 0, isAdjusting ? 1 : 0, Math.min(1, pDt * 14));

      const speedNorm = p.walkBackMode ? 1.55 : 1.35;
      const speedMag = clamp(Math.hypot(p.vx, p.vy) / speedNorm, 0, 1);
      p.strideBlend = lerp(p.strideBlend, p.slideIntensity > 0.25 ? 0.2 : speedMag, Math.min(1, pDt * 10));
      p.idlePhase += pDt * (p.walkBackMode ? 2.2 : 3.2 + speedMag * 2.0);

      // Facing orientation tailored to point phase
      let targetAngle;
      if (isChargedPlayer && activeCharge) {
        targetAngle = activeCharge.contactFacing;
      } else if (sim.pointPhase === 'point_reset' && dist > 0.07) {
        // Look naturally where walking while heading back to serve/receive mark
        targetAngle = Math.atan2(dv, du * 0.58);
      } else if (sim.pointPhase === 'point_reset' || sim.pointPhase === 'point_pause') {
        targetAngle = p.side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
      } else if (isServePhase && serveFormation) {
        if (isServerNow) {
          // Face diagonally toward the receiver's service box
          const boxU = -p.side * sim.serveSide * 0.32;
          const boxV = -p.side * 0.42;
          targetAngle = Math.atan2(boxV - p.v, (boxU - p.u) * 0.52);
        } else {
          targetAngle = Math.atan2(serveFormation.server.v - p.v, (serveFormation.server.u - p.u) * 0.45);
        }
      } else {
        targetAngle = Math.atan2(ball.v - p.v, (ball.u - p.u) * 0.45);
      }
      let diff = targetAngle - p.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.facing +=
        diff *
        (isChargedPlayer
          ? smoothstep(0, 0.58, clamp(activeCharge.elapsed / activeCharge.chargeDuration, 0, 1))
          : Math.min(1, pDt * (p.walkBackMode ? 5.5 : 8.5)));

      // Shot wind-up & visible shoulder turn (starts ~0.65s before impact!)
      if (isChargedPlayer && activeCharge) {
        const ch = activeCharge;
        if (!ch.hitstopTriggered) {
          const chargeT = clamp(ch.elapsed / ch.chargeDuration, 0, 1);
          if (chargeT < CHARGE_STRIKE_START) {
            const windT = chargeT / CHARGE_STRIKE_START;
            p.prepAmount = clamp(0.32 + windT * 0.68, 0, 1);
            p.prepTurn = clamp(0.45 + windT * 0.55, 0, 1);
            p.prepSide = p.swingSide;
            p.swingTimer = 0;
          } else {
            // Whip smoothly from full backswing right into square ball contact at chargeT = 1
            const strikeT = clamp((chargeT - CHARGE_STRIKE_START) / (1 - CHARGE_STRIKE_START), 0, 1);
            const strikeProg = SWING_CONTACT_PROGRESS * Math.pow(strikeT, 1.5);
            p.prepAmount = 0;
            p.prepTurn = 0;
            p.swingTimer = p.swingDuration * (1 - strikeProg);
          }
        }
      } else if (isReceiver && timeToImpact < 0.65 && !isLaunchingThisCourt && !p.walkBackMode) {
        const prepWindow = activeShot && activeShot.isVolley ? 0.42 : 0.65;
        const prepRaw = clamp(1 - timeToImpact / prepWindow, 0, 1);
        const contactWindow = p.swingDuration * SWING_CONTACT_PROGRESS;
        const swingRaw = contactWindow > 0 ? clamp(1 - timeToImpact / contactWindow, 0, 1) : 0;
        p.prepSide = p.swingSide;
        // Square up to the net over the last ~0.3 s: the stance solve assumes this exact facing at contact.
        if (activeShot && !activeShot.isWinner) {
          const contactFacing = p.side === -1 ? Math.PI * 0.5 : -Math.PI * 0.5;
          let fDiff = contactFacing - p.facing;
          while (fDiff > Math.PI) fDiff -= Math.PI * 2;
          while (fDiff < -Math.PI) fDiff += Math.PI * 2;
          p.facing += fDiff * smoothstep(0, 1, (1 - timeToImpact / 0.30) * 1.15);
        }
        p.forwardSwingActive = swingRaw > 0;
        p.forwardSwingT = p.forwardSwingActive ? smoothstep(0, 1, swingRaw) : 0;
        if (p.forwardSwingActive) {
          const forwardT = smoothstep(0, 1, swingRaw);
          p.swingTimer = p.swingDuration * (1 - SWING_CONTACT_PROGRESS * forwardT);
          p.prepAmount = lerp(p.prepAmount, 0, forwardT);
          p.prepTurn = lerp(p.prepTurn || 0, 0, forwardT);
        } else {
          // Start coiling shoulders immediately as ball approaches (~0.65s out)
          p.prepTurn = smoothstep(0.0, 0.78, prepRaw);
          p.prepAmount = p.splitStepTimer <= 0 ? smoothstep(0.04, 0.90, prepRaw) : p.prepTurn * 0.35;
        }
      } else {
        p.forwardSwingActive = false;
        p.forwardSwingT = 0;
        p.prepAmount = Math.max(0, p.prepAmount - pDt * 4.5);
        p.prepTurn = Math.max(0, (p.prepTurn || 0) - pDt * 4.2);
      }

      // The launch frame (timeSinceHit was just reset) shows the racket exactly at contact: do not advance it yet.
      if (p.swingTimer > 0 && !isChargedPlayer && !p.forwardSwingActive && p.timeSinceHit > pDt * 1.5 && !(isServerNow && sim.pointPhase === 'serve_toss')) {
        p.swingTimer = Math.max(0, p.swingTimer - pDt);
        if (p.swingTimer <= 0) {
          p.isServeSwing = false;
          if (p.servePose === 'swing') p.servePose = null;
        }
      }

      // Dynamic shoulder unit-turn & explosive uncoil through contact:
      // Unmistakably visible sideways shoulder coil (0.78–0.92 rad) from overhead drone view
      const hand = p.handedness || 1;
      const isForehand = (p.swingSide || 1) * hand > 0;
      const coilMag = p.isServeSwing
        ? 0.90
        : p.isVolleyStroke
          ? 0.48
          : isForehand
            ? 0.86
            : 0.90;
      const finishMag = p.isServeSwing ? -0.60 : p.isVolleyStroke ? -0.28 : -0.58;

      let targetTwist = 0;
      if (p.walkBackMode) {
        targetTwist = 0;
      } else if (isServerNow && (p.servePose === 'toss' || p.servePose === 'trophy')) {
        const loadT = p.servePose === 'toss' ? 0.35 + p.servePoseT * 0.55 : 0.90 + p.servePoseT * 0.10;
        targetTwist = hand * lerp(0, 0.88, clamp(loadT, 0, 1));
      } else if (isServerNow && p.servePose === 'bounce') {
        targetTwist = hand * 0.24 * smoothstep(0.4, 1.0, p.servePoseT || 0);
      } else if (p.swingTimer > 0) {
        const prog = getSwingProgress(p);
        // Explosive uncoil whipping shoulders right through impact into follow-through
        const uncoil = 1 - Math.pow(1 - prog, 2.8);
        targetTwist = (p.isServeSwing ? hand : p.swingSide) * lerp(coilMag, finishMag, uncoil);
      } else if ((p.prepTurn || 0) > 0.01 || p.prepAmount > 0.01) {
        const turnBlend = Math.max(p.prepTurn || 0, p.prepAmount);
        targetTwist = (p.prepSide || p.swingSide) * lerp(0, coilMag, turnBlend);
      }
      p.torsoTwist = lerp(p.torsoTwist, targetTwist, Math.min(1, pDt * 15));
      if (p.forwardSwingT > 0 && !isChargedPlayer) {
        p.torsoTwist = lerp(p.torsoTwist, getContactTorsoTwist(p), p.forwardSwingT);
      } else if (isServerNow && p.isServeSwing && sim.pointPhase === 'serve_toss') {
        p.torsoTwist = lerp(p.torsoTwist, getContactTorsoTwist(p), clamp(getSwingProgress(p) / SWING_CONTACT_PROGRESS, 0, 1));
      }

      // Spring-damped ponytail follow-through driven by lateral movement + torso whip
      const latVel = -Math.sin(p.facing) * p.vx + Math.cos(p.facing) * p.vy;
      const targetTail = clamp(-latVel * 0.55 - p.torsoTwist * 0.85, -0.95, 0.95);
      const springForce = (targetTail - p.ponytailSwing) * 42;
      p.ponytailVel = (p.ponytailVel + springForce * pDt) * Math.exp(-6.5 * pDt);
      p.ponytailSwing = clamp(p.ponytailSwing + p.ponytailVel * pDt, -1.05, 1.05);
    });

    // -----------------------------------------------------------------------
    // 3. CLAY DUST, SLIDE PLUMES, SCUFFS & PERSISTENT SLIDE TRACKS
    // -----------------------------------------------------------------------
    for (let i = sim.dust.length - 1; i >= 0; i--) {
      const d = sim.dust[i];
      d.life += dt;
      d.u += d.du * dt;
      d.v += d.dv * dt;
      d.du *= Math.pow(0.94, dt * 60);
      d.dv *= Math.pow(0.94, dt * 60);
      if (d.life >= d.maxLife) sim.dust.splice(i, 1);
    }

    for (let i = sim.dustPuffs.length - 1; i >= 0; i--) {
      const d = sim.dustPuffs[i];
      d.life += dt;
      d.u += d.du * dt;
      d.v += d.dv * dt;
      d.du *= Math.pow(0.91, dt * 60);
      d.dv *= Math.pow(0.91, dt * 60);
      if (d.life >= d.maxLife) sim.dustPuffs.splice(i, 1);
    }

    for (let i = sim.scuffs.length - 1; i >= 0; i--) {
      sim.scuffs[i].life += dt;
      if (sim.scuffs[i].life >= sim.scuffs[i].maxLife) sim.scuffs.splice(i, 1);
    }

  }

  // =========================================================================
  // RENDERING â€” 3D-PROJECTED PHOTOGRAPHIC OVERHEAD PLAYERS & MATCHED SHADOWS
  // =========================================================================

  // Cached soft-gradient sprites: a radial gradient rendered once over the unit square [-1,1]^2 at full alpha.
  // Drawing it with globalAlpha = particle alpha is equivalent to building a new CanvasGradient per particle,
  // without allocating gradient objects every frame.
  const SOFT_SPRITE_SIZE = 128;
  function createSoftSprite(focusX, focusR, stops) {
    const S = SOFT_SPRITE_SIZE;
    const half = S / 2;
    const sprite = document.createElement('canvas');
    sprite.width = S;
    sprite.height = S;
    const sctx = sprite.getContext('2d');
    const g = sctx.createRadialGradient((1 + focusX) * half, half, focusR * half, half, half, half);
    stops.forEach(([offset, color]) => g.addColorStop(offset, color));
    sctx.fillStyle = g;
    sctx.fillRect(0, 0, S, S);
    return sprite;
  }
  let footprintDustSprite = null;
  let footprintCoreSprite = null;
  let scuffSprite = null;
  let bounceDustSprite = null;
  let slideDustSprite = null;
  let dragDustSprite = null;
  let stanceAoSprite = null;
  let headShadowSprite = null;
  let brimShadowSprite = null;
  let racketPenumbraSprite = null;
  function ensureSoftSprites() {
    if (footprintDustSprite) return;
    footprintDustSprite = createSoftSprite(0.08, 0.08, [[0, 'rgba(228, 170, 126, 1)'], [0.55, 'rgba(220, 158, 114, 0.5)'], [1, 'rgba(220, 158, 114, 0)']]);
    footprintCoreSprite = createSoftSprite(0, 0.05, [[0, 'rgba(112, 52, 28, 1)'], [0.6, 'rgba(118, 56, 32, 0.47)'], [1, 'rgba(118, 56, 32, 0)']]);
    scuffSprite = createSoftSprite(0, 0.1, [[0, 'rgba(232, 182, 142, 1)'], [1, 'rgba(232, 182, 142, 0)']]);
    bounceDustSprite = createSoftSprite(0, 0, [[0, 'rgba(226, 162, 120, 1)'], [1, 'rgba(226, 162, 120, 0)']]);
    slideDustSprite = createSoftSprite(0, 0, [[0, 'rgba(228, 154, 106, 1)'], [0.55, 'rgba(210, 132, 86, 0.55)'], [1, 'rgba(196, 114, 72, 0)']]);
    dragDustSprite = createSoftSprite(0, 0, [[0, 'rgba(224, 158, 114, 1)'], [1, 'rgba(224, 158, 114, 0)']]);
    stanceAoSprite = createSoftSprite(0, 0.11, [[0, 'rgba(20, 7, 3, 0.28)'], [0.6, 'rgba(20, 7, 3, 0.12)'], [1, 'rgba(20, 7, 3, 0)']]);
    headShadowSprite = createSoftSprite(0, 0.21, [[0, 'rgba(28, 10, 4, 1)'], [0.62, 'rgba(28, 10, 4, 0.72)'], [1, 'rgba(28, 10, 4, 0)']]);
    brimShadowSprite = createSoftSprite(0, 0.25, [[0, 'rgba(28, 10, 4, 0.86)'], [0.65, 'rgba(28, 10, 4, 0.45)'], [1, 'rgba(28, 10, 4, 0)']]);
    racketPenumbraSprite = createSoftSprite(0, 0.55, [[0, 'rgba(28, 10, 4, 0.24)'], [0.7, 'rgba(28, 10, 4, 0.14)'], [1, 'rgba(28, 10, 4, 0)']]);
  }
  // Draws a sprite over the unit square of the current transform with the given alpha (restores globalAlpha).
  function drawSoftSprite(sprite, alpha) {
    if (!(alpha > 0.0005)) return;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = prev * Math.min(1, alpha);
    ctx.drawImage(sprite, -1, -1, 2, 2);
    ctx.globalAlpha = prev;
  }
  function drawSoftSpriteAt(sprite, x, y, r, alpha) {
    if (!(alpha > 0.0005) || !(r > 0)) return;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = prev * Math.min(1, alpha);
    ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = prev;
  }

  function drawClayFootprint(x, y, angle, scale, opacity) {
    ensureSoftSprites();
    // Diffuse, organic clay scuff / slide / scrape mark instead of a crisp shoe-sole stamp.
    // Deterministic hash from position/angle so resizes reproduce identical natural wear.
    const h1 = Math.abs(Math.sin(x * 12.9898 + y * 78.233 + angle * 43.17) * 43758.5453) % 1;
    const h2 = Math.abs(Math.sin(x * 39.346 + y * 11.135 + angle * 17.91) * 24634.6345) % 1;
    const len = lerp(7.5, 13.5, h1);
    const wid = lerp(2.6, 4.4, h2);
    const op = clamp(opacity, 0, 1);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);

    // 1. Soft feathered dusty clay smear (bright dry kicked-up terracotta dust)
    ctx.save();
    ctx.scale(len, wid);
    drawSoftSprite(footprintDustSprite, 0.20 * op);
    ctx.restore();

    // 2. Faint compressed/scraped darker clay core along the slide track
    ctx.save();
    ctx.translate(-len * 0.12, (h2 - 0.5) * 0.7);
    ctx.scale(len * 0.68, wid * 0.52);
    drawSoftSprite(footprintCoreSprite, 0.17 * op);
    ctx.restore();

    // 3. Wispy pushed-clay crescent at the braking end + faint feathered drag streaks
    ctx.lineCap = 'round';
    ctx.strokeStyle = `rgba(232, 178, 134, ${(0.20 * op).toFixed(3)})`;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(len * 0.18, -wid * 0.42);
    ctx.quadraticCurveTo(len * 0.62, (h1 - 0.5) * wid * 0.4, len * 0.44, wid * 0.52);
    ctx.stroke();

    ctx.strokeStyle = `rgba(218, 158, 114, ${(0.14 * op).toFixed(3)})`;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(-len * 0.58, -wid * 0.20);
    ctx.quadraticCurveTo(-len * 0.05, -wid * 0.32, len * 0.36, -wid * 0.12);
    ctx.moveTo(-len * 0.44, wid * 0.24);
    ctx.quadraticCurveTo(len * 0.02, wid * 0.14, len * 0.48, wid * 0.28);
    ctx.stroke();

    ctx.restore();
  }

  function prepareAndRenderCourtGround(sim, w, h) {
    const { court, players, dust, dustPuffs, scuffs } = sim;
    const scale = w / 1600;
    ensureSoftSprites();

    // 1. Subtle fading clay scuff smears from live bounces/stops
    scuffs.forEach((s) => {
      const { nx, ny } = courtToNorm(court, s.u, s.v);
      const fade = 1 - s.life / s.maxLife;
      ctx.save();
      ctx.translate(nx * w, ny * h);
      ctx.rotate(s.angle);
      // Compacted clay at first contact, pale displaced grit at the far lip.
      ctx.scale(6 * scale, 2.8 * scale);
      drawSoftSprite(footprintCoreSprite, fade * 0.58);
      ctx.translate(0.94, 0);
      drawSoftSprite(scuffSprite, fade * 0.44);
      ctx.restore();
    });

    // 2. Terracotta clay bounce dust puffs
    dust.forEach((d) => {
      const { nx, ny } = courtToNorm(court, d.u, d.v);
      const t = d.life / d.maxLife;
      const sunMod = lerp(0.52, 1.0, sampleSunFactor(nx, ny));
      const alpha = (1 - t) * 0.5 * sunMod;
      const r = (d.size + t * 8) * scale;
      drawSoftSpriteAt(bounceDustSprite, nx * w, ny * h, r, alpha);
    });

    // 2.5. Rich warm terracotta clay slide dust plumes trailing behind sliding shoes
    if (dustPuffs && dustPuffs.length > 0) {
      for (let i = 0; i < dustPuffs.length; i++) {
        const d = dustPuffs[i];
        const { nx, ny } = courtToNorm(court, d.u, d.v);
        const t = clamp(d.life / Math.max(0.05, d.maxLife), 0, 1);
        const sunMod = lerp(0.50, 1.0, sampleSunFactor(nx, ny));
        const alpha = (1 - t) * (1 - t * 0.35) * (d.alpha || 0.34) * sunMod;
        const r = (d.size + t * 6.8) * scale;
        const dx = nx * w;
        const dy = ny * h;
        drawSoftSpriteAt(slideDustSprite, dx, dy, r, alpha);
      }
    }

    // Build unified 3D poses once per frame (shared by both shadow & body for exact grounding)
    const pScale = scale * PLAYER_SCALE;
    const renderItems = players
      .map((p) => {
        const { nx, ny } = courtToNorm(court, p.u, p.v);
        const px = nx * w;
        const py = ny * h;
        const sunFactor = sampleSunFactor(nx, ny);
        return { p, px, py, sunFactor, pose: computePlayerPose(p, px, py, pScale) };
      })
      .sort((a, b) => a.py - b.py);

    // 3. Contact AO + sun-masked feathered afternoon cast shadows
    renderItems.forEach((item) => drawPlayerShadow(item.p, item.pose, pScale, item.sunFactor));

    // 3.5. Subtle ground-plane light reflection anchored at the racket-ball impact point
    if (activeCharge && activeCharge.courtId === court.id && sim.shot) {
      const { nx: sNx, ny: sNy } = courtToNorm(court, sim.shot.strikeU, sim.shot.strikeV);
      drawPlayerChargeGround(sNx * w, sNy * h, scale, activeCharge);
    }

    return { sim, scale, pScale, renderItems };
  }

  function renderCourtForeground(entry, w, h) {
    const { sim, scale, pScale, renderItems } = entry;
    const { court, ball } = sim;

    // 4.5. Energized white-hot racket highlight on the charging player
    if (activeCharge && activeCharge.courtId === court.id) {
      const chargedItem = renderItems.find((item) => item.p === activeCharge.player);
      if (chargedItem) {
        drawPlayerChargeRacketGlow(chargedItem.pose, pScale, activeCharge);
      }
    }

    // 5. Normal rally / serve-toss / dead ball (hidden during sky-launch or walk-back pick-up)
    if (!sim.hideBall && (!activeLaunch || activeLaunch.courtId !== court.id)) {
      drawBall(court, ball, w, h, scale);
    }
  }

  function renderCourtSim(sim, w, h) {
    const entry = prepareAndRenderCourtGround(sim, w, h);
    entry.renderItems.forEach((item) => drawPlayerBody(item.p, item.pose, entry.pScale, item.sunFactor));
    renderCourtForeground(entry, w, h);
  }

  function drawPlayerChargeGround(px, py, scale, ch) {
    const chargeT = clamp(ch.elapsed / ch.chargeDuration, 0, 1);
    const inHitstop = ch.elapsed >= ch.chargeDuration;
    const ramp = smoothstep(0, 0.28, chargeT);

    ctx.save();

    // Subtle luminous white ground glow right beneath the player's stance
    const auraR = lerp(34, 20, chargeT) * scale;
    const auraGrad = ctx.createRadialGradient(px, py, 2 * scale, px, py, auraR);
    auraGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.26 * ramp + (inHitstop ? 0.14 : 0)).toFixed(3)})`);
    auraGrad.addColorStop(0.55, `rgba(255, 252, 240, ${(0.10 * ramp).toFixed(3)})`);
    auraGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = auraGrad;
    ctx.beginPath();
    ctx.arc(px, py, auraR, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawPlayerChargeRacketGlow(pose, scale, ch) {
    const chargeT = clamp(ch.elapsed / ch.chargeDuration, 0, 1);
    const inHitstop = ch.elapsed >= ch.chargeDuration;
    const cHead = pose.projCam(pose.racketHead);
    const glowR = lerp(6, 11, chargeT) * scale + (inHitstop ? 4 * scale : 0);
    const alpha = clamp(chargeT * 0.42 + (inHitstop ? 0.18 : 0), 0, 0.7);

    ctx.save();
    const g = ctx.createRadialGradient(cHead.x, cHead.y, 0.5 * scale, cHead.x, cHead.y, glowR);
    g.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(3)})`);
    g.addColorStop(0.5, `rgba(255, 252, 236, ${(alpha * 0.35).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cHead.x, cHead.y, glowR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function getSwingProgress(p) {
    if (p.swingTimer <= 0 || p.swingDuration <= 0) return 0;
    return clamp(1 - p.swingTimer / p.swingDuration, 0, 1);
  }

  // Returns dominant-hand racket arm angle relative to facing (+ = anatomical right, - = anatomical left).
  // Mirrored cleanly for left-handers (handedness = -1), with compact punchy arc for volleys,
  // overhead serve trophy/whip arc, relaxed walk-back carry, and distinct ready angles.
  function getSwingAngle(p) {
    const hand = p.handedness || 1;
    if ((p.walkBackMode || p.pointReaction) && !p.cleaning) {
      // Keep the racket low and close to the body during the walk-back and point reaction.
      // The winner's raised fist is the free hand; the racket hand stays relaxed.
      return (0.12 + Math.sin(p.stepPhase) * 0.06 * (p.strideBlend || 0)) * hand;
    }
    if (p.servePose === 'toss' && !p.cleaning) {
      return lerp(0.55, 2.05, smoothstep(0, 1, p.servePoseT || 0)) * hand;
    }
    if (p.servePose === 'trophy' && !p.cleaning) {
      return lerp(2.05, 2.42, smoothstep(0, 1, p.servePoseT || 0)) * hand;
    }
    if (p.isServeSwing && p.swingTimer > 0 && !p.cleaning) {
      const progress = getSwingProgress(p);
      const ease = 1 - Math.pow(1 - progress, 2.6);
      return lerp(2.42, -1.25, ease) * hand;
    }

    const isForehand = (p.swingSide || 1) * hand > 0;
    const isVolley = Boolean(p.isVolleyStroke);
    const netStance = p.netStanceBlend || 0;
    const readyAng = lerp(0.32, 0.08, netStance) * hand;

    const backswing = (isVolley ? (isForehand ? 1.02 : -0.96) : isForehand ? 2.02 : -1.78) * hand;
    const followThrough = (isVolley ? (isForehand ? -0.45 : 0.52) : isForehand ? -1.16 : 1.32) * hand;

    if (p.swingTimer > 0) {
      const progress = getSwingProgress(p);
      const ease = 1 - Math.pow(1 - progress, 2.5);
      return lerp(backswing, followThrough, ease);
    }
    if (p.prepAmount > 0) {
      return lerp(readyAng, backswing, p.prepAmount);
    }
    return readyAng;
  }

  // Computes a complete 3D articulated tennis skeleton in world-pixel coordinates
  // relative to ground origin (px, py), plus camera & sun-shadow projections.
  function computePlayerPose(p, px, py, scale) {
    const hs = (p.heightScale || 1.0) * scale;
    const legS = (p.legScale || 1.0) * hs;
    const torsoS = (p.torsoScale || 1.0) * hs;
    const hand = p.handedness || 1;
    const f = p.facing;
    const fx = Math.cos(f);
    const fy = Math.sin(f);
    // Right vector relative to player facing
    const rx = -fy;
    const ry = fx;

    const isPointReaction = Boolean(p.pointReaction && !p.cleaning);
    const reactionAge = isPointReaction ? Math.max(0, p.pointReactionAge || 0) : 0;
    const reactionRelax = isPointReaction ? smoothstep(0, 0.25, reactionAge) : 1;
    const swing = isPointReaction && p.pointReactionStartSwingAngle != null
      ? lerp(p.pointReactionStartSwingAngle, getSwingAngle(p), reactionRelax)
      : getSwingAngle(p);
    const rSide = p.swingSide || 1;
    const isForehand = rSide * hand > 0;
    const isVolley = Boolean(p.isVolleyStroke);
    const isWalkingBack = Boolean(p.walkBackMode && !p.cleaning);
    // Rise quickly into the fist pump, then return to the relaxed pose by ~0.6 s.
    const reactionBlend = isPointReaction && p.pointReaction === 'winner'
      ? smoothstep(0, 0.14, reactionAge) * (1 - smoothstep(0.14, 0.68, reactionAge))
      : 0;
    const servePose = !p.cleaning ? p.servePose : null;
    const isServingLoad = servePose === 'toss' || servePose === 'trophy';
    const isServeSwing = Boolean(!p.cleaning && p.isServeSwing && p.swingTimer > 0);
    const slideI = p.cleaning || isWalkingBack ? 0 : clamp(p.slideIntensity || 0, 0, 1);

    const netStance = isWalkingBack ? 0 : p.netStanceBlend || 0;
    const readyT = isWalkingBack || isServingLoad
      ? 0
      : 1 - clamp(Math.max(p.prepAmount, (p.prepTurn || 0) * 0.85) + (p.swingTimer > 0 ? 1 : 0), 0, 1);
    const netReady = netStance * readyT;

    const sb = p.strideBlend;
    const adj = p.adjustStepBlend || 0;
    const hopZ = (p.splitStepHop || 0) * 3.2 * hs;
    const idleBob = Math.sin(p.idlePhase) * (isWalkingBack ? 0.35 : 0.65) * (1 - sb * 0.6);
    const runBob = Math.abs(Math.sin(p.stepPhase)) * ((isWalkingBack ? 0.65 : 1.4) * (1 - adj * 0.45)) * sb * (1 - slideI * 0.85);

    // Lunge / wide-stride / push-off / clay-slide factor:
    // From drone altitude, legs & shoes tuck neatly beneath shoulders/hips during idle, ready,
    // and relaxed walking, and extend unmistakably during sprints, clay slides, wide lunges, or hard push-offs.
    const swingProgNow = getSwingProgress(p);
    const swingPush = p.swingTimer > 0 ? Math.sin(swingProgNow * Math.PI) : 0;
    const cleanPhase = p.cleaning ? (p.cleaningPhase || 'spiral') : null;
    const isCleanPulling = p.cleaning && (cleanPhase === 'spiral' || cleanPhase === 'parkNet');
    const isCleanSweeping = p.cleaning && cleanPhase === 'lines';
    const isCleanAdmiring = p.cleaning && (cleanPhase === 'admire' || cleanPhase === 'resetFade');

    const lungeFactor = p.cleaning
      ? (isCleanAdmiring ? 0.08 : clamp(0.26 + sb * 0.20, 0.22, 0.48))
      : isWalkingBack
        ? clamp(0.14 + sb * 0.24, 0.10, 0.38)
        : clamp(
            smoothstep(0.36, 0.90, sb) * 0.88 +
              (p.splitStepHop || 0) * 0.48 +
              smoothstep(0.30, 0.95, Math.max(p.prepAmount, p.prepTurn || 0)) * 0.44 +
              swingPush * 0.42 +
              slideI * 0.96,
            0,
            1
          );

    // Compact overhead stance at rest/jog; opens into wider athletic base on net split-step, lunge, or clay slide
    const baseStance = lerp(3.0, 5.4, lungeFactor) + netReady * 1.1 + (p.splitStepHop || 0) * 1.0;
    const stanceHalf = lerp(baseStance, lerp(2.8, 4.1, lungeFactor), sb) * scale;
    const mCos = Math.cos(p.moveAngle);
    const mSin = Math.sin(p.moveAngle);
    const stepSin = Math.sin(p.stepPhase);
    // Stride stays compact beneath shoulders while jogging; opens cleanly during sprints & lunges
    const strideBase = p.cleaning ? 4.6 : isWalkingBack ? 4.2 : lerp(2.6, 8.6, lungeFactor);
    const strideLen = strideBase * (p.legScale || 1.0) * lerp(1.0, 0.48, adj) * sb * scale;

    // Left (-1) and Right (+1) feet on clay (with split-step hop & running lift)
    let footLiftL = Math.max(0, stepSin) * lerp(2.6, 5.2, lungeFactor) * lerp(1.0, 0.55, adj) * sb * legS + hopZ;
    let footLiftR = Math.max(0, -stepSin) * lerp(2.6, 5.2, lungeFactor) * lerp(1.0, 0.55, adj) * sb * legS + hopZ;

    // Subtle front/back stagger in ready stance (tucked close to center of mass)
    const staggerMag = isServingLoad ? 2.8 : lerp(0.85, 1.85, lungeFactor);
    const readyStaggerL = -staggerMag * hand * (1 - sb) * scale;
    const readyStaggerR = staggerMag * hand * (1 - sb) * scale;

    let footL = {
      x: -rx * stanceHalf + mCos * (stepSin * strideLen) + fx * readyStaggerL,
      y: -ry * stanceHalf + mSin * (stepSin * strideLen) + fy * readyStaggerL,
      z: footLiftL,
    };
    let footR = {
      x: rx * stanceHalf - mCos * (stepSin * strideLen) + fx * readyStaggerR,
      y: ry * stanceHalf - mSin * (stepSin * strideLen) + fy * readyStaggerR,
      z: footLiftR,
    };

    // Clay slide stance: planted lead leg visibly extended out ahead along (slideDirX, slideDirY)
    // flat on clay (z = 0), with trailing leg bracing behind so the slide reads unmistakably from overhead!
    let slideLeadFoot = 0; // -1 = left lead, +1 = right lead, 0 = none
    let slideShoeAngle = f;
    if (slideI > 0.02) {
      const sdx = p.slideDirX || fx;
      const sdy = p.slideDirY || fy;
      const spx = -sdy;
      const spy = sdx;
      const dotRight = sdx * rx + sdy * ry;
      const leadIsRight = dotRight >= 0;
      slideLeadFoot = leadIsRight ? 1 : -1;
      const slideAng = Math.atan2(sdy, sdx);
      // Braking shoe edges slightly across the slide line to plow clay
      slideShoeAngle = slideAng + (leadIsRight ? -0.62 : 0.62);

      const legScaleNow = p.legScale || 1.0;
      const leadExt = 9.4 * legScaleNow * scale;
      const trailExt = -5.6 * legScaleNow * scale;
      const latBrace = 2.4 * scale;

      const leadTarget = {
        x: sdx * leadExt + spx * latBrace * slideLeadFoot,
        y: sdy * leadExt + spy * latBrace * slideLeadFoot,
        z: 0,
      };
      const trailTarget = {
        x: sdx * trailExt - spx * latBrace * 1.15 * slideLeadFoot,
        y: sdy * trailExt - spy * latBrace * 1.15 * slideLeadFoot,
        z: 0.45 * legS,
      };

      const blend = smoothstep(0.02, 0.72, slideI);
      if (leadIsRight) {
        footR = {
          x: lerp(footR.x, leadTarget.x, blend),
          y: lerp(footR.y, leadTarget.y, blend),
          z: lerp(footR.z, leadTarget.z, blend),
        };
        footL = {
          x: lerp(footL.x, trailTarget.x, blend),
          y: lerp(footL.y, trailTarget.y, blend),
          z: lerp(footL.z, trailTarget.z, blend),
        };
      } else {
        footL = {
          x: lerp(footL.x, leadTarget.x, blend),
          y: lerp(footL.y, leadTarget.y, blend),
          z: lerp(footL.z, leadTarget.z, blend),
        };
        footR = {
          x: lerp(footR.x, trailTarget.x, blend),
          y: lerp(footR.y, trailTarget.y, blend),
          z: lerp(footR.z, trailTarget.z, blend),
        };
      }
    }

    // Athletic crouch lowers pelvis for net ready stance, windup & low braking clay slide;
    // upright relaxed posture during walk-back and serve trophy load
    const crouch = p.cleaning
      ? (isCleanPulling ? 0.85 : isCleanSweeping ? 1.05 : 0.25) * legS
      : isWalkingBack
        ? (0.35 + idleBob * 0.25) * legS
        : isServingLoad
          ? (0.8 + (servePose === 'trophy' ? 1.5 * (p.servePoseT || 0) : 0)) * legS
          : (1.5 + netReady * 2.2 + Math.max(p.prepAmount, (p.prepTurn || 0) * 0.75) * 2.1 + slideI * 2.8 + idleBob * 0.5) * legS;
    const pelvZ = 22.8 * legS - crouch + runBob * legS + hopZ;
    const pelvForward = (p.cleaning ? (isCleanPulling ? 0.9 : 0.6) : isWalkingBack ? 0.45 : 0.7 + netReady * 0.8 + p.prepAmount * 0.8) * scale;
    // During a clay slide, center of mass leans slightly back against the sliding momentum so the lead leg extends visibly out!
    const slideLeanX = slideI > 0.02 ? -(p.slideDirX || 0) * 1.9 * slideI * scale : 0;
    const slideLeanY = slideI > 0.02 ? -(p.slideDirY || 0) * 1.9 * slideI * scale : 0;
    const pelvis = {
      x: fx * pelvForward + slideLeanX * 0.65,
      y: fy * pelvForward + slideLeanY * 0.65,
      z: pelvZ,
    };

    const hipHalf = p.hipW * scale;
    const hipL = { x: pelvis.x - rx * hipHalf * 0.68, y: pelvis.y - ry * hipHalf * 0.68, z: pelvZ };
    const hipR = { x: pelvis.x + rx * hipHalf * 0.68, y: pelvis.y + ry * hipHalf * 0.68, z: pelvZ };

    // Bent knees tucked under hips unless lunging / sprinting / clay-sliding
    const kneeBend = (lerp(0.95, 2.6, lungeFactor) + netReady * 1.4 + slideI * 1.1) * scale;
    const kneeL = {
      x: lerp(footL.x, hipL.x, 0.56) + fx * kneeBend,
      y: lerp(footL.y, hipL.y, 0.56) + fy * kneeBend,
      z: lerp(footL.z, pelvZ, 0.52) + 1.1 * legS,
    };
    const kneeR = {
      x: lerp(footR.x, hipR.x, 0.56) + fx * kneeBend,
      y: lerp(footR.y, hipR.y, 0.56) + fy * kneeBend,
      z: lerp(footR.z, pelvZ, 0.52) + 1.1 * legS,
    };

    // Visible shoulder unit-turn with subtle hip-shoulder separation (waist turns ~52% of shoulder coil)
    const torsoAngle = f + p.torsoTwist;
    const tfx = Math.cos(torsoAngle);
    const tfy = Math.sin(torsoAngle);
    const trx = -tfy;
    const try_ = tfx;

    const waistAngle = f + p.torsoTwist * 0.52;
    const wrx = -Math.sin(waistAngle);
    const wry = Math.cos(waistAngle);

    // Groundsman leans subtly forward into pulling the 2m drag net or pushing the line broom;
    // server opens chest slightly upward in trophy pose; sliding player counter-leans against skid
    const leanFwd = (
      p.cleaning
        ? (isCleanPulling ? 2.25 + sb * 0.75 : isCleanSweeping ? 2.0 + sb * 0.5 : 0.55)
        : isWalkingBack
          ? 0.55 + sb * 0.35
          : isServingLoad
            ? lerp(0.9, -0.85, servePose === 'trophy' ? 0.5 + (p.servePoseT || 0) * 0.5 : (p.servePoseT || 0) * 0.5)
            : 1.4 + sb * 0.9 + netReady * 1.9 + p.prepAmount * 0.75
    ) * scale;
    const waist = {
      x: pelvis.x + fx * (leanFwd * 0.45) + slideLeanX * 0.35,
      y: pelvis.y + fy * (leanFwd * 0.45) + slideLeanY * 0.35,
      z: pelvZ + 6.4 * torsoS,
    };
    const chest = {
      x: pelvis.x + fx * leanFwd + slideLeanX,
      y: pelvis.y + fy * leanFwd + slideLeanY,
      z: pelvZ + 14.8 * torsoS,
    };

    // Broad, unmistakable top-down shoulder width (rotates cleanly with full unit-turn torsoAngle!)
    const shHalf = p.shoulderW * 1.08 * scale;
    const shoulderL = { x: chest.x - trx * shHalf, y: chest.y - try_ * shHalf, z: chest.z + 0.6 * torsoS };
    const shoulderR = { x: chest.x + trx * shHalf, y: chest.y + try_ * shHalf, z: chest.z + 0.6 * torsoS };

    // Tighter neck & head foreshortening along camera axis
    const neck = {
      x: chest.x + fx * 0.55 * scale,
      y: chest.y + fy * 0.55 * scale,
      z: chest.z + 3.2 * hs,
    };
    const head = {
      x: chest.x + fx * 0.85 * scale,
      y: chest.y + fy * 0.85 * scale,
      z: chest.z + 6.8 * hs,
    };

    // Dominant (racket) arm & non-dominant (balance / toss / two-hand) arm — mirrored cleanly by handedness
    const domShoulder = hand > 0 ? shoulderR : shoulderL;
    const offShoulder = hand > 0 ? shoulderL : shoulderR;

    const swingProg = getSwingProgress(p);
    const swingEase = p.swingTimer > 0 ? 1 - Math.pow(1 - swingProg, 2.5) : 0;
    const rWorldAng = f + swing;
    // Dominant elbow bends anatomically outward (+angle for righty, -angle for lefty)
    const elbowWorldAng = rWorldAng + 0.34 * hand;

    // Swing height arc: baseline ready holds racket lower; net ready holds hands & racket high in front of chest;
    // serve trophy lifts racket high behind head/upper back; walk-back carries racket casually lower at side
    const readyHandZ = isWalkingBack ? -7.2 : lerp(-3.6, 2.2, netStance);
    // Serve whip leaves the trophy pose over its first few progress steps (no pop in reach / racket length / wrist)
    const fromTrophy = isServeSwing ? 1 - smoothstep(0, 0.08, swingProg) : 0;
    let handZOffset = readyHandZ;
    if (isPointReaction) {
      handZOffset = lerp(readyHandZ, -7.2, reactionRelax);
    } else if (isServeSwing) {
      // High overhead contact peak around swingProg ≈ 0.25 then sweeping down across body
      const overheadPeak = Math.sin(clamp(swingProg / 0.55, 0, 1) * Math.PI);
      handZOffset = lerp(lerp(6.8, 8.2, fromTrophy), -5.0, swingEase) + overheadPeak * 6.5;
    } else if (servePose === 'toss') {
      handZOffset = lerp(-3.2, 3.6, smoothstep(0, 1, p.servePoseT || 0));
    } else if (servePose === 'trophy') {
      handZOffset = lerp(3.6, 8.2, smoothstep(0, 1, p.servePoseT || 0));
    } else if (p.swingTimer > 0) {
      handZOffset = isVolley ? lerp(1.6, 2.4, swingEase) : lerp(-4.2, 5.2, swingEase);
    } else if (p.prepAmount > 0) {
      handZOffset = lerp(readyHandZ, isVolley ? 1.6 : -4.2, p.prepAmount);
    }

    // Gently fold arm reach when wrapping across the torso so the elbow bends naturally
    const crossBodyFold = clamp((-swing * hand) / 1.45, 0, 1);
    const armScale = lerp(1.0, p.heightScale || 1.0, 0.55);
    const walkFold = isWalkingBack ? 0.32 : isPointReaction ? lerp(1.0, 0.32, reactionRelax) : 1.0;
    const trophyFold = servePose === 'trophy' ? 0.72 : lerp(1.0, 0.72, fromTrophy);
    const serveProgress = isServeSwing ? getSwingProgress(p) : 0;
    const serveContactFold = isServeSwing
      ? 1 - 0.8 * smoothstep(0, SWING_CONTACT_PROGRESS, serveProgress) * (1 - smoothstep(SWING_CONTACT_PROGRESS, 0.65, serveProgress))
      : 1.0;
    const handReach = lerp(12.0, 9.6, crossBodyFold) * lerp(1.0, 0.86, netReady) * walkFold * trophyFold * serveContactFold * armScale * scale;
    const elbowRelax = isWalkingBack ? 1 : isPointReaction ? reactionRelax : 0;
    const elbowReach = lerp(6.4, 5.6, crossBodyFold) * lerp(1.0, 0.86, elbowRelax) * armScale * scale;

    // Net player keeps elbows tucked forward in front of the torso in ready stance
    let handDom = {
      x: domShoulder.x + Math.cos(rWorldAng) * handReach - rx * hand * 2.2 * netReady * scale,
      y: domShoulder.y + Math.sin(rWorldAng) * handReach - ry * hand * 2.2 * netReady * scale,
      z: domShoulder.z - lerp(2.4, 0.4, netReady) * hs + handZOffset * hs,
    };
    let elbowDom = {
      x: domShoulder.x + Math.cos(elbowWorldAng) * elbowReach + fx * 3.8 * netReady * scale - rx * hand * 1.6 * netReady * scale,
      y: domShoulder.y + Math.sin(elbowWorldAng) * elbowReach + fy * 3.8 * netReady * scale - ry * hand * 1.6 * netReady * scale,
      z: domShoulder.z - lerp(4.0, 2.2, netReady) * hs + handZOffset * 0.35 * hs,
    };

    // Racket geometry: subtle wrist lag during takeback, square at contact, natural whip through finish;
    // high upright racket head in front of chest for net players, behind head/back in serve trophy, lowered during walk-back
    const wristOffset = isWalkingBack || isPointReaction
      ? 0.22 * hand
      : servePose === 'trophy'
        ? 0.55 * hand
        : p.swingTimer > 0
          ? (isServeSwing ? lerp(rSide * lerp(0.16, -0.20, swingEase), 0.55 * hand, fromTrophy) : rSide * lerp(0.16, -0.20, swingEase))
          : rSide * lerp(0.05, 0.16, p.prepAmount);
    const racketAng = rWorldAng + wristOffset;
    const rCos = Math.cos(racketAng);
    const rSin = Math.sin(racketAng);
    const headPitchBoost = isWalkingBack || isPointReaction
      ? -5.5 * hs
      : servePose === 'trophy'
        ? 7.2 * hs
        : isServeSwing
          ? lerp(lerp(8.0, 7.2, fromTrophy), -3.5, swingEase) * hs
          : netReady * 4.8 * hs;
    const racketLenScale = isWalkingBack
      ? 0.30
      : isPointReaction
        ? lerp(1.0, 0.30, reactionRelax)
        : servePose === 'trophy' ? 0.82 : isServeSwing ? lerp(1.0, 0.82, fromTrophy) : 1.0;
    // Overhead serve contact: the racket stands up (shaft near vertical) so the head sits above the hitting
    // shoulder instead of ~0.5 m out in front of the server.
    const serveUpright = isServeSwing ? serveContactFold < 1 ? (1 - serveContactFold) / 0.8 : 0 : 0;
    const racketTilt = 0.8 * serveUpright;
    const racketH = 1 - racketTilt;
    const racketRise = racketTilt * racketLenScale * hs;
    const racketButt = {
      x: handDom.x - rCos * 1.6 * scale,
      y: handDom.y - rSin * 1.6 * scale,
      z: handDom.z - 0.5 * hs,
    };
    // Second-hand grip point sits visibly above handDom on the white overgrip
    const racketUpperGrip = {
      x: handDom.x + rCos * 2.0 * scale,
      y: handDom.y + rSin * 2.0 * scale,
      z: handDom.z + 0.7 * hs,
    };
    const racketThroatBase = {
      x: handDom.x + rCos * 3.0 * racketLenScale * racketH * scale,
      y: handDom.y + rSin * 3.0 * racketLenScale * racketH * scale,
      z: handDom.z + 1.0 * hs + headPitchBoost * 0.25 + racketRise * 3.0,
    };
    const racketThroatTop = {
      x: handDom.x + rCos * 6.2 * racketLenScale * racketH * scale,
      y: handDom.y + rSin * 6.2 * racketLenScale * racketH * scale,
      z: handDom.z + 2.0 * hs + headPitchBoost * 0.62 + racketRise * 6.2,
    };
    const racketHead = {
      x: handDom.x + rCos * 11.1 * racketLenScale * racketH * scale,
      y: handDom.y + rSin * 11.1 * racketLenScale * racketH * scale,
      z: handDom.z + 3.0 * hs + headPitchBoost + racketRise * 11.1,
    };

    // Two-handed backhand blend: second hand visibly grips above the dominant hand on the handle
    let twoHandBlend = 0;
    if (!isForehand && p.twoHandedBackhand && !isVolley && !p.cleaning && !isWalkingBack && !isServingLoad && !isServeSwing) {
      if (p.swingTimer > 0) {
        twoHandBlend = 1 - smoothstep(0.76, 1.0, swingProg);
      } else if (p.prepAmount > 0.04) {
        twoHandBlend = smoothstep(0.04, 0.35, p.prepAmount);
      }
    }

    // Non-dominant arm:
    // - Serve toss/trophy: extends visibly upward & forward pointing toward the tossed ball!
    // - Forehand shoulder turn prep: reaches out across/toward the incoming ball as classic tennis balance cue!
    // - Walk-back: relaxed natural walking arm swing at side
    // - Two-handed backhand: grips above dominant hand
    const prepTurnAmt = p.cleaning || isWalkingBack || isPointReaction ? 0 : (p.prepTurn || 0);
    const forehandCue = isForehand && !isVolley && !isServingLoad && !isServeSwing && p.swingTimer <= 0 ? prepTurnAmt : 0;
    const relaxedOffAng = f + hand * (0.10 + Math.sin(p.stepPhase) * 0.06 * sb);
    const offAng = isWalkingBack
      ? relaxedOffAng
      : isPointReaction
        ? (p.pointReaction === 'winner' ? lerp(relaxedOffAng, f + hand * 0.12, reactionBlend) : relaxedOffAng)
        : isForehand
        ? f - hand * lerp(0.55 - forehandCue * 0.42, 1.18, p.swingTimer > 0 ? swingEase : 0)
        : f - hand * lerp(0.75, 1.45, p.swingTimer > 0 ? swingEase : 0);
    const elbowOffBalance = {
      x: offShoulder.x + Math.cos(offAng - 0.34 * hand) * (isWalkingBack || isPointReaction ? 2.8 : 5.8) * armScale * scale + fx * 3.8 * netReady * scale + rx * hand * 1.4 * netReady * scale,
      y: offShoulder.y + Math.sin(offAng - 0.34 * hand) * (isWalkingBack || isPointReaction ? 2.8 : 5.8) * armScale * scale + fy * 3.8 * netReady * scale + ry * hand * 1.4 * netReady * scale,
      z: offShoulder.z - lerp(isWalkingBack ? 5.2 : 4.0, 2.2, netReady) * hs,
    };
    const handOffReady = {
      x: lerp(offShoulder.x, racketThroatBase.x, 0.88),
      y: lerp(offShoulder.y, racketThroatBase.y, 0.88),
      z: racketThroatBase.z,
    };
    const offReach = isWalkingBack
      ? 3.4
      : isPointReaction
        ? lerp(3.4, 8.0, reactionBlend)
        : lerp(9.8, 11.4, forehandCue);
    const handOffBalance = {
      x: offShoulder.x + Math.cos(offAng) * offReach * armScale * scale,
      y: offShoulder.y + Math.sin(offAng) * offReach * armScale * scale,
      z: offShoulder.z - (isWalkingBack || isPointReaction ? lerp(6.8, 1.8, reactionBlend) : lerp(2.2, 0.6, forehandCue)) * hs,
    };
    const readyWeight = isWalkingBack || isPointReaction ? 0 : readyT * lerp(0.74, 0.94, netStance);
    const handOffBase = {
      x: lerp(handOffBalance.x, handOffReady.x, readyWeight),
      y: lerp(handOffBalance.y, handOffReady.y, readyWeight),
      z: lerp(handOffBalance.z, handOffReady.z, readyWeight),
    };
    let handOff = {
      x: lerp(handOffBase.x, racketUpperGrip.x, twoHandBlend),
      y: lerp(handOffBase.y, racketUpperGrip.y, twoHandBlend),
      z: lerp(handOffBase.z, racketUpperGrip.z, twoHandBlend),
    };
    const elbowOffTwoHand = {
      x: lerp(offShoulder.x, racketUpperGrip.x, 0.5) + fx * 2.2 * scale - rx * hand * 2.4 * scale,
      y: lerp(offShoulder.y, racketUpperGrip.y, 0.5) + fy * 2.2 * scale - ry * hand * 2.4 * scale,
      z: lerp(offShoulder.z, racketUpperGrip.z, 0.5) - 2.6 * hs,
    };
    let elbowOff = {
      x: lerp(elbowOffBalance.x, elbowOffTwoHand.x, twoHandBlend),
      y: lerp(elbowOffBalance.y, elbowOffTwoHand.y, twoHandBlend),
      z: lerp(elbowOffBalance.z, elbowOffTwoHand.z, twoHandBlend),
    };

    // Serve toss & trophy pose override for tossing arm (visibly reaching high up toward tossed ball!)
    if (isServingLoad) {
      const tossLift = servePose === 'toss'
        ? smoothstep(0, 0.85, p.servePoseT || 0)
        : 1 - smoothstep(0.65, 1.0, p.servePoseT || 0) * 0.45;
      const tossAng = f - hand * 0.16;
      const tReach = lerp(7.8, 10.6, tossLift) * armScale * scale;
      handOff = {
        x: offShoulder.x + Math.cos(tossAng) * tReach,
        y: offShoulder.y + Math.sin(tossAng) * tReach,
        z: offShoulder.z + lerp(-1.5, 10.5, tossLift) * hs,
      };
      elbowOff = {
        x: lerp(offShoulder.x, handOff.x, 0.52) - rx * hand * 1.1 * scale,
        y: lerp(offShoulder.y, handOff.y, 0.52) - ry * hand * 1.1 * scale,
        z: lerp(offShoulder.z, handOff.z, 0.52) - 0.8 * hs,
      };
    } else if (servePose === 'bounce') {
      // Bouncing ball gently in front of server before toss
      const bAng = f - hand * 0.22;
      const bounceDip = Math.sin((p.servePoseT || 0) * Math.PI) * 2.2;
      handOff = {
        x: offShoulder.x + Math.cos(bAng) * 8.5 * armScale * scale,
        y: offShoulder.y + Math.sin(bAng) * 8.5 * armScale * scale,
        z: offShoulder.z - (3.8 + bounceDip) * hs,
      };
      elbowOff = {
        x: lerp(offShoulder.x, handOff.x, 0.52) - rx * hand * 1.4 * scale,
        y: lerp(offShoulder.y, handOff.y, 0.52) - ry * hand * 1.4 * scale,
        z: offShoulder.z - 3.6 * hs,
      };
    }

    // Authentic Platzwart postures: two-handed V-rope drag pulling, line-broom sweeping, or resting
    let towHandle = null;
    let broomTop = null;
    let broomHead = null;
    if (p.cleaning) {
      if (isCleanPulling) {
        // Both hands reach back naturally behind lower back/hips holding the V-rope pull handle
        const handleBob = Math.sin(p.stepPhase * 2) * 0.35 * scale * sb;
        towHandle = {
          x: pelvis.x - fx * (5.2 * scale - handleBob * 0.5),
          y: pelvis.y - fy * (5.2 * scale - handleBob * 0.5),
          z: pelvZ + 1.5 * hs + handleBob * 0.35,
        };
        const gripHalf = 2.05 * scale;
        handDom = {
          x: towHandle.x + rx * gripHalf,
          y: towHandle.y + ry * gripHalf,
          z: towHandle.z,
        };
        handOff = {
          x: towHandle.x - rx * gripHalf,
          y: towHandle.y - ry * gripHalf,
          z: towHandle.z,
        };
        elbowDom = {
          x: lerp(domShoulder.x, handDom.x, 0.50) + rx * 2.15 * scale - fx * 1.15 * scale,
          y: lerp(domShoulder.y, handDom.y, 0.50) + ry * 2.15 * scale - fy * 1.15 * scale,
          z: lerp(domShoulder.z, handDom.z, 0.52) - 1.8 * hs,
        };
        elbowOff = {
          x: lerp(offShoulder.x, handOff.x, 0.50) - rx * 2.15 * scale - fx * 1.15 * scale,
          y: lerp(offShoulder.y, handOff.y, 0.50) - ry * 2.15 * scale - fy * 1.15 * scale,
          z: lerp(offShoulder.z, handOff.z, 0.52) - 1.8 * hs,
        };
      } else if (isCleanSweeping) {
        // Both hands grip a slim wooden Linienbesen (line broom) angled forward along the court line
        const broomActive = Boolean(p.isSweepingLine);
        const pushSway = broomActive ? Math.sin(p.stepPhase) * 0.65 * scale : 0;
        const headZ = broomActive ? 0.8 * hs : 5.2 * hs;
        broomHead = {
          x: pelvis.x + fx * (13.8 * scale + pushSway) + rx * 3.5 * scale,
          y: pelvis.y + fy * (13.8 * scale + pushSway) + ry * 3.5 * scale,
          z: headZ,
        };
        broomTop = {
          x: chest.x + fx * (1.1 * scale + pushSway * 0.4) - rx * 2.3 * scale,
          y: chest.y + fy * (1.1 * scale + pushSway * 0.4) - ry * 2.3 * scale,
          z: chest.z - 1.1 * hs + (broomActive ? 0 : 2.0 * hs),
        };
        handOff = {
          x: lerp(broomTop.x, broomHead.x, 0.16),
          y: lerp(broomTop.y, broomHead.y, 0.16),
          z: lerp(broomTop.z, broomHead.z, 0.16),
        };
        handDom = {
          x: lerp(broomTop.x, broomHead.x, 0.48),
          y: lerp(broomTop.y, broomHead.y, 0.48),
          z: lerp(broomTop.z, broomHead.z, 0.48),
        };
        elbowOff = {
          x: lerp(offShoulder.x, handOff.x, 0.54) - rx * 1.8 * scale + fx * 0.8 * scale,
          y: lerp(offShoulder.y, handOff.y, 0.54) - ry * 1.8 * scale + fy * 0.8 * scale,
          z: lerp(offShoulder.z, handOff.z, 0.55) - 2.0 * hs,
        };
        elbowDom = {
          x: lerp(domShoulder.x, handDom.x, 0.52) + rx * 2.0 * scale + fx * 1.0 * scale,
          y: lerp(domShoulder.y, handDom.y, 0.52) + ry * 2.0 * scale + fy * 1.0 * scale,
          z: lerp(domShoulder.z, handDom.z, 0.52) - 2.2 * hs,
        };
      } else {
        // Admiring / resting beside court with line broom planted casually in right hand
        broomHead = {
          x: pelvis.x + fx * 4.2 * scale + rx * 6.8 * scale,
          y: pelvis.y + fy * 4.2 * scale + ry * 6.8 * scale,
          z: 0.8 * hs,
        };
        broomTop = {
          x: chest.x + fx * 2.2 * scale + rx * 7.8 * scale,
          y: chest.y + fy * 2.2 * scale + ry * 7.8 * scale,
          z: chest.z + 3.2 * hs,
        };
        handDom = {
          x: lerp(broomHead.x, broomTop.x, 0.72),
          y: lerp(broomHead.y, broomTop.y, 0.72),
          z: lerp(broomHead.z, broomTop.z, 0.72),
        };
        elbowDom = {
          x: lerp(domShoulder.x, handDom.x, 0.52) + rx * 1.4 * scale,
          y: lerp(domShoulder.y, handDom.y, 0.52) + ry * 1.4 * scale,
          z: lerp(domShoulder.z, handDom.z, 0.55) - 2.6 * hs,
        };
        handOff = {
          x: offShoulder.x - rx * 1.1 * scale + fx * 1.0 * scale,
          y: offShoulder.y - ry * 1.1 * scale + fy * 1.0 * scale,
          z: pelvZ + 1.8 * hs,
        };
        elbowOff = {
          x: lerp(offShoulder.x, handOff.x, 0.5) - rx * 1.7 * scale - fx * 0.4 * scale,
          y: lerp(offShoulder.y, handOff.y, 0.5) - ry * 1.7 * scale - fy * 0.4 * scale,
          z: lerp(offShoulder.z, handOff.z, 0.52) - 1.6 * hs,
        };
      }
    }

    // Ponytail 3D points (for female characters)
    const backAng = f + Math.PI + p.ponytailSwing * 0.55;
    const tailLen =
      p.hairStyle === 'ponytail-sleek' ? 9.5 : p.hairStyle === 'ponytail-wavy' ? 8.6 : 7.8;
    const ponytailBase = {
      x: head.x - fx * 3.5 * scale,
      y: head.y - fy * 3.5 * scale,
      z: head.z + 0.4 * hs,
    };
    const ponytailMid = {
      x: ponytailBase.x + Math.cos(backAng) * (tailLen * 0.52) * scale,
      y: ponytailBase.y + Math.sin(backAng) * (tailLen * 0.52) * scale,
      z: ponytailBase.z - 2.2 * hs,
    };
    const ponytailTip = {
      x: ponytailBase.x + Math.cos(backAng + p.ponytailSwing * 0.28) * tailLen * scale,
      y: ponytailBase.y + Math.sin(backAng + p.ponytailSwing * 0.28) * tailLen * scale,
      z: ponytailBase.z - 5.8 * hs,
    };

    const projCam = (pt) => ({
      x: px + pt.x,
      y: py + pt.y - pt.z * CAM_Z_TO_Y,
      z: pt.z,
    });

    const projSh = (pt) => ({
      x: px + pt.x + SUN_X * pt.z * SHADOW_Z_SCALE,
      y: py + pt.y + SUN_Y * pt.z * SHADOW_Z_SCALE,
    });

    return {
      px,
      py,
      hs,
      lungeFactor,
      slideIntensity: slideI,
      slideLeadFoot,
      slideShoeAngle,
      f,
      fx,
      fy,
      rx,
      ry,
      torsoAngle,
      tfx,
      tfy,
      trx,
      try_,
      wrx,
      wry,
      swing,
      rSide,
      hand,
      twoHandBlend,
      racketAng,
      footL,
      footR,
      kneeL,
      kneeR,
      hipL,
      hipR,
      pelvis,
      waist,
      chest,
      shoulderL,
      shoulderR,
      neck,
      head,
      domShoulder,
      offShoulder,
      elbowDom,
      handDom,
      elbowOff,
      handOff,
      racketButt,
      racketUpperGrip,
      racketThroatBase,
      racketThroatTop,
      racketHead,
      towHandle,
      broomTop,
      broomHead,
      ponytailBase,
      ponytailMid,
      ponytailTip,
      projCam,
      projSh,
    };
  }

  function drawPlayerShadow(p, pose, scale, sunFactor = 1) {
    ensureSoftSprites();
    const s = pose.projSh;
    const sf = clamp(sunFactor === undefined ? 1 : sunFactor, 0, 1);

    const sFootL = s(pose.footL);
    const sFootR = s(pose.footR);
    const sKneeL = s(pose.kneeL);
    const sKneeR = s(pose.kneeR);
    const sPelvis = s(pose.pelvis);
    const sShL = s(pose.shoulderL);
    const sShR = s(pose.shoulderR);
    const sHead = s(pose.head);
    const sDomSh = s(pose.domShoulder);
    const sOffSh = s(pose.offShoulder);
    const sElbowDom = s(pose.elbowDom);
    const sHandDom = s(pose.handDom);
    const sElbowOff = s(pose.elbowOff);
    const sHandOff = s(pose.handOff);
    const sRacketBase = s(pose.racketThroatBase);
    const sRacketHead = s(pose.racketHead);

    ctx.save();

    // 1. Grounded contact occlusion (AO puddle directly under planted feet & stance)
    // Stays fully intact even inside deep tree shadows (sunFactor === 0) so players remain anchored.
    const cFootL = pose.projCam(pose.footL);
    const cFootR = pose.projCam(pose.footR);
    const aoL = clamp(0.42 - pose.footL.z * 0.035, 0.14, 0.42);
    const aoR = clamp(0.42 - pose.footR.z * 0.035, 0.14, 0.42);

    // Subtle soft ambient puddle directly under player center of mass
    const stanceCx = (cFootL.x + cFootR.x) * 0.5 + 0.6 * scale;
    const stanceCy = (cFootL.y + cFootR.y) * 0.5 + 1.0 * scale;
    const stanceR = 7.4 * scale;
    drawSoftSpriteAt(stanceAoSprite, stanceCx, stanceCy, stanceR, 1);

    // Tight dark contact puddles beneath each shoe
    ctx.fillStyle = `rgba(18, 6, 2, ${aoL.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(cFootL.x + 0.9 * scale, cFootL.y + 0.9 * scale, 3.9 * scale, 2.2 * scale, pose.f, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(18, 6, 2, ${aoR.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(cFootR.x + 0.9 * scale, cFootR.y + 0.9 * scale, 3.9 * scale, 2.2 * scale, pose.f, 0, Math.PI * 2);
    ctx.fill();

    // 2. Directional sun-cast shadow — fades smoothly to zero inside tree shadows
    const castWeight = smoothstep(0.05, 0.85, sf);
    if (castWeight <= 0.01) {
      ctx.restore();
      return;
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const traceTorsoPath = (expand) => {
      const baseHalf = (p.bottomStyle === 'skirt' ? 4.8 : 3.8) * scale + expand;
      const shExpX = pose.trx * expand;
      const shExpY = pose.try_ * expand;
      ctx.beginPath();
      ctx.moveTo(sPelvis.x - pose.rx * baseHalf, sPelvis.y - pose.ry * baseHalf);
      ctx.lineTo(sShL.x - shExpX, sShL.y - shExpY);
      ctx.lineTo(sShR.x + shExpX, sShR.y + shExpY);
      ctx.lineTo(sPelvis.x + pose.rx * baseHalf, sPelvis.y + pose.ry * baseHalf);
      ctx.closePath();
    };

    // 2a. Soft penumbra halo pass (stronger & wider on higher parts like torso & arms)
    const penumbraGrad = ctx.createLinearGradient(pose.px, pose.py, sHead.x, sHead.y);
    penumbraGrad.addColorStop(0, `rgba(26, 9, 4, ${(0.10 * castWeight).toFixed(3)})`);
    penumbraGrad.addColorStop(0.55, `rgba(28, 10, 4, ${(0.14 * castWeight).toFixed(3)})`);
    penumbraGrad.addColorStop(1, `rgba(30, 11, 5, ${(0.11 * castWeight).toFixed(3)})`);
    ctx.fillStyle = penumbraGrad;
    ctx.strokeStyle = penumbraGrad;

    // Legs penumbra (tight near feet)
    ctx.lineWidth = 4.2 * scale;
    ctx.beginPath();
    ctx.moveTo(sFootL.x, sFootL.y);
    ctx.lineTo(sKneeL.x, sKneeL.y);
    ctx.lineTo(sPelvis.x, sPelvis.y);
    ctx.moveTo(sFootR.x, sFootR.y);
    ctx.lineTo(sKneeR.x, sKneeR.y);
    ctx.lineTo(sPelvis.x, sPelvis.y);
    ctx.stroke();

    // Torso penumbra (noticeably softer at shoulder height)
    traceTorsoPath(1.45 * scale);
    ctx.fill();

    // Arms penumbra
    ctx.lineWidth = 3.8 * scale;
    ctx.beginPath();
    ctx.moveTo(sDomSh.x, sDomSh.y);
    ctx.lineTo(sElbowDom.x, sElbowDom.y);
    ctx.lineTo(sHandDom.x, sHandDom.y);
    ctx.moveTo(sOffSh.x, sOffSh.y);
    ctx.lineTo(sElbowOff.x, sElbowOff.y);
    ctx.lineTo(sHandOff.x, sHandOff.y);
    ctx.stroke();

    // 2b. Core cast shadow (crisp & dense near feet, progressively lighter & softer with height)
    const coreGrad = ctx.createLinearGradient(pose.px, pose.py, sHead.x, sHead.y);
    coreGrad.addColorStop(0, `rgba(20, 6, 2, ${(0.54 * castWeight).toFixed(3)})`);
    coreGrad.addColorStop(0.52, `rgba(24, 8, 3, ${(0.40 * castWeight).toFixed(3)})`);
    coreGrad.addColorStop(1, `rgba(28, 10, 4, ${(0.26 * castWeight).toFixed(3)})`);
    ctx.fillStyle = coreGrad;
    ctx.strokeStyle = coreGrad;

    // Legs core (feet -> knees -> pelvis)
    ctx.lineWidth = 3.0 * scale;
    ctx.beginPath();
    ctx.moveTo(sFootL.x, sFootL.y);
    ctx.lineTo(sKneeL.x, sKneeL.y);
    ctx.lineTo(sPelvis.x, sPelvis.y);
    ctx.moveTo(sFootR.x, sFootR.y);
    ctx.lineTo(sKneeR.x, sKneeR.y);
    ctx.lineTo(sPelvis.x, sPelvis.y);
    ctx.stroke();

    // Torso core
    traceTorsoPath(0);
    ctx.fill();

    // Arms core
    ctx.lineWidth = 2.1 * scale;
    ctx.beginPath();
    ctx.moveTo(sDomSh.x, sDomSh.y);
    ctx.lineTo(sElbowDom.x, sElbowDom.y);
    ctx.lineTo(sHandDom.x, sHandDom.y);
    ctx.moveTo(sOffSh.x, sOffSh.y);
    ctx.lineTo(sElbowOff.x, sElbowOff.y);
    ctx.lineTo(sHandOff.x, sHandOff.y);
    ctx.stroke();

    // 2c. Head, cap brim & ponytail — highest body parts -> noticeably softer & lighter penumbra
    const headHeightRatio = clamp(pose.head.z / (46 * Math.max(scale, 0.01)), 0.7, 1.3);
    const headPenumbraR = (4.2 + headHeightRatio * 1.35) * scale;
    const headCoreAlpha = 0.34 * castWeight * lerp(1.06, 0.88, clamp(headHeightRatio - 0.7, 0, 1));
    drawSoftSpriteAt(headShadowSprite, sHead.x, sHead.y, headPenumbraR, headCoreAlpha);

    if (p.cap) {
      const brimX = sHead.x + pose.fx * 3.1 * scale;
      const brimY = sHead.y + pose.fy * 3.1 * scale;
      ctx.save();
      ctx.translate(brimX, brimY);
      ctx.rotate(pose.f);
      ctx.scale(3.4 * scale, 3.7 * scale);
      drawSoftSprite(brimShadowSprite, headCoreAlpha);
      ctx.restore();
    }

    if (p.gender === 'female') {
      const sTailBase = s(pose.ponytailBase);
      const sTailMid = s(pose.ponytailMid);
      const sTailTip = s(pose.ponytailTip);
      // Soft outer penumbra + lighter inner core for elevated ponytail
      ctx.strokeStyle = `rgba(28, 10, 4, ${(0.12 * castWeight).toFixed(3)})`;
      ctx.lineWidth = 3.8 * scale;
      ctx.beginPath();
      ctx.moveTo(sTailBase.x, sTailBase.y);
      ctx.quadraticCurveTo(sTailMid.x, sTailMid.y, sTailTip.x, sTailTip.y);
      ctx.stroke();

      ctx.strokeStyle = `rgba(28, 10, 4, ${(0.24 * castWeight).toFixed(3)})`;
      ctx.lineWidth = 2.0 * scale;
      ctx.beginPath();
      ctx.moveTo(sTailBase.x, sTailBase.y);
      ctx.quadraticCurveTo(sTailMid.x, sTailMid.y, sTailTip.x, sTailTip.y);
      ctx.stroke();
    }

    // 2d. Racket shadow — filled, semi-transparent oval (~50% of solid body shadow opacity)
    // with soft distance-based penumbra and subtle darker frame edge (never a sharp hollow ring).
    if (!p.cleaning) {
      const rHeightRatio = clamp(pose.racketHead.z / (46 * Math.max(scale, 0.01)), 0.5, 1.35);
      const solidBodyAlpha = 0.36 * castWeight * lerp(1.08, 0.82, clamp((rHeightRatio - 0.5) / 0.85, 0, 1));

      // Soft shaft/throat shadow
      ctx.strokeStyle = `rgba(28, 10, 4, ${(solidBodyAlpha * 0.40).toFixed(3)})`;
      ctx.lineWidth = 2.6 * scale;
      ctx.beginPath();
      ctx.moveTo(sHandDom.x, sHandDom.y);
      ctx.lineTo(sRacketBase.x, sRacketBase.y);
      ctx.stroke();

      ctx.strokeStyle = `rgba(26, 9, 4, ${(solidBodyAlpha * 0.72).toFixed(3)})`;
      ctx.lineWidth = 1.3 * scale;
      ctx.beginPath();
      ctx.moveTo(sHandDom.x, sHandDom.y);
      ctx.lineTo(sRacketBase.x, sRacketBase.y);
      ctx.stroke();

      const rShAng = Math.atan2(sRacketHead.y - sHandDom.y, sRacketHead.x - sHandDom.x);
      const rx = 5.3 * scale;
      const ry = 3.4 * scale;
      const blurExpand = 1.18 + rHeightRatio * 0.14;

      ctx.save();
      ctx.translate(sRacketHead.x, sRacketHead.y);
      ctx.rotate(rShAng);

      // Soft outer penumbra halo around the elevated racket head
      ctx.save();
      ctx.scale(rx * blurExpand, ry * blurExpand);
      drawSoftSprite(racketPenumbraSprite, solidBodyAlpha);
      ctx.restore();

      // Filled semi-transparent string-bed oval (~50% of solid body shadow opacity)
      ctx.fillStyle = `rgba(26, 9, 4, ${(solidBodyAlpha * 0.48).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle slightly darker soft frame edge (blended, never a harsh outline)
      ctx.strokeStyle = `rgba(24, 8, 3, ${(solidBodyAlpha * 0.42).toFixed(3)})`;
      ctx.lineWidth = 1.3 * scale;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * 0.98, ry * 0.98, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.restore();
    } else if (pose.broomTop && pose.broomHead) {
      // Cast shadow of the groundsman's wooden Linienbesen (line broom)
      const sBroomTop = s(pose.broomTop);
      const sBroomHead = s(pose.broomHead);
      const cBroomHead = pose.projCam(pose.broomHead);

      // Grounded contact AO directly beneath brush head when brushing line
      if (p.isSweepingLine) {
        ctx.save();
        ctx.translate(cBroomHead.x + 0.5 * scale, cBroomHead.y + 0.6 * scale);
        ctx.rotate(pose.f);
        ctx.fillStyle = 'rgba(20, 7, 3, 0.30)';
        ctx.beginPath();
        ctx.ellipse(0, 0, 2.2 * scale, 4.4 * scale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Soft broom handle & brush head directional shadow
      ctx.strokeStyle = `rgba(26, 9, 4, ${(0.18 * castWeight).toFixed(3)})`;
      ctx.lineWidth = 2.6 * scale;
      ctx.beginPath();
      ctx.moveTo(sBroomTop.x, sBroomTop.y);
      ctx.lineTo(sBroomHead.x, sBroomHead.y);
      ctx.stroke();

      ctx.strokeStyle = `rgba(22, 8, 3, ${(0.34 * castWeight).toFixed(3)})`;
      ctx.lineWidth = 1.25 * scale;
      ctx.beginPath();
      ctx.moveTo(sBroomTop.x, sBroomTop.y);
      ctx.lineTo(sBroomHead.x, sBroomHead.y);
      ctx.stroke();

      ctx.save();
      ctx.translate(sBroomHead.x, sBroomHead.y);
      ctx.rotate(pose.f);
      ctx.fillStyle = `rgba(22, 8, 3, ${(0.36 * castWeight).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 2.0 * scale, 4.3 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  // Helper: draw a shaded tapered anatomical limb segment
  function drawTaperedLimb(x1, y1, r1, x2, y2, r2, colorLit, colorDark) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) return;
    const nx = -dy / len;
    const ny = dx / len;

    // World-space upper-left sunlight gradient across the limb thickness
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const avgR = (r1 + r2) * 0.55;
    const grad = ctx.createLinearGradient(
      mx - SUN_X * avgR * 1.4,
      my - SUN_Y * avgR * 1.4,
      mx + SUN_X * avgR * 1.4,
      my + SUN_Y * avgR * 1.4
    );
    grad.addColorStop(0, colorLit);
    grad.addColorStop(1, colorDark);

    const a1 = Math.atan2(ny, nx);
    const a2 = a1 + Math.PI;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x1 + nx * r1, y1 + ny * r1);
    ctx.lineTo(x2 + nx * r2, y2 + ny * r2);
    ctx.arc(x2, y2, r2, a1, a2, false);
    ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
    ctx.arc(x1, y1, r1, a2, a1, false);
    ctx.closePath();
    ctx.fill();
  }

  function drawShoe(cFoot, facing, pal, scale, isWorkShoe = false) {
    ctx.save();
    ctx.translate(cFoot.x, cFoot.y);
    ctx.rotate(facing);

    // Subtle dark rubber outsole rim
    ctx.fillStyle = 'rgba(26, 22, 20, 0.50)';
    ctx.beginPath();
    ctx.ellipse(0.85 * scale, 0.25 * scale, 3.55 * scale, 1.75 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Shoe upper (warm athletic court shoe or dusty dark work shoe)
    const shoeGrad = ctx.createLinearGradient(-2 * scale, -2 * scale, 3 * scale, 2 * scale);
    shoeGrad.addColorStop(0, pal.shoeLit);
    shoeGrad.addColorStop(1, pal.shoeDark);
    ctx.fillStyle = shoeGrad;
    ctx.beginPath();
    ctx.ellipse(0.65 * scale, 0, 3.35 * scale, 1.55 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    if (isWorkShoe) {
      // Subtle clay-dusted toe scuff on work sneakers/boots
      ctx.fillStyle = 'rgba(168, 98, 62, 0.26)';
      ctx.beginPath();
      ctx.ellipse(2.05 * scale, 0, 1.35 * scale, 0.95 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Subtle side accent stripe on athletic court shoe
      ctx.fillStyle = pal.shoeAccent;
      ctx.beginPath();
      ctx.ellipse(0.35 * scale, 0, 1.4 * scale, 0.6 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ankle sock collar (dark work-trouser cuff for groundsman; warm cream sock for players)
    ctx.fillStyle = pal.sockColor;
    ctx.beginPath();
    ctx.arc(-1.05 * scale, 0, (isWorkShoe ? 1.55 : 1.35) * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawLineBroom(pose, scale, sunFactor) {
    if (!pose.broomTop || !pose.broomHead) return;
    const sf = clamp(sunFactor === undefined ? 1 : sunFactor, 0, 1);
    const cTop = pose.projCam(pose.broomTop);
    const cHead = pose.projCam(pose.broomHead);

    const woodLit = shadeHexForSun('#B8966C', sf, '#8E714F', 0.45, 0.58, 0.61, 0.69);
    const woodDark = shadeHexForSun('#6F5538', sf, null, 0, 0.66, 0.69, 0.76);
    const bristleLit = shadeHexForSun('#C2A374', sf, '#947850', 0.45, 0.58, 0.61, 0.69);
    const bristleDark = shadeHexForSun('#765E3D', sf, null, 0, 0.65, 0.68, 0.75);

    ctx.save();

    // 1. Compact wooden brush head + stiff bristles perpendicular to the swept line
    ctx.save();
    ctx.translate(cHead.x, cHead.y);
    ctx.rotate(pose.f);

    // Soft bristle underside fanning slightly forward/outward on the chalk
    ctx.fillStyle = bristleDark;
    ctx.beginPath();
    ctx.roundRect(-1.5 * scale, -4.4 * scale, 3.5 * scale, 8.8 * scale, 0.9 * scale);
    ctx.fill();

    ctx.fillStyle = bristleLit;
    ctx.beginPath();
    ctx.roundRect(-0.8 * scale, -4.1 * scale, 2.5 * scale, 8.2 * scale, 0.7 * scale);
    ctx.fill();

    // Solid timber brush block on top of bristles
    const blockGrad = ctx.createLinearGradient(-1.4 * scale, -4.2 * scale, 1.4 * scale, 4.2 * scale);
    blockGrad.addColorStop(0, woodLit);
    blockGrad.addColorStop(1, woodDark);
    ctx.fillStyle = blockGrad;
    ctx.beginPath();
    ctx.roundRect(-1.35 * scale, -3.9 * scale, 2.35 * scale, 7.8 * scale, 0.6 * scale);
    ctx.fill();

    // Small dark metal socket bracket holding shaft
    ctx.fillStyle = 'rgba(42, 38, 35, 0.92)';
    ctx.beginPath();
    ctx.arc(-0.2 * scale, 0, 1.05 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 2. Slim wooden broom handle running from brush block through both hands
    ctx.lineCap = 'round';
    ctx.strokeStyle = woodDark;
    ctx.lineWidth = 1.65 * scale;
    ctx.beginPath();
    ctx.moveTo(cHead.x, cHead.y);
    ctx.lineTo(cTop.x, cTop.y);
    ctx.stroke();

    ctx.strokeStyle = woodLit;
    ctx.lineWidth = 0.85 * scale;
    ctx.beginPath();
    ctx.moveTo(cHead.x - SUN_X * 0.28 * scale, cHead.y - SUN_Y * 0.28 * scale);
    ctx.lineTo(cTop.x - SUN_X * 0.28 * scale, cTop.y - SUN_Y * 0.28 * scale);
    ctx.stroke();

    ctx.restore();
  }

  function drawRacket(p, pose, cHand, scale, pal, sunFactor) {
    const sf = clamp(sunFactor === undefined ? 1 : sunFactor, 0, 1);
    const strLight = lerp(0.58, 1.0, sf);
    const cButt = pose.projCam(pose.racketButt);
    const cThroatBase = pose.projCam(pose.racketThroatBase);
    const cThroatTop = pose.projCam(pose.racketThroatTop);
    const cHead = pose.projCam(pose.racketHead);

    const ang = Math.atan2(cHead.y - cButt.y, cHead.x - cButt.x);
    const perpX = -Math.sin(ang);
    const perpY = Math.cos(ang);

    // Subtle swing motion-blur smear trailing behind peak whip
    const swingProg = getSwingProgress(p);
    if (p.swingTimer > 0 && swingProg > 0.05 && swingProg < 0.62) {
      const cSh = pose.projCam(pose.domShoulder);
      const rDist = Math.hypot(cHead.x - cSh.x, cHead.y - cSh.y);
      ctx.save();
      ctx.strokeStyle = `rgba(232, 220, 203, ${(0.18 * strLight).toFixed(3)})`;
      ctx.lineWidth = 4.4 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cSh.x, cSh.y, rDist, ang + pose.rSide * 0.55, ang, pose.rSide > 0);
      ctx.stroke();
      ctx.restore();
    }

    // Wrapped warm cream overgrip (capped & sun-shaded)
    ctx.strokeStyle = pal.gripColor;
    ctx.lineWidth = 1.75 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cButt.x, cButt.y);
    ctx.lineTo(cThroatBase.x, cThroatBase.y);
    ctx.stroke();

    // Iconic V-throat (two diverging graphite arms connecting grip to hoop)
    const throatSpread = 2.0 * scale;
    ctx.strokeStyle = pal.racketFrame;
    ctx.lineWidth = 1.05 * scale;
    ctx.beginPath();
    ctx.moveTo(cThroatBase.x, cThroatBase.y);
    ctx.lineTo(cThroatTop.x + perpX * throatSpread, cThroatTop.y + perpY * throatSpread);
    ctx.moveTo(cThroatBase.x, cThroatBase.y);
    ctx.lineTo(cThroatTop.x - perpX * throatSpread, cThroatTop.y - perpY * throatSpread);
    ctx.stroke();

    // Racket hoop + translucent cross-hatched string bed
    const rx = 5.3 * scale;
    const ry = 3.45 * scale;
    ctx.save();
    ctx.translate(cHead.x, cHead.y);
    ctx.rotate(ang);

    // Subtle translucent string bed fill (warm capped tone)
    ctx.fillStyle = `rgba(232, 220, 203, ${(0.14 * strLight).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Delicate string grid clipped inside the hoop
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = `rgba(232, 220, 203, ${(0.28 * strLight).toFixed(3)})`;
    ctx.lineWidth = 0.48 * scale;
    ctx.beginPath();
    for (let sx = -rx * 0.65; sx <= rx * 0.65 + 0.01; sx += rx * 0.325) {
      ctx.moveTo(sx, -ry);
      ctx.lineTo(sx, ry);
    }
    for (let sy = -ry * 0.55; sy <= ry * 0.55 + 0.01; sy += ry * 0.37) {
      ctx.moveTo(-rx, sy);
      ctx.lineTo(rx, sy);
    }
    ctx.stroke();
    ctx.restore();

    // Graphite frame with accent highlight
    ctx.strokeStyle = pal.racketFrame;
    ctx.lineWidth = 1.35 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = pal.racketAccent;
    ctx.lineWidth = 0.75 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, -0.7, 0.7);
    ctx.stroke();

    ctx.restore();
  }

  function drawPlayerBody(p, pose, scale, sunFactor = 1) {
    const sf = clamp(sunFactor === undefined ? 1 : sunFactor, 0, 1);
    const pal = getSunShadedPalette(p, sf);
    const c = pose.projCam;

    const cFootL = c(pose.footL);
    const cFootR = c(pose.footR);
    const cKneeL = c(pose.kneeL);
    const cKneeR = c(pose.kneeR);
    const cHipL = c(pose.hipL);
    const cHipR = c(pose.hipR);
    const cPelvis = c(pose.pelvis);
    const cWaist = c(pose.waist);
    const cChest = c(pose.chest);
    const cShL = c(pose.shoulderL);
    const cShR = c(pose.shoulderR);
    const cNeck = c(pose.neck);
    const cHead = c(pose.head);
    const cDomSh = c(pose.domShoulder);
    const cOffSh = c(pose.offShoulder);
    const cElbowDom = c(pose.elbowDom);
    const cHandDom = c(pose.handDom);
    const cElbowOff = c(pose.elbowOff);
    const cHandOff = c(pose.handOff);

    ctx.save();

    // 1. LEGS & SHOES — tucked mostly beneath shoulders/hips from true drone height,
    // extending visibly during lunges, sprints, clay slides, wide strides, or hard push-offs.
    const legs = [
      { foot: cFootL, knee: cKneeL, hip: cHipL, side: -1 },
      { foot: cFootR, knee: cKneeR, hip: cHipR, side: 1 },
    ].sort((a, b) => a.foot.y - b.foot.y);

    const lunge = pose.lungeFactor || 0;
    const isTrousers = p.bottomStyle === 'trousers' || p.isGroundsman;
    legs.forEach((leg) => {
      const footReach = Math.hypot(leg.foot.x - cPelvis.x, leg.foot.y - cPelvis.y) / Math.max(scale, 0.01);
      const legVis = isTrousers
        ? clamp(Math.max(0.28, lunge, smoothstep(2.4, 6.2, footReach)), 0, 1)
        : clamp(Math.max(lunge, smoothstep(4.2, 7.6, footReach)), 0, 1);
      if (legVis > 0.08) {
        const shoeS = scale * lerp(0.80, 1.0, legVis);
        const isSlidingLead = (pose.slideIntensity || 0) > 0.15 && pose.slideLeadFoot === leg.side;
        const shoeAngle = isSlidingLead ? pose.slideShoeAngle : pose.f;
        drawShoe(leg.foot, shoeAngle, pal, shoeS, Boolean(p.isGroundsman));
      }
      if (isTrousers) {
        // Long dark work trousers covering lower leg & thigh cleanly down to the work shoe cuff
        drawTaperedLimb(leg.foot.x, leg.foot.y, 1.55 * scale, leg.knee.x, leg.knee.y, 2.05 * scale, pal.shortsLit, pal.shortsDark);
        drawTaperedLimb(leg.knee.x, leg.knee.y, 2.10 * scale, leg.hip.x, leg.hip.y, 2.55 * scale, pal.shortsLit, pal.shortsDark);
        // Subtle knee fabric fold when striding
        if (legVis > 0.25) {
          ctx.strokeStyle = 'rgba(10, 12, 16, 0.24)';
          ctx.lineWidth = 0.65 * scale;
          ctx.beginPath();
          ctx.moveTo(leg.knee.x - pose.rx * 1.15 * scale, leg.knee.y - pose.ry * 1.15 * scale);
          ctx.lineTo(leg.knee.x + pose.rx * 1.15 * scale, leg.knee.y + pose.ry * 1.15 * scale);
          ctx.stroke();
        }
      } else if (legVis > 0.24) {
        // Calf & thigh become clearly visible only when extending into a stride or lunge
        drawTaperedLimb(leg.foot.x, leg.foot.y, 1.25 * scale, leg.knee.x, leg.knee.y, 1.7 * scale, pal.skinMid, pal.skinDark);
        drawTaperedLimb(leg.knee.x, leg.knee.y, 1.8 * scale, leg.hip.x, leg.hip.y, 2.35 * scale, pal.skinLit, pal.skinDark);
      }
    });

    // 2. SHORTS / PLEATED TENNIS SKIRT / DARK WORK TROUSERS SEAT
    const botGrad = ctx.createLinearGradient(
      cPelvis.x - 6 * scale,
      cPelvis.y - 6 * scale,
      cPelvis.x + 6 * scale,
      cPelvis.y + 6 * scale
    );
    botGrad.addColorStop(0, pal.shortsLit);
    botGrad.addColorStop(1, pal.shortsDark);
    ctx.fillStyle = botGrad;

    if (p.bottomStyle === 'skirt') {
      ctx.save();
      ctx.translate(cPelvis.x, cPelvis.y);
      ctx.rotate(pose.f);
      ctx.beginPath();
      ctx.ellipse(-0.3 * scale, 0, 3.6 * scale, 5.2 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle radial pleat shadow creases
      ctx.strokeStyle = 'rgba(20, 14, 10, 0.14)';
      ctx.lineWidth = 0.65 * scale;
      for (let a = -1.2; a <= 1.21; a += 0.6) {
        ctx.beginPath();
        ctx.moveTo(0, Math.sin(a) * 1.2 * scale);
        ctx.lineTo(-Math.cos(a) * 3.3 * scale, Math.sin(a) * 4.8 * scale);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      if (!isTrousers && lunge > 0.24) {
        drawTaperedLimb(cHipL.x, cHipL.y, 2.55 * scale, lerp(cHipL.x, cKneeL.x, 0.52), lerp(cHipL.y, cKneeL.y, 0.52), 2.15 * scale, pal.shortsLit, pal.shortsDark);
        drawTaperedLimb(cHipR.x, cHipR.y, 2.55 * scale, lerp(cHipR.x, cKneeR.x, 0.52), lerp(cHipR.y, cKneeR.y, 0.52), 2.15 * scale, pal.shortsLit, pal.shortsDark);
      }
      ctx.fillStyle = botGrad;
      ctx.beginPath();
      ctx.ellipse(cPelvis.x, cPelvis.y, (isTrousers ? 4.55 : 4.4) * scale, (isTrousers ? 4.1 : 3.9) * scale, pose.f, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. NON-DOMINANT ARM (radiating cleanly from broad overhead shoulders)
    const deferOffHand = pose.twoHandBlend > 0.35 || Boolean(pose.broomTop && pose.broomHead) || Boolean(pose.towHandle);
    drawTaperedLimb(cOffSh.x, cOffSh.y, 1.95 * scale, cElbowOff.x, cElbowOff.y, 1.5 * scale, pal.skinLit, pal.skinDark);
    if (!deferOffHand) {
      drawTaperedLimb(cElbowOff.x, cElbowOff.y, 1.45 * scale, cHandOff.x, cHandOff.y, 1.15 * scale, pal.skinLit, pal.skinDark);
      ctx.fillStyle = pal.skinMid;
      ctx.beginPath();
      ctx.arc(cHandOff.x, cHandOff.y, 1.25 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. BROAD TOP-DOWN ATHLETIC TORSO & SHIRT (world-space golden-hour lighting)
    const torsoGrad = ctx.createLinearGradient(
      cChest.x - SUN_X * 10 * scale,
      cChest.y - SUN_Y * 10 * scale,
      cChest.x + SUN_X * 10 * scale,
      cChest.y + SUN_Y * 10 * scale
    );
    torsoGrad.addColorStop(0, pal.shirtLit);
    torsoGrad.addColorStop(0.52, pal.shirtMid);
    torsoGrad.addColorStop(1, pal.shirtDark);

    const wHalf = p.waistW * scale;
    const wRx = pose.wrx !== undefined ? pose.wrx : pose.trx;
    const wRy = pose.wry !== undefined ? pose.wry : pose.try_;
    const waistL = { x: cWaist.x - wRx * wHalf, y: cWaist.y - wRy * wHalf };
    const waistR = { x: cWaist.x + wRx * wHalf, y: cWaist.y + wRy * wHalf };

    // Torso core connecting waist to broad sculpted shoulders
    ctx.fillStyle = torsoGrad;
    ctx.beginPath();
    ctx.moveTo(waistL.x, waistL.y);
    ctx.quadraticCurveTo(
      lerp(waistL.x, cShL.x, 0.5) - pose.trx * 1.1 * scale,
      lerp(waistL.y, cShL.y, 0.5) - pose.try_ * 1.1 * scale,
      cShL.x,
      cShL.y
    );
    // Broad rounded upper shoulder & trapezius ridge (primary overhead drone silhouette)
    ctx.quadraticCurveTo(
      cChest.x + pose.tfx * 3.9 * scale,
      cChest.y + pose.tfy * 3.9 * scale,
      cShR.x,
      cShR.y
    );
    ctx.quadraticCurveTo(
      lerp(waistR.x, cShR.x, 0.5) + pose.trx * 1.1 * scale,
      lerp(waistR.y, cShR.y, 0.5) + pose.try_ * 1.1 * scale,
      waistR.x,
      waistR.y
    );
    ctx.quadraticCurveTo(
      cPelvis.x + pose.tfx * 0.5 * scale,
      cPelvis.y + pose.tfy * 0.5 * scale,
      waistL.x,
      waistL.y
    );
    ctx.closePath();
    ctx.fill();

    // Sculpted deltoid shoulder volume for crisp top-down silhouette
    ctx.beginPath();
    ctx.arc(cShL.x, cShL.y, 2.3 * scale, 0, Math.PI * 2);
    ctx.arc(cShR.x, cShR.y, 2.3 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Optional broad contrasting shoulder panel / yoke (distant-readable doubles cue)
    if (pal.shoulderPanel) {
      const panelGrad = ctx.createLinearGradient(
        cChest.x - SUN_X * 8 * scale,
        cChest.y - SUN_Y * 8 * scale,
        cChest.x + SUN_X * 8 * scale,
        cChest.y + SUN_Y * 8 * scale
      );
      panelGrad.addColorStop(0, pal.shoulderPanel.lit);
      panelGrad.addColorStop(0.55, pal.shoulderPanel.mid || pal.shoulderPanel.lit);
      panelGrad.addColorStop(1, pal.shoulderPanel.dark);

      const panelL = { x: lerp(cShL.x, waistL.x, 0.44), y: lerp(cShL.y, waistL.y, 0.44) };
      const panelR = { x: lerp(cShR.x, waistR.x, 0.44), y: lerp(cShR.y, waistR.y, 0.44) };
      ctx.fillStyle = panelGrad;
      ctx.beginPath();
      ctx.moveTo(panelL.x, panelL.y);
      ctx.lineTo(cShL.x, cShL.y);
      ctx.quadraticCurveTo(
        cChest.x + pose.tfx * 3.9 * scale,
        cChest.y + pose.tfy * 3.9 * scale,
        cShR.x,
        cShR.y
      );
      ctx.lineTo(panelR.x, panelR.y);
      ctx.quadraticCurveTo(
        cChest.x - pose.tfx * 1.1 * scale,
        cChest.y - pose.tfy * 1.1 * scale,
        panelL.x,
        panelL.y
      );
      ctx.closePath();
      ctx.fill();
    }

    // Subtle fabric fold / athletic seam shadow across back/chest
    ctx.strokeStyle = 'rgba(12, 6, 4, 0.14)';
    ctx.lineWidth = 0.85 * scale;
    ctx.beginPath();
    ctx.moveTo(lerp(cShL.x, waistL.x, 0.35), lerp(cShL.y, waistL.y, 0.35));
    ctx.quadraticCurveTo(cChest.x, cChest.y, lerp(cShR.x, waistR.x, 0.45), lerp(cShR.y, waistR.y, 0.45));
    ctx.stroke();

    // Warm sunlit rim highlight along upper-left shoulder edge (dims smoothly in tree shade)
    if (sf > 0.08) {
      ctx.strokeStyle = `rgba(236, 218, 188, ${(0.20 * sf).toFixed(3)})`;
      ctx.lineWidth = 0.85 * scale;
      ctx.beginPath();
      ctx.moveTo(cShL.x, cShL.y);
      ctx.quadraticCurveTo(cChest.x - SUN_X * 2 * scale, cChest.y - SUN_Y * 2 * scale, cShR.x, cShR.y);
      ctx.stroke();
    }

    // 5. DOMINANT RACKET ARM + REALISTIC RACKET
    drawTaperedLimb(cDomSh.x, cDomSh.y, 2.05 * scale, cElbowDom.x, cElbowDom.y, 1.55 * scale, pal.skinLit, pal.skinDark);
    drawTaperedLimb(cElbowDom.x, cElbowDom.y, 1.5 * scale, cHandDom.x, cHandDom.y, 1.15 * scale, pal.skinLit, pal.skinDark);

    // Optional athletic wristband near racket hand
    if (pal.wristband) {
      const wx = lerp(cElbowDom.x, cHandDom.x, 0.82);
      const wy = lerp(cElbowDom.y, cHandDom.y, 0.82);
      ctx.fillStyle = pal.wristband;
      ctx.beginPath();
      ctx.arc(wx, wy, 1.45 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Racket, V-rope pull grip, or line broom drawn cleanly under the gripping hand(s)
    if (!p.cleaning) {
      drawRacket(p, pose, cHandDom, scale, pal, sf);
    } else if (pose.towHandle) {
      // Compact weathered wood pull grip bar held naturally behind lower back by both hands
      const gripWood = shadeHexForSun('#9C7E5C', sf, '#6E563D', 0.45, 0.58, 0.61, 0.69);
      const gripShadow = shadeHexForSun('#57432E', sf, null, 0, 0.66, 0.69, 0.76);
      const extX = pose.rx * 1.15 * scale;
      const extY = pose.ry * 1.15 * scale;
      ctx.lineCap = 'round';
      ctx.strokeStyle = gripShadow;
      ctx.lineWidth = 2.0 * scale;
      ctx.beginPath();
      ctx.moveTo(cHandOff.x - extX, cHandOff.y - extY);
      ctx.lineTo(cHandDom.x + extX, cHandDom.y + extY);
      ctx.stroke();
      ctx.strokeStyle = gripWood;
      ctx.lineWidth = 1.15 * scale;
      ctx.beginPath();
      ctx.moveTo(cHandOff.x - extX, cHandOff.y - extY);
      ctx.lineTo(cHandDom.x + extX, cHandDom.y + extY);
      ctx.stroke();
    } else if (pose.broomTop && pose.broomHead) {
      drawLineBroom(pose, scale, sf);
    }

    // Gripping dominant hand over the lower handle / tow grip / broom shaft
    ctx.fillStyle = pal.skinLit;
    ctx.beginPath();
    ctx.arc(cHandDom.x, cHandDom.y, 1.35 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Deferred off-hand (two-handed backhand, V-rope tow handle, or upper line-broom grip)
    if (deferOffHand) {
      drawTaperedLimb(cElbowOff.x, cElbowOff.y, 1.45 * scale, cHandOff.x, cHandOff.y, 1.15 * scale, pal.skinLit, pal.skinDark);
      ctx.fillStyle = pal.skinLit;
      ctx.beginPath();
      ctx.arc(cHandOff.x, cHandOff.y, 1.35 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sleeves / bare tank shoulders blending arms cleanly into broad torso
    if (p.sleeveStyle === 'short' || p.sleeveStyle === 'cap') {
      const slLen = p.sleeveStyle === 'short' ? 0.50 : 0.28;
      const slRad = p.sleeveStyle === 'short' ? 2.45 * scale : 2.25 * scale;
      const slLit = pal.shoulderPanel ? pal.shoulderPanel.lit : pal.shirtLit;
      const slDark = pal.shoulderPanel ? pal.shoulderPanel.dark : pal.shirtDark;
      drawTaperedLimb(
        cDomSh.x,
        cDomSh.y,
        slRad,
        lerp(cDomSh.x, cElbowDom.x, slLen),
        lerp(cDomSh.y, cElbowDom.y, slLen),
        slRad * 0.86,
        slLit,
        slDark
      );
      drawTaperedLimb(
        cOffSh.x,
        cOffSh.y,
        slRad,
        lerp(cOffSh.x, cElbowOff.x, slLen),
        lerp(cOffSh.y, cElbowOff.y, slLen),
        slRad * 0.86,
        slLit,
        slDark
      );
    } else if (p.sleeveStyle === 'tank') {
      ctx.fillStyle = pal.skinLit;
      ctx.beginPath();
      ctx.arc(cShL.x, cShL.y, 2.1 * scale, 0, Math.PI * 2);
      ctx.arc(cShR.x, cShR.y, 2.1 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. HEAD CAST OCCLUSION SHADOW ONTO OWN SHOULDER/UPPER BACK (softens in tree shade)
    const headShAlpha = 0.28 * lerp(0.32, 1.0, smoothstep(0.05, 0.85, sf));
    ctx.fillStyle = `rgba(20, 7, 3, ${headShAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(
      cHead.x + SUN_X * 3.4 * scale,
      cHead.y + SUN_Y * 3.4 * scale,
      3.8 * scale,
      3.1 * scale,
      0.55,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // 7. NECK, POLO COLLAR & SUBTLE SKIN/FACE PEEK
    if (pal.poloCollar) {
      // Folded OSK club polo collar wrapping cleanly around the neck
      ctx.save();
      ctx.translate(cNeck.x, cNeck.y);
      ctx.rotate(pose.f);
      ctx.fillStyle = pal.poloCollar;
      ctx.beginPath();
      ctx.ellipse(-0.35 * scale, 0, 3.05 * scale, 3.25 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      if (pal.poloTrim) {
        ctx.strokeStyle = pal.poloTrim;
        ctx.lineWidth = 0.55 * scale;
        ctx.beginPath();
        ctx.arc(-0.3 * scale, 0, 2.8 * scale, Math.PI * 0.42, Math.PI * 1.58);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.fillStyle = pal.skinMid;
    ctx.beginPath();
    ctx.arc(cNeck.x, cNeck.y, 2.1 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Subtle forehead/cheek peek on the facing edge of the head
    ctx.fillStyle = pal.skinLit;
    ctx.beginPath();
    ctx.ellipse(
      cHead.x + pose.fx * 1.25 * scale,
      cHead.y + pose.fy * 1.25 * scale,
      3.05 * scale,
      2.85 * scale,
      pose.f,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // 8. FLOWING ANIMATED PONYTAIL (drawn behind head crown for women)
    if (p.gender === 'female') {
      const cTailBase = c(pose.ponytailBase);
      const cTailMid = c(pose.ponytailMid);
      const cTailTip = c(pose.ponytailTip);

      // Ponytail underside shadow
      ctx.strokeStyle = pal.hairDark;
      ctx.lineWidth = (p.hairStyle === 'ponytail-wavy' ? 3.5 : 2.9) * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cTailBase.x + 0.4 * scale, cTailBase.y + 0.6 * scale);
      ctx.quadraticCurveTo(cTailMid.x + 0.4 * scale, cTailMid.y + 0.6 * scale, cTailTip.x, cTailTip.y);
      ctx.stroke();

      // Main ponytail volume
      const tailGrad = ctx.createLinearGradient(cTailBase.x, cTailBase.y, cTailTip.x, cTailTip.y);
      tailGrad.addColorStop(0, pal.hairMid);
      tailGrad.addColorStop(0.55, pal.hairLit);
      tailGrad.addColorStop(1, pal.hairDark);
      ctx.strokeStyle = tailGrad;
      ctx.lineWidth = (p.hairStyle === 'ponytail-wavy' ? 3.0 : 2.4) * scale;
      ctx.beginPath();
      ctx.moveTo(cTailBase.x, cTailBase.y);
      ctx.quadraticCurveTo(cTailMid.x, cTailMid.y, cTailTip.x, cTailTip.y);
      ctx.stroke();

      // Sunlit hair strand highlight along upper-left edge of ponytail (dims in tree shade)
      if (sf > 0.10) {
        ctx.save();
        ctx.globalAlpha = lerp(0.15, 1.0, sf);
        ctx.strokeStyle = p.hairSheen;
        ctx.lineWidth = 0.85 * scale;
        ctx.beginPath();
        ctx.moveTo(cTailBase.x - 0.5 * scale, cTailBase.y - 0.5 * scale);
        ctx.quadraticCurveTo(cTailMid.x - 0.6 * scale, cTailMid.y - 0.6 * scale, lerp(cTailMid.x, cTailTip.x, 0.7), lerp(cTailMid.y, cTailTip.y, 0.7));
        ctx.stroke();
        ctx.restore();
      }

      // Hair tie / scrunchie at ponytail base
      ctx.fillStyle = p.tieColor || '#262222';
      ctx.beginPath();
      ctx.arc(cTailBase.x, cTailBase.y, 1.35 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // 9. SCULPTED HEAD & LAYERED HAIR CROWN (golden-hour lit, sun-masked)
    const headRx = (p.gender === 'male' ? 3.85 : 3.65) * scale;
    const headRy = (p.gender === 'male' ? 3.45 : 3.35) * scale;

    const hairGrad = ctx.createRadialGradient(
      cHead.x - SUN_X * 2.1 * scale,
      cHead.y - SUN_Y * 2.1 * scale,
      0.4 * scale,
      cHead.x + SUN_X * 0.6 * scale,
      cHead.y + SUN_Y * 0.6 * scale,
      headRx * 1.35
    );
    hairGrad.addColorStop(0, pal.hairLit);
    hairGrad.addColorStop(0.55, pal.hairMid);
    hairGrad.addColorStop(1, pal.hairDark);

    ctx.save();
    ctx.translate(cHead.x, cHead.y);
    ctx.rotate(pose.f);

    if (pal.cap) {
      // Warm cream athletic tennis cap with forward-facing brim
      const brimGrad = ctx.createLinearGradient(0, -3.5 * scale, 5.4 * scale, 3.5 * scale);
      brimGrad.addColorStop(0, pal.cap.lit);
      brimGrad.addColorStop(1, pal.cap.brim || pal.cap.dark);
      ctx.fillStyle = brimGrad;
      ctx.beginPath();
      ctx.ellipse(3.3 * scale, 0, 3.0 * scale, 3.25 * scale, 0, -Math.PI * 0.55, Math.PI * 0.55);
      ctx.quadraticCurveTo(1.8 * scale, 2.2 * scale, 1.5 * scale, 0);
      ctx.quadraticCurveTo(1.8 * scale, -2.2 * scale, 3.3 * scale, -3.25 * scale);
      ctx.closePath();
      ctx.fill();

      // Subtle shadow line where brim meets crown
      ctx.strokeStyle = 'rgba(20, 14, 10, 0.22)';
      ctx.lineWidth = 0.6 * scale;
      ctx.beginPath();
      ctx.arc(0.4 * scale, 0, headRx * 0.96, -0.78, 0.78);
      ctx.stroke();

      // Sculpted sunlit cap crown
      const capGrad = ctx.createRadialGradient(
        -1.2 * scale,
        -1.1 * scale,
        0.5 * scale,
        0.5 * scale,
        0.5 * scale,
        headRx * 1.45
      );
      capGrad.addColorStop(0, pal.cap.lit);
      capGrad.addColorStop(0.58, pal.cap.mid);
      capGrad.addColorStop(1, pal.cap.dark);
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.ellipse(-0.15 * scale, 0, headRx * 1.04, headRy * 1.04, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle 6-panel cap seams + top crown button
      ctx.strokeStyle = 'rgba(25, 20, 16, 0.14)';
      ctx.lineWidth = 0.5 * scale;
      ctx.beginPath();
      ctx.moveTo(-0.3 * scale, 0);
      ctx.lineTo(headRx * 0.92, -1.6 * scale);
      ctx.moveTo(-0.3 * scale, 0);
      ctx.lineTo(headRx * 0.92, 1.6 * scale);
      ctx.moveTo(-0.3 * scale, 0);
      ctx.lineTo(-headRx * 0.92, 0);
      ctx.stroke();

      ctx.fillStyle = pal.cap.dark;
      ctx.beginPath();
      ctx.arc(-0.3 * scale, 0, 0.75 * scale, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Base hair volume
      ctx.fillStyle = hairGrad;
      ctx.beginPath();
      ctx.ellipse(-0.2 * scale, 0, headRx, headRy, 0, 0, Math.PI * 2);
      ctx.fill();

      // Specular hair sheen arc (dims smoothly in tree shade)
      if (sf > 0.10) {
        ctx.save();
        ctx.globalAlpha = lerp(0.15, 1.0, sf);
        ctx.strokeStyle = p.hairSheen;
        ctx.lineWidth = (p.gender === 'female' ? 1.3 : 1.1) * scale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(-0.3 * scale, -0.2 * scale, headRx * 0.62, -Math.PI * 0.85, -Math.PI * 0.15);
        ctx.stroke();
        ctx.restore();
      }

      // Subtle textured crown detail
      if (p.gender === 'male') {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
        ctx.lineWidth = 0.65 * scale;
        ctx.beginPath();
        ctx.moveTo(-1.8 * scale, -1.4 * scale);
        ctx.quadraticCurveTo(0.2 * scale, -0.6 * scale, 1.5 * scale, -1.1 * scale);
        ctx.moveTo(-1.5 * scale, 1.1 * scale);
        ctx.quadraticCurveTo(0.3 * scale, 0.8 * scale, 1.4 * scale, 1.3 * scale);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
        ctx.lineWidth = 0.6 * scale;
        ctx.beginPath();
        ctx.moveTo(1.8 * scale, -1.4 * scale);
        ctx.quadraticCurveTo(-0.5 * scale, -1.2 * scale, -3.2 * scale, 0);
        ctx.moveTo(1.8 * scale, 1.4 * scale);
        ctx.quadraticCurveTo(-0.5 * scale, 1.2 * scale, -3.2 * scale, 0);
        ctx.stroke();
      }
    }

    ctx.restore();
    ctx.restore();
  }

  function drawBall(court, ball, w, h, scale) {
    const ground = courtToNorm(court, ball.u, ball.v);
    const { nx, ny } = ballToNorm(court, ball.u, ball.v, ball.z, w, h, scale);
    const bx = nx * w;
    const by = ny * h;
    const z = Math.max(0, ball.z);
    const groundBx = ground.nx * w;
    const groundBy = ground.ny * h;

    // 1. Subtle grounded contact AO right beneath the ball when bouncing/rolling near clay (z < 0.22)
    if (z < 0.22) {
      const contactT = 1 - z / 0.22;
      const aoR = (2.4 + z * 2.5) * scale;
      ctx.save();
      ctx.fillStyle = `rgba(20, 7, 2, ${(0.34 * contactT).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(groundBx + 0.4 * scale, groundBy + 0.5 * scale, aoR, aoR * 0.85, 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Altitude-softened directional ground shadow drifting along (SUN_X, SUN_Y),
    //    multiplied by sampleSunFactor so ball shadows vanish cleanly inside tree shade!
    const shadowOffset = z * 13.5 * scale;
    const sx = groundBx + SUN_X * shadowOffset;
    const sy = groundBy + SUN_Y * shadowOffset;
    const shSun = smoothstep(0.05, 0.85, sampleSunFactor(sx / Math.max(1, w), sy / Math.max(1, h)));
    if (shSun > 0.01) {
      const altT = clamp(z / 3.4, 0, 1);
      const shadowRadius = (2.5 + z * 0.88) * scale;
      const shadowAlpha = clamp(0.60 - altT * 0.44, 0.14, 0.60) * shSun;
      const coreStop = clamp(0.56 - altT * 0.42, 0.10, 0.56);

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(0.6);
      ctx.scale(shadowRadius * 1.18, shadowRadius * 0.92);
      const shGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      shGrad.addColorStop(0, `rgba(22, 8, 3, ${shadowAlpha.toFixed(3)})`);
      shGrad.addColorStop(coreStop, `rgba(24, 9, 3, ${(shadowAlpha * 0.78).toFixed(3)})`);
      shGrad.addColorStop(1, 'rgba(24, 9, 3, 0)');
      ctx.fillStyle = shGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Continuous, speed-dependent shutter smear along the projected path.
    const ballSun = z > 1.3 ? 1 : lerp(sampleSunFactor(nx, ny), 1, clamp(z / 1.3, 0, 1));
    const ballR = Math.max(2.15, (3.0 + z * 0.42) * scale);
    if (ball.exposure > 0 && !prefersReducedMotion) {
      const prev = ballToNorm(court, ball.prevU, ball.prevV, ball.prevZ, w, h, scale);
      const dx = prev.nx * w - bx;
      const dy = prev.ny * h - by;
      const distance = Math.hypot(dx, dy);
      const length = Math.min(distance * ball.exposure, ballR * 9);
      if (length > ballR) {
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(Math.atan2(dy, dx));
        const blur = ctx.createLinearGradient(0, 0, length, 0);
        blur.addColorStop(0, 'rgba(255,255,177,0.68)');
        blur.addColorStop(0.5, 'rgba(244,255,99,0.24)');
        blur.addColorStop(1, 'rgba(239,251,93,0)');
        ctx.globalAlpha *= 0.65 + 0.35 * ballSun;
        ctx.fillStyle = blur;
        ctx.beginPath();
        ctx.moveTo(0, -ballR);
        ctx.lineTo(length, -ballR * 0.42);
        ctx.lineTo(length, ballR * 0.42);
        ctx.lineTo(0, ballR);
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Warm sunward catchlight and a darker rim against white court lines.
    const ballGrad = ctx.createRadialGradient(
      bx - ballR * 0.35,
      by - ballR * 0.35,
      ballR * 0.15,
      bx,
      by,
      ballR
    );
    ballGrad.addColorStop(0, shadeHexForSun('#FFFFCC', ballSun, '#ECFA90', 0.45, 0.9, 0.93, 0.87));
    ballGrad.addColorStop(0.58, shadeHexForSun('#ECFD42', ballSun, null, 0, 0.81, 0.86, 0.78));
    ballGrad.addColorStop(1, shadeHexForSun('#798810', ballSun, null, 0, 0.74, 0.76, 0.80));

    ctx.fillStyle = ballGrad;
    ctx.beginPath();
    ctx.arc(bx, by, ballR, 0, Math.PI * 2);
    ctx.fill();
  }

  // =========================================================================
  // INSTANT CLICK LOCK-IN OVERLAY (BRIDGES PENDING WAIT INTO FOCUS CHARGE)
  // =========================================================================
  function renderPendingOverlay(sim, vw, vh) {
    const pending = sim.pendingLaunch;
    if (!pending) return;

    const mediaRect = focusedMediaRect();
    const mediaScale = mediaRect.width / 1600;
    const focusScale = Math.max(0.8, mediaScale);
    const minDim = Math.min(vw, vh);

    const { nx, ny } = ballToNorm(sim.court, sim.ball.u, sim.ball.v, sim.ball.z, mediaRect.width, mediaRect.height, mediaScale);
    const ballX = mediaRect.left + nx * mediaRect.width;
    const ballY = mediaRect.top + ny * mediaRect.height;

    if (pending.spotX === null || pending.spotY === null) {
      pending.spotX = ballX;
      pending.spotY = ballY;
      pending.clickX = ballX;
      pending.clickY = ballY;
    } else {
      pending.spotX = lerp(pending.spotX, ballX, 0.24);
      pending.spotY = lerp(pending.spotY, ballY, 0.24);
    }

    const ramp = smoothstep(0, 0.18, pending.elapsed);
    const vigAlpha = 0.34 * ramp;
    pending.vigAlpha = vigAlpha;

    lctx.save();

    // Soft immediate spotlight dimming the surrounding scene while highlighting the clicked court's play
    const spotInner = 115 * focusScale;
    const spotMid = 260 * focusScale;
    const spotOuter = Math.max(spotMid + 180 * focusScale, minDim * 0.65);

    const vig = lctx.createRadialGradient(
      pending.spotX,
      pending.spotY,
      spotInner,
      pending.spotX,
      pending.spotY,
      spotOuter
    );
    vig.addColorStop(0, 'rgba(6, 8, 12, 0)');
    vig.addColorStop(clamp(spotMid / spotOuter, 0.22, 0.52), `rgba(6, 8, 12, ${(vigAlpha * 0.58).toFixed(3)})`);
    vig.addColorStop(0.78, `rgba(6, 8, 12, ${(vigAlpha * 0.88).toFixed(3)})`);
    vig.addColorStop(1, `rgba(6, 8, 12, ${vigAlpha.toFixed(3)})`);
    lctx.fillStyle = vig;
    lctx.fillRect(0, 0, vw, vh);

    // Subtle crisp white lock-in pulse right on the ball on click for unmistakable immediate feedback
    const pulseDur = 0.26;
    if (pending.elapsed < pulseDur) {
      const pT = clamp(pending.elapsed / pulseDur, 0, 1);
      const easeOut = 1 - Math.pow(1 - pT, 2.4);
      const pulseR = lerp(12, 46, easeOut) * focusScale;
      const pulseAlpha = (1 - pT) * (1 - pT) * 0.58;

      lctx.strokeStyle = `rgba(255, 255, 255, ${pulseAlpha.toFixed(3)})`;
      lctx.lineWidth = lerp(2.0, 0.8, pT);
      lctx.shadowColor = 'rgba(255, 255, 255, 0.65)';
      lctx.shadowBlur = lerp(8, 2, pT);
      lctx.beginPath();
      lctx.arc(pending.clickX, pending.clickY, pulseR, 0, Math.PI * 2);
      lctx.stroke();
    }

    lctx.restore();
  }

  // =========================================================================
  // SUBTLE ANIME FOCUS OVERLAY (CONVERGING WHITE POWER CIRCLE)
  // =========================================================================
  function renderChargeOverlay(vw, vh) {
    if (!activeCharge) return;

    const ch = activeCharge;
    const { sim, player } = ch;
    const chargeT = clamp(ch.elapsed / ch.chargeDuration, 0, 1);
    const inHitstop = ch.elapsed >= ch.chargeDuration;
    const hitstopT = inHitstop ? clamp((ch.elapsed - ch.chargeDuration) / ch.hitstopDuration, 0, 1) : 0;

    // Exact screen-space focus coordinates anchored on where the racket strikes the ball
    const mediaRect = focusedMediaRect();
    const mediaScale = mediaRect.width / 1600;
    const contactU = sim.shot ? sim.shot.strikeU : sim.ball.u;
    const contactV = sim.shot ? sim.shot.strikeV : sim.ball.v;
    const { nx, ny } = courtToNorm(sim.court, contactU, contactV);
    const cx = mediaRect.left + nx * mediaRect.width;
    const cy = mediaRect.top + ny * mediaRect.height;

    const minDim = Math.min(vw, vh);
    const ramp = smoothstep(0, 0.22, chargeT);
    const hasPendingHandoff = ch.startVigAlpha > 0.001;
    const spotBlend = smoothstep(0, 0.28, chargeT);
    const spotCx = ch.startSpotX !== null ? lerp(ch.startSpotX, cx, spotBlend) : cx;
    const spotCy = ch.startSpotY !== null ? lerp(ch.startSpotY, cy, spotBlend) : cy;

    lctx.save();

    // 1. Focused spotlight vignette: clearly darkens surroundings (never pitch black)
    // while keeping a crisp, bright focal pool right on the player hitting the ball.
    const focusScale = Math.max(0.8, mediaScale);
    const spotInner = lerp(hasPendingHandoff ? 115 : 88, 44, chargeT) * focusScale;
    const spotMid = lerp(hasPendingHandoff ? 260 : 230, 140, chargeT) * focusScale;
    const spotOuter = Math.max(spotMid + 180 * focusScale, minDim * 0.65);
    const targetVigAlpha = 0.64 + (inHitstop ? 0.04 : 0);
    const vigAlpha = hasPendingHandoff
      ? lerp(ch.startVigAlpha, targetVigAlpha, smoothstep(0, 0.45, chargeT))
      : targetVigAlpha * ramp;

    const vig = lctx.createRadialGradient(spotCx, spotCy, spotInner, spotCx, spotCy, spotOuter);
    vig.addColorStop(0, 'rgba(6, 8, 12, 0)');
    vig.addColorStop(clamp(spotMid / spotOuter, 0.22, 0.52), `rgba(6, 8, 12, ${(vigAlpha * 0.58).toFixed(3)})`);
    vig.addColorStop(0.78, `rgba(6, 8, 12, ${(vigAlpha * 0.88).toFixed(3)})`);
    vig.addColorStop(1, `rgba(6, 8, 12, ${vigAlpha.toFixed(3)})`);
    lctx.fillStyle = vig;
    lctx.fillRect(0, 0, vw, vh);

    // 2. Clean, restrained white circle contracting inward onto the player
    if (!inHitstop) {
      const primaryStartR = clamp(minDim * 0.21, 105, 185);
      const primaryEndR = 13 * Math.max(0.8, mediaScale);
      const implodeEase = Math.pow(chargeT, 1.5);
      const primaryR = lerp(primaryStartR, primaryEndR, implodeEase);
      const primaryAlpha = smoothstep(0, 0.18, chargeT) * 0.72;

      lctx.save();
      lctx.strokeStyle = `rgba(255, 255, 255, ${primaryAlpha.toFixed(3)})`;
      lctx.lineWidth = lerp(1.3, 2.2, chargeT);
      lctx.shadowColor = 'rgba(255, 255, 255, 0.7)';
      lctx.shadowBlur = lerp(6, 12, chargeT);
      lctx.beginPath();
      lctx.arc(cx, cy, primaryR, 0, Math.PI * 2);
      lctx.stroke();
      lctx.restore();

      // Single delicate trailing white ring rippling inward behind the main circle
      const trailT = (chargeT - 0.22) / 0.78;
      if (trailT > 0 && trailT < 1) {
        const trailR = lerp(primaryStartR * 0.85, 10, Math.pow(trailT, 1.55));
        const trailAlpha = Math.sin(trailT * Math.PI) * 0.36;
        lctx.save();
        lctx.strokeStyle = `rgba(255, 255, 255, ${trailAlpha.toFixed(3)})`;
        lctx.lineWidth = 1.1;
        lctx.shadowColor = 'rgba(255, 255, 255, 0.5)';
        lctx.shadowBlur = 5;
        lctx.beginPath();
        lctx.arc(cx, cy, trailR, 0, Math.PI * 2);
        lctx.stroke();
        lctx.restore();
      }

      // Subtle soft white core glow as the circle closes in
      if (chargeT > 0.55) {
        const coreT = smoothstep(0.55, 1.0, chargeT);
        const coreR = lerp(10, 22, coreT);
        const coreGrad = lctx.createRadialGradient(cx, cy, 1, cx, cy, coreR);
        coreGrad.addColorStop(0, `rgba(255, 255, 255, ${(coreT * 0.52).toFixed(3)})`);
        coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        lctx.fillStyle = coreGrad;
        lctx.beginPath();
        lctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        lctx.fill();
      }
    } else {
      // Crisp, understated contact glint right as the racket meets the ball
      const coreR = lerp(22, 30, hitstopT);
      const coreGrad = lctx.createRadialGradient(cx, cy, 1, cx, cy, coreR);
      coreGrad.addColorStop(0, 'rgba(255, 255, 255, 0.75)');
      coreGrad.addColorStop(0.5, 'rgba(255, 252, 240, 0.25)');
      coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      lctx.fillStyle = coreGrad;
      lctx.beginPath();
      lctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      lctx.fill();

      lctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      lctx.lineWidth = 2.0;
      lctx.shadowColor = 'rgba(255, 255, 255, 0.75)';
      lctx.shadowBlur = 8;
      lctx.beginPath();
      lctx.arc(cx, cy, lerp(12, 24, hitstopT), 0, Math.PI * 2);
      lctx.stroke();
    }

    lctx.restore();
  }

  // =========================================================================
  // SKY-LAUNCH TENNIS BALL TRANSITION (FULL VIEWPORT -> MACRO FELT HANDOFF)
  // =========================================================================
  function updateAndRenderLaunch(dt, vw, vh) {
    if (!activeLaunch) return;

    activeLaunch.elapsed += dt;

    const { elapsed, duration } = activeLaunch;
    const tRise = clamp(elapsed / duration, 0, 1);

    // Explosive immediate launch off the strings (never slow-mo at start)
    // accelerating smoothly all the way until the ball fills the camera lens
    const rCurve = Math.pow(tRise, 0.78);
    const maxR = Math.hypot(vw, vh) * 0.54;
    const radius = activeLaunch.startR * Math.pow(maxR / activeLaunch.startR, rCurve);

    // Direct straight-line shot from the exact racket contact point straight into the camera center
    const moveT = 1 - Math.pow(1 - tRise, 1.55);
    const cx = lerp(activeLaunch.startVx, vw * 0.5, moveT);
    const cy = lerp(activeLaunch.startVy, vh * 0.5, moveT);

    // Brisk spin off the racket that locks cleanly to 0 rad ("gerade") right as the OSK stamp fills the lens
    const spinT = clamp(tRise / 0.88, 0, 1);
    const spinEase = 1 - Math.pow(1 - spinT, 2.2);
    const currentSpin = lerp(activeLaunch.startSpin, 0, spinEase);

    // Smooth felt-veil opacity behind the ball (0 -> 1 between t=0.88 and t=0.95)
    // so the color-matched macro felt curtain is 100% opaque BEFORE the ball starts dissolving.
    const veilAlpha = smoothstep(0.88, 0.95, tRise);
    if (typeof activeLaunch.onProgress === 'function') {
      activeLaunch.onProgress(tRise, veilAlpha);
    }

    // Trigger booking view mount & felt curtain lift right as the ball finishes melting into the felt
    if (elapsed >= duration && !activeLaunch.peakTriggered) {
      activeLaunch.peakTriggered = true;
      const peakCb = activeLaunch.onPeakFill;
      const doneCb = activeLaunch.onComplete;
      const peakStampWidth = Math.min(maxR * 2.38 * STAMP_W_NORM, window.innerWidth * 0.86);
      activeLaunch = null;
      resetStageFocus();
      if (typeof peakCb === 'function') peakCb(peakStampWidth);
      if (typeof doneCb === 'function') doneCb();
      return;
    }

    // As the ball covers 100% of the viewport (t=0.95..1.0), softly dissolve the ball's felt into
    // the already-100%-opaque color-matched felt curtain sitting right underneath it.
    const ballAlpha = 1 - smoothstep(0.95, 1.0, tRise);

    // Smooth continuity: keep the radial spotlight vignette anchored on the strike point
    // as the ball leaves the racket, gradually deepening into the atmospheric backdrop.
    const vigFade = 1 - veilAlpha;
    if (vigFade > 0.004) {
      const focusScale = Math.max(0.8, activeLaunch.mediaScale);
      const blendT = smoothstep(0, 0.55, tRise);
      const spotInner = lerp(44, 24, blendT) * focusScale;
      const spotOuter = Math.max(320 * focusScale, Math.min(vw, vh) * 0.65);
      const innerAlpha = lerp(0.0, 0.42, blendT) * vigFade;
      const outerAlpha = lerp(0.66, 0.58, blendT) * vigFade;

      lctx.save();
      const vig = lctx.createRadialGradient(
        activeLaunch.startVx,
        activeLaunch.startVy,
        spotInner,
        activeLaunch.startVx,
        activeLaunch.startVy,
        spotOuter
      );
      vig.addColorStop(0, `rgba(6, 8, 12, ${innerAlpha.toFixed(3)})`);
      vig.addColorStop(0.45, `rgba(6, 8, 12, ${(lerp(innerAlpha, outerAlpha, 0.58)).toFixed(3)})`);
      vig.addColorStop(1, `rgba(6, 8, 12, ${outerAlpha.toFixed(3)})`);
      lctx.fillStyle = vig;
      lctx.fillRect(0, 0, vw, vh);
      lctx.restore();
    }

    // Single crisp, subtle expanding white contact ring right as the ball leaves the racket
    if (elapsed < activeLaunch.impactDuration) {
      const burstT = clamp(elapsed / activeLaunch.impactDuration, 0, 1);
      const easeOut = 1 - Math.pow(1 - burstT, 2.8);
      const ox = activeLaunch.startVx;
      const oy = activeLaunch.startVy;
      const shockR = lerp(18, clamp(Math.min(vw, vh) * 0.16, 80, 140), easeOut);
      const shockAlpha = (1 - burstT) * (1 - burstT) * 0.55;

      lctx.save();
      lctx.strokeStyle = `rgba(255, 255, 255, ${shockAlpha.toFixed(3)})`;
      lctx.lineWidth = lerp(2.2, 0.5, burstT);
      lctx.shadowColor = 'rgba(255, 255, 255, 0.65)';
      lctx.shadowBlur = lerp(8, 2, burstT);
      lctx.beginPath();
      lctx.arc(ox, oy, shockR, 0, Math.PI * 2);
      lctx.stroke();
      lctx.restore();
    }

    lctx.save();

    // Soft cast shadow far below on the clay while ball is rising
    if (tRise < 0.65) {
      const shAlpha = (1 - tRise / 0.65) * 0.34;
      const shOffset = tRise * 200 * activeLaunch.mediaScale;
      lctx.fillStyle = `rgba(22, 8, 3, ${shAlpha.toFixed(3)})`;
      lctx.beginPath();
      lctx.arc(
        activeLaunch.startVx + SUN_X * shOffset,
        activeLaunch.startVy + SUN_Y * shOffset,
        (4 + tRise * 20) * activeLaunch.mediaScale,
        0,
        Math.PI * 2
      );
      lctx.fill();
    }

    // Draw the real photographic fuzzy OSK tennis ball!
    lctx.globalAlpha = ballAlpha;
    lctx.translate(cx, cy);
    lctx.rotate(currentSpin);

    const drawSize = radius * 2.38;

    if (oskBallSprite) {
      // Align the ball sprite so its stamped OSK wordmark sits dead-center at (0, 0)
      const halo = lctx.createRadialGradient(0, 0, radius * 0.65, 0, 0, radius * 1.3);
      halo.addColorStop(0, 'rgba(8, 9, 11, 0.32)');
      halo.addColorStop(1, 'rgba(8, 9, 11, 0)');
      lctx.fillStyle = halo;
      lctx.beginPath();
      lctx.arc(0, 0, radius * 1.3, 0, Math.PI * 2);
      lctx.fill();
      lctx.drawImage(
        oskBallSprite,
        -drawSize * STAMP_CX_NORM,
        -drawSize * STAMP_CY_NORM,
        drawSize,
        drawSize
      );
    } else {
      // Fallback if image hasn't finished loading yet
      lctx.fillStyle = '#D8B22F';
      lctx.beginPath();
      lctx.arc(0, 0, radius, 0, Math.PI * 2);
      lctx.fill();
    }

    // As the ball's yellow felt dissolves into the color-matched felt curtain (t=0.92..1.0),
    // hold the exact extracted OSK stamp at full 1.0 opacity in the exact same pixel rectangle
    // so the ink never dips/fades and hands off invisibly to .felt-transition-mark at t=1.0!
    if (oskStampSprite && ballAlpha < 0.999) {
      const stampW = drawSize * STAMP_W_NORM;
      const stampH = drawSize * STAMP_H_NORM;
      lctx.shadowColor = 'transparent';
      lctx.shadowBlur = 0;
      lctx.globalAlpha = 1;
      lctx.drawImage(oskStampSprite, -stampW * 0.5, -stampH * 0.5, stampW, stampH);
    }

    lctx.restore();
  }

  // =========================================================================
  // AMBIENT OVERHEAD BIRDS, LANDING CROW & ALTITUDE-PROJECTED CAST SHADOWS
  // Naturalistic Alpine flybys (swift/swallow, wood-pigeon/dove, carrion crow)
  // with anatomical overhead silhouettes, golden-hour shading, wingbeat motion
  // blur, curved flap-glide flight, tree-shadow-coupled soft high-altitude
  // shadows, and an occasional landing crow that hops away from players.
  // =========================================================================
  const BIRD_SPECIES = [
    {
      id: 'swift',
      halfSpan: 17.6,
      bodyLen: 9.2,
      bodyWidth: 1.75,
      wingChord: 3.1,
      tailStyle: 'forked',
      tailLen: 5.9,
      tailSpread: 3.0,
      speedMin: 210,
      speedMax: 262,
      flapFreqMin: 5.4,
      flapFreqMax: 6.6,
      flapBeats: [4, 6],
      glideDur: [0.85, 1.75],
      lit: '#584a3f',
      mid: '#433830',
      dark: '#322a24',
      backLit: '#52453b',
      rim: 'rgba(250, 222, 182, 0.30)',
    },
    {
      id: 'dove',
      halfSpan: 16.6,
      bodyLen: 12.0,
      bodyWidth: 2.85,
      wingChord: 6.4,
      tailStyle: 'fanned',
      tailLen: 6.7,
      tailSpread: 3.6,
      speedMin: 174,
      speedMax: 218,
      flapFreqMin: 4.2,
      flapFreqMax: 5.1,
      flapBeats: [4, 6],
      glideDur: [0.75, 1.50],
      lit: '#bfb4a5',
      mid: '#a89f93',
      dark: '#756f69',
      accent: '#cec3b4',
      wingbar: 'rgba(64, 60, 58, 0.36)',
      tailBand: 'rgba(56, 52, 50, 0.42)',
      rim: 'rgba(255, 238, 206, 0.38)',
    },
    {
      id: 'crow',
      halfSpan: 20.2,
      bodyLen: 13.4,
      bodyWidth: 3.05,
      wingChord: 7.7,
      tailStyle: 'rounded',
      tailLen: 7.0,
      tailSpread: 3.9,
      speedMin: 158,
      speedMax: 202,
      flapFreqMin: 3.2,
      flapFreqMax: 4.0,
      flapBeats: [3, 5],
      glideDur: [1.10, 2.25],
      lit: '#35353a',
      mid: '#2c2d32',
      dark: '#222327',
      sheenLit: '#685f56',
      sheenMid: '#545250',
      rim: 'rgba(248, 218, 178, 0.30)',
    },
  ];

  function getBirdSpeciesById(id) {
    return BIRD_SPECIES.find((sp) => sp.id === id) || BIRD_SPECIES[0];
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function getBirdShadowOffset(alt) {
    const groundHeight = lerp(3.2, 0, smoothstep(0, 8, alt));
    const effAlt = alt + groundHeight;
    const altScale = SHADOW_Z_SCALE * lerp(1.0, 1.38, smoothstep(0, 85, alt));
    return {
      dx: SUN_X * effAlt * altScale,
      dy: SUN_Y * effAlt * altScale,
    };
  }

  const SUN_LEN = Math.hypot(SUN_X, SUN_Y);
  const SUN_DIR_X = SUN_X / SUN_LEN;
  const SUN_DIR_Y = SUN_Y / SUN_LEN;

  const birds = [];
  let birdSpawnCooldown = rand(8, 16); // Quiet initial delay before the first rare flyby
  let crowSpawnCounter = 0;

  function findNearestPlayerRef(bx, by, refW, refH) {
    let minDist = Infinity;
    let nearestX = bx;
    let nearestY = by;
    if (typeof sims === 'undefined' || !Array.isArray(sims)) {
      return { dist: minDist, x: nearestX, y: nearestY };
    }
    for (let s = 0; s < sims.length; s++) {
      const sim = sims[s];
      const court = sim.court;
      const players = sim.players;
      for (let j = 0; j < players.length; j++) {
        const p = players[j];
        const { nx, ny } = courtToNorm(court, p.u, p.v);
        const px = nx * refW;
        const py = ny * refH;
        const d = Math.hypot(bx - px, by - py);
        if (d < minDist) {
          minDist = d;
          nearestX = px;
          nearestY = py;
        }
      }
    }
    return { dist: minDist, x: nearestX, y: nearestY };
  }

  function createLandingCrow(refH = 900) {
    const refW = 1600;
    const species = getBirdSpeciesById('crow');

    // Pick a quiet outer clay/gravel sideline perch (Court 1 left or Court 2 right)
    // avoiding spots directly next to an active player.
    let bestCandidate = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const nx = side < 0 ? rand(0.172, 0.203) : rand(0.797, 0.828);
      const ny = rand(0.26, 0.74);
      const px = nx * refW;
      const py = ny * refH;
      const nearest = findNearestPlayerRef(px, py, refW, refH);
      if (!bestCandidate || nearest.dist > bestCandidate.dist) {
        bestCandidate = { side, x: px, y: py, dist: nearest.dist };
      }
      if (nearest.dist > 140) break;
    }

    const perchSide = bestCandidate.side;
    const perchX = bestCandidate.x;
    const perchY = bestCandidate.y;

    // Enter organically from the nearest outer treeline edge on a gentle curved arc
    const startX = perchSide < 0 ? -190 : refW + 190;
    const startY = clamp(perchY + rand(-240, 240), refH * 0.08, refH * 0.92);
    const directHeading = Math.atan2(perchY - startY, perchX - startX);
    const approachCurve = (startY < perchY ? -1 : 1) * rand(0.14, 0.28);
    const startAlt = rand(96, 124);

    birds.push({
      species,
      isLandingCrow: true,
      wantsLanding: true,
      flightState: 'fly',
      perchSide,
      perchX,
      perchY,
      approachStartAlt: startAlt,
      approachStartDist: 330,
      targetCruiseAlt: rand(112, 155),
      x: startX,
      y: startY,
      alt: startAlt,
      heading: wrapAngle(directHeading + approachCurve),
      speed: rand(species.speedMin, species.speedMax * 0.95),
      cruiseSpeed: rand(species.speedMin, species.speedMax),
      sizeScale: rand(0.95, 1.08),
      turnRate: 0,
      curTurnVel: 0,
      wanderPhase: rand(0, Math.PI * 2),
      wanderFreq: rand(0.45, 0.75),
      flapPhase: rand(0, Math.PI * 2),
      flapFreq: rand(species.flapFreqMin, species.flapFreqMax),
      mode: 'flap',
      beatsRemaining: Math.floor(rand(species.flapBeats[0], species.flapBeats[1] + 0.99)),
      modeTimer: 0,
      glideBlend: 0,
      foldBlend: 0,
      flareBlend: 0,
      perchTimer: rand(12, 22),
      hopsDone: 0,
      maxHops: Math.random() < 0.55 ? 2 : 3,
      alertRadius: rand(90, 114),
      hopCooldown: 0,
      hopChainLeft: 0,
      hopElapsed: 0,
      hopDuration: 0.32,
      hopStartX: perchX,
      hopStartY: perchY,
      hopTargetX: perchX,
      hopTargetY: perchY,
      hopPeakAlt: 11,
      headYaw: 0,
      headTargetYaw: 0,
      headTurnTimer: rand(0.9, 2.2),
      peckTimer: rand(2.2, 5.0),
      peckPhase: 0,
      takeoffHeading: directHeading + Math.PI,
      age: 0,
      flyAwayAge: 0,
    });
  }

  function createBirdFlock(refH = 900, forcedSpeciesId = null) {
    const refW = 1600;
    const margin = 250;
    const species = forcedSpeciesId
      ? getBirdSpeciesById(forcedSpeciesId)
      : BIRD_SPECIES[Math.floor(Math.random() * BIRD_SPECIES.length)];

    // Every 2nd natural crow event becomes a landing crow (if none is already visiting)
    if (species.id === 'crow' && !forcedSpeciesId) {
      crowSpawnCounter += 1;
      const hasLandingCrow = birds.some((b) => b.isLandingCrow);
      if (crowSpawnCounter % 2 === 0 && !hasLandingCrow) {
        createLandingCrow(refH);
        return;
      }
    }

    // Mostly solo (~72%), occasionally a loose pair (~22%), rarely a small trio (~6%)
    const rCount = Math.random();
    const count = rCount < 0.72 ? 1 : rCount < 0.94 ? 2 : 3;

    // Entry edge: predominantly treetop-to-treetop across left/right (72%), occasionally top/bottom
    const rEdge = Math.random();
    let startX;
    let startY;
    let targetX;
    let targetY;

    if (rEdge < 0.36) {
      startX = -margin;
      startY = rand(refH * 0.10, refH * 0.78);
      targetX = refW + margin;
      targetY = rand(refH * 0.12, refH * 0.80);
    } else if (rEdge < 0.72) {
      startX = refW + margin;
      startY = rand(refH * 0.10, refH * 0.78);
      targetX = -margin;
      targetY = rand(refH * 0.12, refH * 0.80);
    } else if (rEdge < 0.88) {
      startX = rand(refW * 0.15, refW * 0.85);
      startY = -margin;
      targetX = rand(refW * 0.15, refW * 0.85);
      targetY = refH + margin;
    } else {
      startX = rand(refW * 0.15, refW * 0.85);
      startY = refH + margin;
      targetX = rand(refW * 0.15, refW * 0.85);
      targetY = -margin;
    }

    // Gentle organic curved flight path compensated so the arc sweeps smoothly across the courts
    const baseSpeed = rand(species.speedMin, species.speedMax);
    const travelDist = Math.hypot(targetX - startX, targetY - startY);
    const estCrossTime = travelDist / Math.max(120, baseSpeed);
    const turnSign = Math.random() < 0.5 ? 1 : -1;
    const baseTurn = turnSign * rand(0.048, 0.102);
    const baseHeading = wrapAngle(Math.atan2(targetY - startY, targetX - startX) - baseTurn * estCrossTime * 0.44);
    const baseAlt = rand(105, 178);

    const fwdX = Math.cos(baseHeading);
    const fwdY = Math.sin(baseHeading);
    const sideX = -fwdY;
    const sideY = fwdX;

    for (let i = 0; i < count; i++) {
      // Organic loose trailing offset for pair/trio
      const trailBack = i === 0 ? 0 : i * rand(40, 72);
      const sideOffset = i === 0 ? 0 : (i % 2 === 1 ? 1 : -1) * rand(30, 60);
      const startInGlide = Math.random() < 0.35;
      const turnRate = baseTurn + rand(-0.012, 0.012);

      birds.push({
        species,
        isLandingCrow: false,
        wantsLanding: false,
        flightState: 'fly',
        x: startX - fwdX * trailBack + sideX * sideOffset,
        y: startY - fwdY * trailBack + sideY * sideOffset,
        alt: clamp(baseAlt + rand(-14, 14), 95, 190),
        heading: wrapAngle(baseHeading + rand(-0.045, 0.045)),
        speed: baseSpeed * rand(0.95, 1.05),
        cruiseSpeed: baseSpeed * rand(0.95, 1.05),
        sizeScale: rand(0.92, 1.08),
        turnRate,
        curTurnVel: turnRate,
        wanderPhase: rand(0, Math.PI * 2),
        wanderFreq: rand(0.42, 0.78),
        flapPhase: rand(0, Math.PI * 2),
        flapFreq: rand(species.flapFreqMin, species.flapFreqMax),
        mode: startInGlide ? 'glide' : 'flap',
        beatsRemaining: Math.floor(rand(species.flapBeats[0], species.flapBeats[1] + 0.99)),
        modeTimer: startInGlide ? rand(species.glideDur[0], species.glideDur[1]) : 0,
        glideBlend: startInGlide ? 1 : 0,
        foldBlend: 0,
        flareBlend: 0,
        headYaw: 0,
        peckPhase: 0,
        age: 0,
        flyAwayAge: 0,
      });
    }
  }

  function startCrowHop(b, awayFromX, awayFromY, refW, refH) {
    let dx = b.x - awayFromX;
    let dy = b.y - awayFromY;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) {
      dx = b.perchSide;
      dy = rand(-0.4, 0.4);
    } else {
      dx /= len;
      dy /= len;
    }

    // Add slight natural crow hop jitter & bias gently toward the outer sideline edge
    const hopAng = Math.atan2(dy, dx) + rand(-0.34, 0.34);
    const hopDist = rand(28, 44);
    const minX = b.perchSide < 0 ? refW * 0.145 : refW * 0.788;
    const maxX = b.perchSide < 0 ? refW * 0.210 : refW * 0.855;
    const minY = refH * 0.18;
    const maxY = refH * 0.82;

    let tx = clamp(b.x + Math.cos(hopAng) * hopDist, minX, maxX);
    let ty = clamp(b.y + Math.sin(hopAng) * hopDist, minY, maxY);

    // If cornered vertically/horizontally, deflect along the sideline away from the player
    if (Math.hypot(tx - b.x, ty - b.y) < 16) {
      const yDir = b.y >= awayFromY ? 1 : -1;
      tx = clamp(b.x + b.perchSide * 18, minX, maxX);
      ty = clamp(b.y + yDir * rand(30, 46), minY, maxY);
    }

    b.flightState = 'hop';
    b.hopElapsed = 0;
    b.hopDuration = rand(0.28, 0.36);
    b.hopStartX = b.x;
    b.hopStartY = b.y;
    b.hopTargetX = tx;
    b.hopTargetY = ty;
    b.hopPeakAlt = rand(9, 14);
    b.peckPhase = 0;
  }

  function startCrowTakeoff(b, awayFromX, awayFromY, refW, refH) {
    b.flightState = 'takeoff';
    b.wantsLanding = false;
    b.mode = 'flap';
    b.glideBlend = 0;
    b.flareBlend = 0.25;
    b.peckPhase = 0;
    b.headYaw = 0;
    b.beatsRemaining = Math.floor(rand(4, 6.99));

    // Steer away from the player and out toward open sky/treeline
    let dx = b.x - awayFromX;
    let dy = b.y - awayFromY;
    const dLen = Math.hypot(dx, dy);
    if (dLen > 1) {
      dx /= dLen;
      dy /= dLen;
    } else {
      dx = b.perchSide;
      dy = rand(-0.4, 0.4);
    }
    // Slight preference to angle outward or diagonally across open space
    const outBiasX = dx * 0.65 + b.perchSide * 0.55;
    const outBiasY = dy * 0.75 + (b.y > refH * 0.5 ? 0.22 : -0.22);
    b.takeoffHeading = Math.atan2(outBiasY, outBiasX) + rand(-0.28, 0.28);
    b.speed = Math.max(b.speed, 48);
    b.turnRate = (Math.random() < 0.5 ? 1 : -1) * rand(0.055, 0.098);
    b.targetCruiseAlt = rand(115, 165);
  }

  function advanceFlapGlideRhythm(b, dt, forceFlap = false, freqMul = 1) {
    if (forceFlap) {
      b.mode = 'flap';
      b.glideBlend = lerp(b.glideBlend, 0, Math.min(1, dt * 11));
      b.flapPhase += dt * b.flapFreq * freqMul * Math.PI * 2;
      return;
    }

    if (b.mode === 'flap') {
      b.glideBlend = lerp(b.glideBlend, 0, Math.min(1, dt * 8.5));
      const prevCycles = Math.floor(b.flapPhase / (Math.PI * 2));
      b.flapPhase += dt * b.flapFreq * freqMul * Math.PI * 2;
      const newCycles = Math.floor(b.flapPhase / (Math.PI * 2));
      if (newCycles > prevCycles) {
        b.beatsRemaining -= newCycles - prevCycles;
        if (b.beatsRemaining <= 0) {
          b.mode = 'glide';
          b.modeTimer = rand(b.species.glideDur[0], b.species.glideDur[1]);
          // Settle phase cleanly at the glide arch neutral position
          b.flapPhase = newCycles * Math.PI * 2;
        }
      }
    } else {
      b.glideBlend = lerp(b.glideBlend, 1, Math.min(1, dt * 6.5));
      b.modeTimer -= dt;
      if (b.modeTimer <= 0) {
        b.mode = 'flap';
        b.beatsRemaining = Math.floor(rand(b.species.flapBeats[0], b.species.flapBeats[1] + 0.99));
      }
    }
  }

  function updateBirds(dt, w, h) {
    if (prefersReducedMotion || w <= 0 || h <= 0) return;

    const refW = 1600;
    const refH = (1600 * h) / w;

    if (birds.length === 0) {
      birdSpawnCooldown -= dt;
      if (birdSpawnCooldown <= 0) {
        createBirdFlock(refH);
        // Rare cadence: 24–48 seconds between flybys so the scene stays calm and uncluttered
        birdSpawnCooldown = rand(24, 48);
      }
      return;
    }

    const despawnPad = 340;
    for (let i = birds.length - 1; i >= 0; i--) {
      const b = birds[i];
      b.age += dt;

      if (b.flightState === 'approach') {
        const dx = b.perchX - b.x;
        const dy = b.perchY - b.y;
        const dist = Math.hypot(dx, dy);
        const desiredHeading = Math.atan2(dy, dx);
        const hDiff = wrapAngle(desiredHeading - b.heading);
        const turnStep = clamp(hDiff * 4.2, -2.4, 2.4);
        b.heading = wrapAngle(b.heading + turnStep * dt);
        b.curTurnVel = lerp(b.curTurnVel, turnStep * 0.25, Math.min(1, dt * 8));

        const prog = clamp(1 - dist / Math.max(80, b.approachStartDist), 0, 1);
        const easeDown = smoothstep(0, 1, prog);
        b.alt = lerp(b.approachStartAlt, 0, Math.pow(easeDown, 0.85));
        b.speed = lerp(b.cruiseSpeed * 0.92, 26, Math.pow(prog, 0.72));
        b.flareBlend = lerp(b.flareBlend, smoothstep(0.32, 0.92, prog), Math.min(1, dt * 7));
        b.foldBlend = lerp(b.foldBlend, 0, Math.min(1, dt * 8));

        // Gentle glide-in early, then brisk braking wingbeats right before touchdown
        const brakingFlap = prog > 0.56;
        advanceFlapGlideRhythm(b, dt, brakingFlap, brakingFlap ? 1.28 : 1.0);

        const moveDist = Math.min(dist, b.speed * dt);
        b.x += Math.cos(b.heading) * moveDist;
        b.y += Math.sin(b.heading) * moveDist;

        if (dist <= 7.5) {
          b.x = b.perchX;
          b.y = b.perchY;
          b.alt = 0;
          b.speed = 0;
          b.flightState = 'perched';
          b.perchTimer = rand(12, 22);
          b.hopCooldown = 0.45;
          b.curTurnVel = 0;
          // Angle slightly inward to curiously watch the court
          const watchHeading = b.perchSide < 0 ? rand(-0.55, 0.55) : Math.PI + rand(-0.55, 0.55);
          b.heading = wrapAngle(watchHeading);
        }
        continue;
      }

      if (b.flightState === 'perched') {
        b.alt = 0;
        b.speed = 0;
        b.curTurnVel = lerp(b.curTurnVel, 0, Math.min(1, dt * 10));
        b.foldBlend = lerp(b.foldBlend, 1, Math.min(1, dt * 7.5));
        b.flareBlend = lerp(b.flareBlend, 0, Math.min(1, dt * 8));
        b.perchTimer -= dt;
        b.hopCooldown = Math.max(0, b.hopCooldown - dt);

        // Curious little crow head-turns
        b.headTurnTimer -= dt;
        if (b.headTurnTimer <= 0) {
          b.headTargetYaw = rand(-0.52, 0.52);
          b.headTurnTimer = rand(1.1, 2.7);
        }
        b.headYaw = lerp(b.headYaw, b.headTargetYaw, Math.min(1, dt * 13));

        // Occasional quick peck at the clay/gravel edge
        if (b.peckPhase > 0) {
          b.peckPhase += dt / 0.36;
          if (b.peckPhase >= 1) {
            b.peckPhase = 0;
            b.peckTimer = rand(2.6, 5.8);
          }
        } else {
          b.peckTimer -= dt;
          if (b.peckTimer <= 0 && b.foldBlend > 0.85) {
            b.peckPhase = 0.01;
          }
        }

        // React to nearby players: hop away at alertRadius, take off if very close or after hops/timeout
        const nearest = findNearestPlayerRef(b.x, b.y, refW, refH);
        if (nearest.dist < 65 || b.perchTimer <= 0) {
          startCrowTakeoff(b, nearest.x, nearest.y, refW, refH);
        } else if (b.hopCooldown <= 0 && nearest.dist < b.alertRadius) {
          if (b.hopsDone >= b.maxHops) {
            startCrowTakeoff(b, nearest.x, nearest.y, refW, refH);
          } else {
            b.hopChainLeft = Math.random() < 0.52 ? 1 : 0;
            startCrowHop(b, nearest.x, nearest.y, refW, refH);
          }
        }
        continue;
      }

      if (b.flightState === 'hop') {
        b.hopElapsed += dt;
        const t = clamp(b.hopElapsed / Math.max(0.12, b.hopDuration), 0, 1);
        b.x = lerp(b.hopStartX, b.hopTargetX, t);
        b.y = lerp(b.hopStartY, b.hopTargetY, t);
        const hopArc = Math.sin(t * Math.PI);
        b.alt = hopArc * b.hopPeakAlt;

        // Turn smoothly toward hop vector & pop wings slightly open mid-bounce
        const hopHeading = Math.atan2(b.hopTargetY - b.hopStartY, b.hopTargetX - b.hopStartX);
        b.heading = wrapAngle(b.heading + wrapAngle(hopHeading - b.heading) * Math.min(1, dt * 16));
        b.foldBlend = lerp(1, 0.34, hopArc);
        b.flareBlend = hopArc * 0.35;
        b.headYaw = lerp(b.headYaw, 0, Math.min(1, dt * 12));
        b.flapPhase += dt * b.flapFreq * 1.4 * Math.PI * 2;

        // Abort hop immediately into takeoff if player charges right up to it
        const nearest = findNearestPlayerRef(b.x, b.y, refW, refH);
        if (nearest.dist < 58) {
          startCrowTakeoff(b, nearest.x, nearest.y, refW, refH);
          continue;
        }

        if (t >= 1) {
          b.x = b.hopTargetX;
          b.y = b.hopTargetY;
          b.alt = 0;
          b.hopsDone += 1;
          if (b.hopChainLeft > 0 && b.hopsDone < b.maxHops) {
            b.hopChainLeft -= 1;
            startCrowHop(b, nearest.x, nearest.y, refW, refH);
          } else {
            b.flightState = 'perched';
            b.hopCooldown = 0.38;
          }
        }
        continue;
      }

      if (b.flightState === 'takeoff') {
        b.foldBlend = lerp(b.foldBlend, 0, Math.min(1, dt * 13));
        b.flareBlend = lerp(b.flareBlend, 0, Math.min(1, dt * 4.5));
        const hDiff = wrapAngle(b.takeoffHeading - b.heading);
        const turnStep = clamp(hDiff * 3.8, -2.5, 2.5);
        b.heading = wrapAngle(b.heading + turnStep * dt);
        b.curTurnVel = lerp(b.curTurnVel, turnStep * 0.28, Math.min(1, dt * 7));

        // Vigorous climbing wingbeats accelerating smoothly back into cruising curved flight
        advanceFlapGlideRhythm(b, dt, true, 1.38);
        b.speed = lerp(b.speed, b.cruiseSpeed, Math.min(1, dt * 2.4));
        b.alt = lerp(b.alt, b.targetCruiseAlt, Math.min(1, dt * 1.65));

        b.x += Math.cos(b.heading) * b.speed * dt;
        b.y += Math.sin(b.heading) * b.speed * dt;

        if (b.alt >= b.targetCruiseAlt * 0.86) {
          b.flightState = 'fly';
          b.wantsLanding = false;
          b.beatsRemaining = Math.floor(rand(2, 4.99));
        }
        continue;
      }

      // Standard curved flight ('fly') — also handles initial cruise-in for a landing crow
      b.foldBlend = lerp(b.foldBlend, 0, Math.min(1, dt * 10));
      b.flareBlend = lerp(b.flareBlend, 0, Math.min(1, dt * 6));

      if (b.wantsLanding) {
        const dx = b.perchX - b.x;
        const dy = b.perchY - b.y;
        const dist = Math.hypot(dx, dy);
        const desiredHeading = Math.atan2(dy, dx);
        const turnStep = clamp(wrapAngle(desiredHeading - b.heading) * 2.2, -1.2, 1.2);
        b.heading = wrapAngle(b.heading + turnStep * dt);
        b.curTurnVel = lerp(b.curTurnVel, turnStep * 0.35, Math.min(1, dt * 6));
        advanceFlapGlideRhythm(b, dt, false, 1.0);

        const flapBoost = (1 - b.glideBlend) * (0.045 * Math.sin(b.flapPhase));
        const curSpeed = b.speed * (1 + flapBoost);
        b.x += Math.cos(b.heading) * curSpeed * dt;
        b.y += Math.sin(b.heading) * curSpeed * dt;

        if (dist <= b.approachStartDist) {
          b.flightState = 'approach';
          b.approachStartAlt = b.alt;
          b.approachStartDist = Math.max(120, dist);
        }
        continue;
      }

      // Free curved flight with sinusoidal banking drift
      b.flyAwayAge = (b.flyAwayAge || 0) + dt;
      const wander = Math.sin(b.wanderPhase + b.age * b.wanderFreq) * 0.042;
      const turnVel = b.turnRate + wander;
      b.heading = wrapAngle(b.heading + turnVel * dt);
      b.curTurnVel = lerp(b.curTurnVel, turnVel, Math.min(1, dt * 6));

      advanceFlapGlideRhythm(b, dt, false, 1.0);

      // Slight forward thrust pulse during active wingbeats vs smooth glide
      const flapBoost = (1 - b.glideBlend) * (0.048 * Math.sin(b.flapPhase));
      const curSpeed = b.speed * (1 + flapBoost);
      b.x += Math.cos(b.heading) * curSpeed * dt;
      b.y += Math.sin(b.heading) * curSpeed * dt;

      // Despawn only once BOTH the bird and its projected shadow are cleanly off-screen
      const shOff = getBirdShadowOffset(b.alt);
      const shX = b.x + shOff.dx;
      const shY = b.y + shOff.dy;
      const birdOut =
        b.x < -despawnPad || b.x > refW + despawnPad || b.y < -despawnPad || b.y > refH + despawnPad;
      const shadowOut =
        shX < -despawnPad || shX > refW + despawnPad || shY < -despawnPad || shY > refH + despawnPad;

      if ((birdOut && shadowOut) || b.flyAwayAge > 26 || b.age > 90) {
        birds.splice(i, 1);
      }
    }
  }

  function getBirdWingKinematicsAt(b, phase) {
    const stroke = Math.sin(phase);
    const strokeVel = Math.cos(phase) * (1 - b.glideBlend);
    const flare = clamp(b.flareBlend || 0, 0, 1);
    const fold = clamp(b.foldBlend || 0, 0, 1);

    // Overhead wing foreshortening: narrows & sweeps slightly on upstroke, opens wide on downstroke/glide
    let spanFactor = lerp(0.76 + stroke * 0.24, 1.0, b.glideBlend);
    let sweepBack = lerp(0.24 - stroke * 0.24, 0.30, b.glideBlend);
    let tipLag = lerp(-stroke * 0.26, 0.08, b.glideBlend);

    // Braking flare opens wings wider & fans tail
    if (flare > 0.01) {
      spanFactor = lerp(spanFactor, 1.06, flare * 0.55);
      sweepBack = lerp(sweepBack, 0.08, flare * 0.65);
    }

    // Wing fold smoothly tucks wings along flanks when landing / perched
    const foldEase = smoothstep(0, 0.85, fold);
    spanFactor = lerp(spanFactor, 0.18, foldEase);
    sweepBack = lerp(sweepBack, 0.86, foldEase);
    tipLag = lerp(tipLag, 0.15, foldEase);

    const tailFlare = lerp(1 + flare * 0.34, 0.42, foldEase);
    const fingerSplay = lerp(
      lerp(0.84, 1.18, clamp(Math.max(b.glideBlend, flare), 0, 1)),
      0.22,
      foldEase
    );
    const bank = clamp((b.curTurnVel || b.turnRate || 0) * 1.45, -0.21, 0.21) * (1 - foldEase);

    return { stroke, strokeVel, spanFactor, sweepBack, tipLag, bank, tailFlare, fingerSplay, fold };
  }

  function getBirdWingKinematics(b) {
    return getBirdWingKinematicsAt(b, b.flapPhase);
  }

  // Computes guaranteed non-self-intersecting polar-fan points for a crow's 5 splayed primary feathers.
  // Ordered leading-to-trailing for side = +1 (right wing); walk in reverse for side = -1 (left wing).
  function buildCrowFingerContour(wristX, span, sweep, tipOffset, chord, fingerSplay, side) {
    const pivotX = wristX - chord * 0.36 - sweep * 0.14;
    const pivotY = span * 0.55;
    const sweepAng = Math.atan2(sweep * 0.52 + tipOffset, Math.max(2, span * 0.44));
    const splay = clamp(fingerSplay, 0.25, 1.25);

    const fingerDefs = [
      { baseAng: -0.25, lenFrac: 0.41 },
      { baseAng: 0.01, lenFrac: 0.47 },
      { baseAng: 0.27, lenFrac: 0.46 },
      { baseAng: 0.53, lenFrac: 0.42 },
      { baseAng: 0.78, lenFrac: 0.36 },
    ];

    const tipHalfAng = 0.056;
    const pts = [];
    for (let k = 0; k < fingerDefs.length; k++) {
      const def = fingerDefs[k];
      const ang = def.baseAng * splay + sweepAng;
      const len = def.lenFrac * span;
      const a0 = ang - tipHalfAng;
      const a1 = ang + tipHalfAng;

      // Leading corner -> rounded feather apex -> trailing corner
      pts.push({
        kind: 'edge',
        x: pivotX - Math.sin(a0) * (len * 0.96),
        y: side * (pivotY + Math.cos(a0) * (len * 0.96)),
      });
      pts.push({
        kind: 'apex',
        x: pivotX - Math.sin(ang) * (len * 1.03),
        y: side * (pivotY + Math.cos(ang) * (len * 1.03)),
      });
      pts.push({
        kind: 'edge',
        x: pivotX - Math.sin(a1) * (len * 0.96),
        y: side * (pivotY + Math.cos(a1) * (len * 0.96)),
      });

      // Clean primary slot notch between adjacent splayed feathers
      if (k < fingerDefs.length - 1) {
        const nextDef = fingerDefs[k + 1];
        const midAng = ((def.baseAng + nextDef.baseAng) * 0.5) * splay + sweepAng;
        const slotDepth = lerp(0.74, 0.46, smoothstep(0.3, 1.05, splay));
        const notchR = Math.min(len, nextDef.lenFrac * span) * slotDepth;
        pts.push({
          kind: 'notch',
          x: pivotX - Math.sin(midAng) * notchR,
          y: side * (pivotY + Math.cos(midAng) * notchR),
        });
      }
    }
    return pts;
  }

  function tracePerchedCrowPath(b, s) {
    const sp = b.species;
    const bodyLen = sp.bodyLen * s;
    const bodyW = sp.bodyWidth * s;
    const tailLen = sp.tailLen * s;
    const peckAmt = b.peckPhase > 0 ? Math.sin(b.peckPhase * Math.PI) : 0;

    // 1. Folded torso + tucked wings + neat closed tail
    const tailBaseX = -bodyLen * 0.36;
    const tailEndX = tailBaseX - tailLen * 0.96;
    ctx.beginPath();
    // Upper chest/neck base -> right folded wing flank -> crossed primary tip -> closed tail -> left flank
    ctx.moveTo(bodyLen * 0.34, 0);
    ctx.bezierCurveTo(
      bodyLen * 0.28,
      bodyW * 1.06,
      -bodyLen * 0.12,
      bodyW * 1.12,
      tailBaseX - tailLen * 0.24,
      bodyW * 0.46
    );
    ctx.lineTo(tailEndX, bodyW * 0.30);
    ctx.quadraticCurveTo(tailEndX - tailLen * 0.14, 0, tailEndX, -bodyW * 0.30);
    ctx.lineTo(tailBaseX - tailLen * 0.24, -bodyW * 0.46);
    ctx.bezierCurveTo(
      -bodyLen * 0.12,
      -bodyW * 1.12,
      bodyLen * 0.28,
      -bodyW * 1.06,
      bodyLen * 0.34,
      0
    );
    ctx.closePath();

    // 2. Articulated head & sturdy crow beak (rotates cleanly with headYaw and extends on peck)
    const neckX = bodyLen * 0.30;
    const yaw = b.headYaw || 0;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const headDist = bodyLen * (0.14 + peckAmt * 0.10);
    const hx = neckX + cosY * headDist;
    const hy = sinY * headDist;
    const headRx = bodyLen * 0.165;
    const headRy = bodyW * 0.56;

    // Head crown oval
    ctx.moveTo(hx + cosY * headRx, hy + sinY * headRx);
    ctx.ellipse(hx, hy, headRx, headRy, yaw, 0, Math.PI * 2);

    // Sturdy pointed crow beak protruding ahead of head (clockwise winding to match head/body)
    const beakBaseX = hx + cosY * (headRx * 0.72);
    const beakBaseY = hy + sinY * (headRx * 0.72);
    const beakTipX = hx + cosY * (headRx + bodyLen * 0.23);
    const beakTipY = hy + sinY * (headRx + bodyLen * 0.23);
    const perpX = -sinY;
    const perpY = cosY;
    const beakHalfW = bodyW * 0.23;

    ctx.moveTo(beakBaseX - perpX * beakHalfW, beakBaseY - perpY * beakHalfW);
    ctx.quadraticCurveTo(
      lerp(beakBaseX, beakTipX, 0.55) - perpX * beakHalfW * 0.52,
      lerp(beakBaseY, beakTipY, 0.55) - perpY * beakHalfW * 0.52,
      beakTipX,
      beakTipY
    );
    ctx.quadraticCurveTo(
      lerp(beakBaseX, beakTipX, 0.55) + perpX * beakHalfW * 0.52,
      lerp(beakBaseY, beakTipY, 0.55) + perpY * beakHalfW * 0.52,
      beakBaseX + perpX * beakHalfW,
      beakBaseY + perpY * beakHalfW
    );
    ctx.closePath();
  }

  function traceBirdPath(b, s, kin) {
    const sp = b.species;
    const halfSpan = sp.halfSpan * s * kin.spanFactor;
    const chord = sp.wingChord * s;
    const bodyLen = sp.bodyLen * s;
    const bodyW = sp.bodyWidth * s;
    const tailLen = sp.tailLen * s;
    const tailSpread = sp.tailSpread * s * (kin.tailFlare || 1);

    const rSpan = halfSpan * (1 - kin.bank);
    const lSpan = halfSpan * (1 + kin.bank);
    const rSweep = rSpan * kin.sweepBack;
    const lSweep = lSpan * kin.sweepBack;
    const tipOffsetR = rSpan * kin.tipLag * 0.34;
    const tipOffsetL = lSpan * kin.tipLag * 0.34;
    const tailBaseX = -bodyLen * 0.42;

    ctx.beginPath();

    if (sp.id === 'swift') {
      // SWIFT / SWALLOW: slender tapered body, small head + tiny beak,
      // long narrow sickle/crescent wings curving sharply back, deeply forked tail.
      const beakTipX = bodyLen * 0.68;
      ctx.moveTo(beakTipX, 0);
      // Small sleek head -> neck -> shoulder (right)
      ctx.quadraticCurveTo(bodyLen * 0.58, bodyW * 0.48, bodyLen * 0.44, bodyW * 0.56);
      ctx.quadraticCurveTo(bodyLen * 0.32, bodyW * 0.54, bodyLen * 0.22, bodyW * 0.84);

      // Right narrow sickle wing leading edge -> needle-sharp swept tip
      const rTipX = -rSweep * 1.22 - tipOffsetR - chord * 0.45;
      ctx.bezierCurveTo(
        bodyLen * 0.29 - rSweep * 0.08,
        rSpan * 0.36,
        bodyLen * 0.06 - rSweep * 0.72,
        rSpan * 0.78,
        rTipX,
        rSpan
      );
      // Concave crescent trailing edge returning tightly to slender flank
      ctx.bezierCurveTo(
        rTipX - chord * 0.36,
        rSpan * 0.74,
        -chord * 0.68 - rSweep * 0.30,
        rSpan * 0.35,
        tailBaseX + bodyLen * 0.22,
        bodyW * 0.54
      );

      // Deeply forked swallowtail (Gabelschwanz)
      ctx.lineTo(tailBaseX, bodyW * 0.36);
      ctx.lineTo(tailBaseX - tailLen, tailSpread);
      ctx.quadraticCurveTo(tailBaseX - tailLen * 0.44, tailSpread * 0.16, tailBaseX - tailLen * 0.26, 0);
      ctx.quadraticCurveTo(tailBaseX - tailLen * 0.44, -tailSpread * 0.16, tailBaseX - tailLen, -tailSpread);
      ctx.lineTo(tailBaseX, -bodyW * 0.36);
      ctx.lineTo(tailBaseX + bodyLen * 0.22, -bodyW * 0.54);

      // Left narrow sickle wing trailing -> tip -> leading
      const lTipX = -lSweep * 1.22 - tipOffsetL - chord * 0.45;
      ctx.bezierCurveTo(
        -chord * 0.68 - lSweep * 0.30,
        -lSpan * 0.35,
        lTipX - chord * 0.36,
        -lSpan * 0.74,
        lTipX,
        -lSpan
      );
      ctx.bezierCurveTo(
        bodyLen * 0.06 - lSweep * 0.72,
        -lSpan * 0.78,
        bodyLen * 0.29 - lSweep * 0.08,
        -lSpan * 0.36,
        bodyLen * 0.22,
        -bodyW * 0.84
      );
      ctx.quadraticCurveTo(bodyLen * 0.32, -bodyW * 0.54, bodyLen * 0.44, -bodyW * 0.56);
      ctx.quadraticCurveTo(bodyLen * 0.58, -bodyW * 0.48, beakTipX, 0);
      ctx.closePath();
      return;
    }

    if (sp.id === 'crow') {
      // CROW: stocky fuselage, clear head + sturdy beak, broad inner wings with
      // 5 distinctly splayed primary wingtip feathers ("fingers"), rounded fan tail.
      const beakTipX = bodyLen * 0.75;
      ctx.moveTo(beakTipX, 0);
      // Sturdy beak -> rounded head crown -> neck tuck -> broad shoulder (right)
      ctx.quadraticCurveTo(bodyLen * 0.63, bodyW * 0.22, bodyLen * 0.55, bodyW * 0.34);
      ctx.quadraticCurveTo(bodyLen * 0.46, bodyW * 0.64, bodyLen * 0.34, bodyW * 0.56);
      ctx.quadraticCurveTo(bodyLen * 0.25, bodyW * 0.62, bodyLen * 0.17, bodyW * 0.96);

      // Right broad inner wing leading edge out to carpal wrist
      const rWristX = bodyLen * 0.22 - rSweep * 0.24;
      const rWristY = rSpan * 0.55;
      ctx.quadraticCurveTo(bodyLen * 0.25 - rSweep * 0.08, rSpan * 0.30, rWristX, rWristY);

      // Right 5 splayed primary feathers ("fingers")
      const rFingers = buildCrowFingerContour(rWristX, rSpan, rSweep, tipOffsetR, chord, kin.fingerSplay, 1);
      for (let i = 0; i < rFingers.length; i++) {
        const pt = rFingers[i];
        if (pt.kind === 'apex' && i + 1 < rFingers.length) {
          ctx.quadraticCurveTo(pt.x, pt.y, rFingers[i + 1].x, rFingers[i + 1].y);
          i += 1;
        } else {
          ctx.lineTo(pt.x, pt.y);
        }
      }

      // Broad rounded secondary trailing edge returning to body flank
      ctx.bezierCurveTo(
        -chord * 0.96 - rSweep * 0.22,
        rSpan * 0.46,
        -chord * 0.86 - rSweep * 0.12,
        rSpan * 0.22,
        tailBaseX + bodyLen * 0.14,
        bodyW * 0.74
      );

      // Rounded fan-shaped crow tail
      ctx.quadraticCurveTo(tailBaseX - tailLen * 0.62, tailSpread * 0.96, tailBaseX - tailLen * 0.95, tailSpread * 0.58);
      ctx.quadraticCurveTo(tailBaseX - tailLen * 1.18, 0, tailBaseX - tailLen * 0.95, -tailSpread * 0.58);
      ctx.quadraticCurveTo(tailBaseX - tailLen * 0.62, -tailSpread * 0.96, tailBaseX + bodyLen * 0.14, -bodyW * 0.74);

      // Left broad secondary trailing edge -> 5 splayed primary feathers in reverse -> leading edge
      const lWristX = bodyLen * 0.22 - lSweep * 0.24;
      const lWristY = -lSpan * 0.55;
      const lFingers = buildCrowFingerContour(lWristX, lSpan, lSweep, tipOffsetL, chord, kin.fingerSplay, -1);
      const lStart = lFingers[lFingers.length - 1];
      ctx.bezierCurveTo(
        -chord * 0.86 - lSweep * 0.12,
        -lSpan * 0.22,
        -chord * 0.96 - lSweep * 0.22,
        -lSpan * 0.46,
        lStart.x,
        lStart.y
      );
      for (let i = lFingers.length - 2; i >= 0; i--) {
        const pt = lFingers[i];
        if (pt.kind === 'apex' && i - 1 >= 0) {
          ctx.quadraticCurveTo(pt.x, pt.y, lFingers[i - 1].x, lFingers[i - 1].y);
          i -= 1;
        } else {
          ctx.lineTo(pt.x, pt.y);
        }
      }

      ctx.lineTo(lWristX, lWristY);
      ctx.quadraticCurveTo(bodyLen * 0.25 - lSweep * 0.08, -lSpan * 0.30, bodyLen * 0.17, -bodyW * 0.96);
      ctx.quadraticCurveTo(bodyLen * 0.25, -bodyW * 0.62, bodyLen * 0.34, -bodyW * 0.56);
      ctx.quadraticCurveTo(bodyLen * 0.46, -bodyW * 0.64, bodyLen * 0.55, -bodyW * 0.34);
      ctx.quadraticCurveTo(bodyLen * 0.63, -bodyW * 0.22, beakTipX, 0);
      ctx.closePath();
      return;
    }

    // DOVE / PIGEON: smooth teardrop body, clear neat head + fine beak,
    // broader inner wing tapering smoothly to swept pointed outer wingtip,
    // gently fanned rounded-wedge tail.
    const beakTipX = bodyLen * 0.68;
    ctx.moveTo(beakTipX, 0);
    // Fine beak -> neat round pigeon head -> slender neck -> full rounded chest/shoulder (right)
    ctx.quadraticCurveTo(bodyLen * 0.58, bodyW * 0.24, bodyLen * 0.52, bodyW * 0.46);
    ctx.quadraticCurveTo(bodyLen * 0.42, bodyW * 0.54, bodyLen * 0.33, bodyW * 0.46);
    ctx.quadraticCurveTo(bodyLen * 0.24, bodyW * 0.72, bodyLen * 0.16, bodyW * 0.98);

    // Right wing: fuller inner arm -> carpal bend -> sleek tapered swept outer hand
    const rTipX = -rSweep * 1.04 - tipOffsetR;
    ctx.bezierCurveTo(
      bodyLen * 0.25 - rSweep * 0.14,
      rSpan * 0.44,
      bodyLen * 0.06 - rSweep * 0.68,
      rSpan * 0.80,
      rTipX,
      rSpan
    );
    ctx.bezierCurveTo(
      rTipX - chord * 0.46,
      rSpan * 0.78,
      -chord * 0.92 - rSweep * 0.24,
      rSpan * 0.38,
      tailBaseX + bodyLen * 0.14,
      bodyW * 0.62
    );

    // Gently fanned rounded-wedge tail
    ctx.lineTo(tailBaseX - tailLen * 0.90, tailSpread);
    ctx.quadraticCurveTo(tailBaseX - tailLen * 1.16, 0, tailBaseX - tailLen * 0.90, -tailSpread);
    ctx.lineTo(tailBaseX + bodyLen * 0.14, -bodyW * 0.62);

    // Left wing trailing -> pointed swept tip -> leading
    const lTipX = -lSweep * 1.04 - tipOffsetL;
    ctx.bezierCurveTo(
      -chord * 0.92 - lSweep * 0.24,
      -lSpan * 0.38,
      lTipX - chord * 0.46,
      -lSpan * 0.78,
      lTipX,
      -lSpan
    );
    ctx.bezierCurveTo(
      bodyLen * 0.06 - lSweep * 0.68,
      -lSpan * 0.80,
      bodyLen * 0.25 - lSweep * 0.14,
      -lSpan * 0.44,
      bodyLen * 0.16,
      -bodyW * 0.98
    );
    ctx.quadraticCurveTo(bodyLen * 0.24, -bodyW * 0.72, bodyLen * 0.33, -bodyW * 0.46);
    ctx.quadraticCurveTo(bodyLen * 0.42, -bodyW * 0.54, bodyLen * 0.52, -bodyW * 0.46);
    ctx.quadraticCurveTo(bodyLen * 0.58, -bodyW * 0.24, beakTipX, 0);
    ctx.closePath();
  }

  function traceOuterWingBlade(b, s, kin, side) {
    const sp = b.species;
    const halfSpan = sp.halfSpan * s * kin.spanFactor;
    const span = halfSpan * (side > 0 ? 1 - kin.bank : 1 + kin.bank);
    const chord = sp.wingChord * s;
    const bodyLen = sp.bodyLen * s;
    const sweep = span * kin.sweepBack;
    const tipOffset = span * kin.tipLag * 0.34;
    const innerY = side * span * 0.40;
    const outerY = side * span;
    const leadInnerX = bodyLen * 0.20 - sweep * 0.18;
    const trailInnerX = -chord * (sp.id === 'swift' ? 0.58 : 0.82) - sweep * 0.26;
    const tipX =
      sp.id === 'swift'
        ? -sweep * 1.22 - tipOffset - chord * 0.45
        : -sweep * 1.02 - tipOffset;

    ctx.beginPath();
    ctx.moveTo(leadInnerX, innerY);
    ctx.quadraticCurveTo(bodyLen * 0.04 - sweep * 0.68, side * span * 0.76, tipX, outerY);
    ctx.quadraticCurveTo(tipX - chord * (sp.id === 'swift' ? 0.35 : 0.62), side * span * 0.74, trailInnerX, innerY);
    ctx.closePath();
  }

  function drawBirdShadows(w, h) {
    if (birds.length === 0) return;
    const scale = w / 1600;

    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const kin = getBirdWingKinematics(b);
      const isPerchedPose = kin.fold >= 0.82;

      // 1. Subtle grounded contact AO directly under a perched/hopping crow (persists in shade)
      if (b.alt < 16) {
        const groundWeight = 1 - b.alt / 16;
        const bx = b.x * scale;
        const by = b.y * scale;
        const aoScale = b.sizeScale * lerp(0.81, 0.86, b.alt / 16) * scale;
        ctx.save();
        ctx.translate(bx + 0.6 * scale, by + 0.8 * scale);
        ctx.rotate(b.heading);
        ctx.fillStyle = `rgba(18, 7, 3, ${(0.28 * groundWeight).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, b.species.bodyLen * 0.44 * aoScale, b.species.bodyWidth * 0.92 * aoScale, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 2. Altitude-projected directional shadow coupled strictly to the tree-shadow sun mask
      const shOff = getBirdShadowOffset(b.alt);
      const sx = (b.x + shOff.dx) * scale;
      const sy = (b.y + shOff.dy) * scale;
      const sunFactor = sampleSunFactor(sx / w, sy / h);
      const castWeight = smoothstep(0.05, 0.85, sunFactor);
      if (castWeight <= 0.01) continue;

      const lowT = smoothstep(0, 24, b.alt);
      const highT = smoothstep(24, 178, b.alt);
      const baseAlpha =
        b.alt < 24
          ? lerp(0.34, 0.13, lowT)
          : lerp(0.125, 0.062, highT);
      const shadowAlpha = baseAlpha * castWeight;
      const blurPx =
        (b.alt < 24
          ? lerp(0.75, 2.2, lowT)
          : lerp(2.2, 4.9, highT)) * scale;
      const perspShadow = lerp(0.83, 1.08, clamp(b.alt / 170, 0, 1));
      const shadowScale = b.sizeScale * perspShadow * scale;

      ctx.save();
      if ('filter' in ctx && blurPx > 0.2) {
        ctx.filter = `blur(${blurPx.toFixed(2)}px)`;
      }
      ctx.translate(sx, sy);
      ctx.rotate(b.heading);
      ctx.fillStyle = `rgba(22, 9, 4, ${shadowAlpha.toFixed(3)})`;
      if (isPerchedPose) {
        tracePerchedCrowPath(b, shadowScale);
      } else {
        traceBirdPath(b, shadowScale, kin);
      }
      ctx.fill();
      if ('filter' in ctx) {
        ctx.filter = 'none';
      }
      ctx.restore();
    }
  }

  function drawPerchedCrowDetails(b, s, localSunX, localSunY, birdSun) {
    const sp = b.species;
    const bodyLen = sp.bodyLen * s;
    const bodyW = sp.bodyWidth * s;
    const tailLen = sp.tailLen * s;
    const peckAmt = b.peckPhase > 0 ? Math.sin(b.peckPhase * Math.PI) : 0;

    // 1. Subtle warm sunlit gloss along folded upper wing coverts & back
    if (birdSun > 0.08) {
      const sheenGrad = ctx.createRadialGradient(
        bodyLen * 0.04 + localSunX * bodyW * 0.55,
        localSunY * bodyW * 0.55,
        bodyW * 0.12,
        -bodyLen * 0.05,
        0,
        bodyLen * 0.56
      );
      sheenGrad.addColorStop(0, sp.sheenLit);
      sheenGrad.addColorStop(0.55, sp.sheenMid);
      sheenGrad.addColorStop(1, 'rgba(36, 36, 40, 0)');
      ctx.save();
      ctx.globalAlpha = 0.52 * birdSun;
      ctx.fillStyle = sheenGrad;
      ctx.beginPath();
      ctx.ellipse(-bodyLen * 0.02, 0, bodyLen * 0.42, bodyW * 0.82, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Subtle folded wing seam lines meeting cleanly over the rump
    ctx.strokeStyle = 'rgba(18, 18, 22, 0.42)';
    ctx.lineWidth = Math.max(0.55, 0.72 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bodyLen * 0.16, bodyW * 0.36);
    ctx.quadraticCurveTo(-bodyLen * 0.12, bodyW * 0.24, -bodyLen * 0.42 - tailLen * 0.16, 0);
    ctx.moveTo(bodyLen * 0.16, -bodyW * 0.36);
    ctx.quadraticCurveTo(-bodyLen * 0.12, -bodyW * 0.24, -bodyLen * 0.42 - tailLen * 0.16, 0);
    ctx.stroke();

    // 3. Subtle sunlit glint on crow head crown & upper beak ridge
    if (birdSun > 0.08) {
      const yaw = b.headYaw || 0;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const headDist = bodyLen * (0.14 + peckAmt * 0.10);
      const hx = bodyLen * 0.30 + cosY * headDist;
      const hy = sinY * headDist;
      ctx.save();
      ctx.globalAlpha = 0.38 * birdSun;
      ctx.fillStyle = sp.sheenLit;
      ctx.beginPath();
      ctx.ellipse(hx + localSunX * 0.45 * s, hy + localSunY * 0.45 * s, bodyLen * 0.095, bodyW * 0.30, yaw, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  let birdScratchCanvas = null;
  let birdScratchCtx = null;
  function ensureBirdScratch(minPx) {
    if (!birdScratchCanvas) {
      birdScratchCanvas = document.createElement('canvas');
      birdScratchCtx = birdScratchCanvas.getContext('2d', { alpha: true });
    }
    if (birdScratchCanvas.width < minPx || birdScratchCanvas.height < minPx) {
      const next = Math.max(128, Math.ceil(minPx / 32) * 32);
      birdScratchCanvas.width = next;
      birdScratchCanvas.height = next;
    }
    return birdScratchCtx;
  }

  function drawBirds(w, h) {
    if (birds.length === 0) return;
    const scale = w / 1600;
    const refW = 1600;
    const refH = (1600 * h) / w;
    const dpr = canvas.width / Math.max(1, w);
    const mainCtx = ctx;

    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const sp = b.species;
      const kin = getBirdWingKinematics(b);
      const isPerchedPose = kin.fold >= 0.82;
      const bx = b.x * scale;
      const by = b.y * scale;
      // Subtle perspective enlargement for higher-altitude birds closer to the overhead drone
      const persp = 1 + (b.alt - 95) * 0.0020;
      const s = b.sizeScale * persp * scale;

      // Grounded crows respond to tree shade; airborne birds fly above canopy in full evening sun
      const birdSun =
        b.alt < 45
          ? lerp(sampleSunFactor(b.x / refW, b.y / refH), 1, smoothstep(8, 45, b.alt))
          : 1;

      mainCtx.save();
      mainCtx.translate(bx, by);
      mainCtx.rotate(b.heading);

      // 0. Wingbeat motion blur: feathered translucent ghosts trailing fast outer wingstrokes
      const flapSpeedMag = Math.abs(kin.strokeVel);
      if (!isPerchedPose && flapSpeedMag > 0.30 && kin.fold < 0.28) {
        const smearStrength = smoothstep(0.30, 0.95, flapSpeedMag);
        mainCtx.save();
        if ('filter' in mainCtx) {
          mainCtx.filter = `blur(${(1.35 * Math.max(0.75, scale)).toFixed(2)}px)`;
        }
        mainCtx.fillStyle = sp.mid;
        ctx = mainCtx;
        for (let g = 1; g <= 2; g++) {
          const ghostKin = getBirdWingKinematicsAt(b, b.flapPhase - 0.32 * g);
          mainCtx.globalAlpha = smearStrength * (g === 1 ? 0.19 : 0.09);
          traceOuterWingBlade(b, s, ghostKin, 1);
          mainCtx.fill();
          traceOuterWingBlade(b, s, ghostKin, -1);
          mainCtx.fill();
        }
        if ('filter' in mainCtx) {
          mainCtx.filter = 'none';
        }
        mainCtx.restore();
      }

      // Render crisp bird anatomy onto a tiny local scratch canvas, then apply optical blur ONCE on composite
      const birdBlurPx = (isPerchedPose ? 0.45 : 0.65) * Math.max(0.75, Math.min(1.15, scale));
      const maxR = Math.ceil(Math.max(sp.halfSpan * 1.18, sp.bodyLen * 0.85 + sp.tailLen) * s) + 10;
      const scratchCss = maxR * 2;
      const scratchPx = Math.ceil(scratchCss * dpr);
      const bctx = ensureBirdScratch(scratchPx);
      bctx.setTransform(1, 0, 0, 1, 0, 0);
      bctx.clearRect(0, 0, scratchPx, scratchPx);
      bctx.setTransform(dpr, 0, 0, dpr, maxR * dpr, maxR * dpr);
      ctx = bctx;

      // Transform world sun-source direction (-SUN_DIR_X, -SUN_DIR_Y) into bird-local space
      const cosH = Math.cos(b.heading);
      const sinH = Math.sin(b.heading);
      const localSunX = -SUN_DIR_X * cosH - SUN_DIR_Y * sinH;
      const localSunY = SUN_DIR_X * sinH - SUN_DIR_Y * cosH;
      const gradR = (isPerchedPose ? sp.bodyLen * 0.7 : sp.halfSpan * 0.95) * s;

      const grad = ctx.createLinearGradient(
        localSunX * gradR,
        localSunY * gradR,
        -localSunX * gradR,
        -localSunY * gradR
      );
      grad.addColorStop(0, birdSun > 0.2 ? sp.lit : sp.mid);
      grad.addColorStop(0.54, sp.mid);
      grad.addColorStop(1, sp.dark);

      // 1. Main sculpted silhouette (perched crow or full flight anatomy)
      if (isPerchedPose) {
        tracePerchedCrowPath(b, s);
      } else {
        traceBirdPath(b, s, kin);
      }
      ctx.fillStyle = grad;
      ctx.fill();

      // 2. Species-specific sunlit plumage, sheen, wingbars & tail details (clipped to silhouette)
      ctx.save();
      if (isPerchedPose) {
        tracePerchedCrowPath(b, s);
      } else {
        traceBirdPath(b, s, kin);
      }
      ctx.clip();

      if (isPerchedPose) {
        drawPerchedCrowDetails(b, s, localSunX, localSunY, birdSun);
      } else if (sp.id === 'crow') {
        // Warm sunlit gloss / sheen along sunlit back & upper wing coverts (never flat black)
        const sheenR = sp.halfSpan * s * 0.72;
        const sheenGrad = ctx.createRadialGradient(
          sp.bodyLen * 0.08 * s + localSunX * sp.bodyWidth * 0.9 * s,
          localSunY * sp.bodyWidth * 1.4 * s,
          sp.bodyWidth * 0.25 * s,
          0,
          0,
          sheenR
        );
        sheenGrad.addColorStop(0, sp.sheenLit);
        sheenGrad.addColorStop(0.42, sp.sheenMid);
        sheenGrad.addColorStop(1, 'rgba(36, 36, 40, 0)');
        ctx.globalAlpha = 0.52 * birdSun;
        ctx.fillStyle = sheenGrad;
        ctx.beginPath();
        ctx.ellipse(
          sp.bodyLen * 0.05 * s,
          0,
          sp.bodyLen * 0.42 * s,
          sp.halfSpan * s * kin.spanFactor * 0.56,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (sp.id === 'dove') {
        // Warm sunlit pigeon-grey upper mantle & inner wing coverts
        const coverSpan = sp.halfSpan * s * kin.spanFactor * 0.58;
        const coverSweep = coverSpan * kin.sweepBack;
        ctx.fillStyle = sp.accent;
        ctx.globalAlpha = 0.34;
        ctx.beginPath();
        ctx.ellipse(
          sp.bodyLen * 0.08 * s + localSunX * 0.5 * s,
          localSunY * 0.5 * s,
          sp.bodyLen * 0.36 * s,
          sp.bodyWidth * 0.72 * s,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();

        // Subtle darker pigeon wingbars curving across the mid-inner wings
        ctx.strokeStyle = sp.wingbar;
        ctx.lineCap = 'round';
        ctx.lineWidth = 1.45 * s;
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(sp.bodyLen * 0.02 * s, sp.bodyWidth * 0.85 * s);
        ctx.quadraticCurveTo(-coverSweep * 0.42, coverSpan * 0.56, -coverSweep * 1.05, coverSpan);
        ctx.moveTo(sp.bodyLen * 0.02 * s, -sp.bodyWidth * 0.85 * s);
        ctx.quadraticCurveTo(-coverSweep * 0.42, -coverSpan * 0.56, -coverSweep * 1.05, -coverSpan);
        ctx.stroke();

        // Subtle darker outer primary tip shading
        ctx.fillStyle = 'rgba(72, 66, 62, 0.24)';
        ctx.globalAlpha = 1;
        traceOuterWingBlade(b, s, kin, 1);
        ctx.fill();
        traceOuterWingBlade(b, s, kin, -1);
        ctx.fill();

        // Subtle darker subterminal band across the fanned tail tip
        const tailEndX = -sp.bodyLen * 0.42 * s - sp.tailLen * s * 0.86;
        const tSpread = sp.tailSpread * s * (kin.tailFlare || 1);
        ctx.strokeStyle = sp.tailBand;
        ctx.lineWidth = 1.55 * s;
        ctx.beginPath();
        ctx.moveTo(tailEndX, tSpread);
        ctx.quadraticCurveTo(tailEndX - sp.tailLen * s * 0.22, 0, tailEndX, -tSpread);
        ctx.stroke();
      } else {
        // Swift: warm sunlit brown-umber upper back contrasting gently with darker sickle primaries
        ctx.fillStyle = sp.backLit;
        ctx.globalAlpha = 0.52;
        ctx.beginPath();
        ctx.ellipse(
          sp.bodyLen * 0.08 * s + localSunX * 0.4 * s,
          localSunY * 0.4 * s,
          sp.bodyLen * 0.38 * s,
          sp.bodyWidth * 0.62 * s,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      // 3. Delicate golden-hour sunward rim catchlight (strictly on the sun-facing edge)
      if (birdSun > 0.08) {
        ctx.save();
        ctx.globalAlpha = birdSun;
        ctx.translate(-localSunX * 0.85 * s, -localSunY * 0.85 * s);
        ctx.strokeStyle = sp.rim;
        ctx.lineWidth = Math.max(0.7, 0.95 * s);
        if (isPerchedPose) {
          tracePerchedCrowPath(b, s);
        } else {
          traceBirdPath(b, s, kin);
        }
        ctx.stroke();
        ctx.restore();
      }

      ctx.restore();
      ctx = mainCtx;

      // Single blurred composite of the finished bird onto the main scene
      if ('filter' in mainCtx) {
        mainCtx.filter = `blur(${birdBlurPx.toFixed(2)}px)`;
      }
      mainCtx.drawImage(birdScratchCanvas, 0, 0, scratchPx, scratchPx, -maxR, -maxR, scratchCss, scratchCss);
      if ('filter' in mainCtx) {
        mainCtx.filter = 'none';
      }
      mainCtx.restore();
    }
  }

  // =========================================================================
  // LIFECYCLE & PUBLIC API
  // =========================================================================
  const sims = [createCourtSim(COURTS[0], 0), createCourtSim(COURTS[1], 1.7)];
  // Booking-preview courts: Platz 1 + 2 sit in the photo plate. Platz 3 is not in the plate, so its
  // groundsman works on a copy of Platz 1's plate region (own cleaner state, footprints and phase).
  const previewCourts = [...COURTS, { ...COURTS[0], id: 3, plateId: 1 }];
  sims.forEach((sim) => {
    sim.footprints = [];
    // Diffuse clay slide & recovery scuffs concentrated primarily behind both baselines (v ≈ ±0.94..±1.08),
    // with much lighter secondary wear in doubles volley pockets and baseline approaches.
    [-1, 1].forEach((side) => {
      // Heavy baseline rally recovery & lateral braking zone
      for (let i = 0; i < 42; i++) {
        // Biased slightly toward center-to-mid baseline where most sliding & split-steps occur
        const u = (rand(-1, 1) + rand(-1, 1)) * 0.44;
        const v = side * rand(0.94, 1.08);
        const lateral = Math.random() < 0.72;
        const angle = lateral
          ? (Math.random() < 0.5 ? 0 : Math.PI) + rand(-0.48, 0.48)
          : (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5) + rand(-0.65, 0.65);
        sim.footprints.push({
          u,
          v,
          angle,
          size: rand(0.8, 1.45),
          opacity: rand(0.28, 0.68),
        });
      }
      // Subtle approach scuffs just inside the baseline
      for (let i = 0; i < 6; i++) {
        sim.footprints.push({
          u: rand(-0.68, 0.68),
          v: side * rand(0.76, 0.92),
          angle: (side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5) + rand(-0.7, 0.7),
          size: rand(0.7, 1.15),
          opacity: rand(0.20, 0.42),
        });
      }
      // Light doubles net-player split-step scuffs
      if (sim.court.mode === 'doubles') {
        for (let i = 0; i < 8; i++) {
          sim.footprints.push({
            u: rand(-0.66, 0.66),
            v: side * rand(0.30, 0.48),
            angle: rand(-Math.PI, Math.PI),
            size: rand(0.65, 1.05),
            opacity: rand(0.18, 0.38),
          });
        }
      }
    });
  });
  let isVisible = true;
  // Play whenever the pointer is inside the browser window; pause when leaving the window.
  let isHovered = true;
  let hasStageFocus = false;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const bookingEl = document.getElementById('court-booking');
  let rafId = null;
  let destroyed = false;
  let stageRect;
  let stageRectScrollX = 0;
  let stageRectScrollY = 0;
  let previewSize = { width: 0, height: 0 };
  let previewResizeObserver = null;
  let stageResizeObserver = null;
  const footprintCanvas = document.createElement('canvas');
  let launchWasDrawn = false;
  const previewEl = document.getElementById('court-image-preview');
  let previewLayer = null;
  let previewCtx = null;
  let cleaningCanvas = null;
  let cleaningCtx = null;
  let cleanerFigureCanvas = null;
  let cleanerFigureCtx = null;
  let cleaners = null;
  let lastPreviewCourtId = null;
  // Footprint marks are small (<= ~17 px reach at size 1.25): skip those clearly outside the visible crop
  function markInCrop(mark, crop) {
    const pad = 16 * (mark.size || 1.25) + 8;
    return mark.x > crop.x - pad && mark.x < crop.x + crop.w + pad && mark.y > crop.y - pad && mark.y < crop.y + crop.h + pad;
  }
  let lastPreviewBgSize = null;
  let lastPreviewBgPos = null;

  // Phase 3: Groundsman (Platzwart) constants — scaled accurately to 1600×900 court geometry
  // Court width ≈ 365px for 10.97m -> ~33.25 px/m -> 2.0m Schleppnetz = 68px wide
  const DRAG_NET_HALF_W = 34;
  const DRAG_NET_DEPTH = 20;
  const TOW_ROPE_LEN = 46;
  const CLEANING_SPEED = 56;
  const LINE_SWEEP_SPEED = 52;
  const ADMIRE_DURATION = 3.2;
  const RESET_FADE_DURATION = 1.6;
  const PHOTO_ASPECT_H_OVER_W = 768 / 1376;
  const PREVIEW_SCALE_X = 3.4;

  function buildFilletedRoute(waypoints, court, cornerRadiusPx) {
    // Converts normalized (u, v) waypoints into a smooth, arc-length parameterized 1600×900 polyline
    // with quadratic corner fillets so the ~2m trailing drag net turns fluidly without kinks.
    const raw = waypoints.map((wp) => {
      const n = courtToNorm(court, wp.u, wp.v);
      return { x: n.nx * 1600, y: n.ny * 900 };
    });
    const pts = [];
    if (raw.length === 0) return { points: [], lengths: [0], total: 0 };
    pts.push(raw[0]);

    for (let i = 1; i < raw.length - 1; i++) {
      const prev = raw[i - 1];
      const curr = raw[i];
      const next = raw[i + 1];
      const d1x = curr.x - prev.x;
      const d1y = curr.y - prev.y;
      const d2x = next.x - curr.x;
      const d2y = next.y - curr.y;
      const len1 = Math.hypot(d1x, d1y);
      const len2 = Math.hypot(d2x, d2y);
      if (len1 < 1 || len2 < 1 || cornerRadiusPx <= 0) {
        pts.push(curr);
        continue;
      }
      const r = Math.min(cornerRadiusPx, len1 * 0.42, len2 * 0.42);
      const pIn = { x: curr.x - (d1x / len1) * r, y: curr.y - (d1y / len1) * r };
      const pOut = { x: curr.x + (d2x / len2) * r, y: curr.y + (d2y / len2) * r };
      const steps = 8;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const omt = 1 - t;
        pts.push({
          x: omt * omt * pIn.x + 2 * omt * t * curr.x + t * t * pOut.x,
          y: omt * omt * pIn.y + 2 * omt * t * curr.y + t * t * pOut.y,
        });
      }
    }
    pts.push(raw[raw.length - 1]);

    const lengths = [0];
    for (let i = 1; i < pts.length; i++) {
      lengths.push(lengths[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    }
    return { points: pts, lengths, total: lengths[lengths.length - 1] };
  }

  function samplePolylineRoute(route, distance) {
    const d = clamp(distance, 0, route.total);
    let lo = 0;
    let hi = route.lengths.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (route.lengths[mid] < d) lo = mid;
      else hi = mid;
    }
    const span = route.lengths[hi] - route.lengths[lo];
    const f = span > 0 ? (d - route.lengths[lo]) / span : 0;
    const x = lerp(route.points[lo].x, route.points[hi].x, f);
    const y = lerp(route.points[lo].y, route.points[hi].y, f);
    // Look slightly ahead & behind for smooth tangent heading
    const dAhead = clamp(d + 8, 0, route.total);
    const dBehind = clamp(d - 8, 0, route.total);
    const ptAt = (dist) => {
      let a = 0;
      let b = route.lengths.length - 1;
      while (a + 1 < b) {
        const m = (a + b) >> 1;
        if (route.lengths[m] < dist) a = m;
        else b = m;
      }
      const sp = route.lengths[b] - route.lengths[a];
      const frac = sp > 0 ? (dist - route.lengths[a]) / sp : 0;
      return {
        x: lerp(route.points[a].x, route.points[b].x, frac),
        y: lerp(route.points[a].y, route.points[b].y, frac),
      };
    };
    const pA = ptAt(dAhead);
    const pB = ptAt(dBehind);
    const heading = Math.atan2(pA.y - pB.y, pA.x - pB.x);
    return { x, y, heading };
  }

  function buildSpiralRoute(court, mirrorSign) {
    // Authentic outside-to-inside rectangular spiral covering the entire top half-court
    // (3 concentric loops + center pass with 6–20px overlap for the 68px / ~2m drag net)
    const m = mirrorSign;
    const wps = [
      { u: -1.04 * m, v: -0.12 },
      { u: -1.04 * m, v: -1.05 },
      { u: 1.04 * m, v: -1.05 },
      { u: 1.04 * m, v: -0.12 },
      { u: -0.70 * m, v: -0.12 },
      { u: -0.70 * m, v: -0.88 },
      { u: 0.70 * m, v: -0.88 },
      { u: 0.70 * m, v: -0.28 },
      { u: -0.36 * m, v: -0.28 },
      { u: -0.36 * m, v: -0.71 },
      { u: 0.36 * m, v: -0.71 },
      { u: 0.36 * m, v: -0.44 },
      { u: 0.16 * m, v: -0.57 },
      { u: -0.22 * m, v: -0.57 },
    ];
    return buildFilletedRoute(wps, court, 26);
  }

  function buildParkNetRoute(court, mirrorSign) {
    const m = mirrorSign;
    return buildFilletedRoute(
      [
        { u: -0.22 * m, v: -0.57 },
        { u: -1.16 * m, v: -0.57 },
      ],
      court,
      12
    );
  }

  function buildLineSweepSchedule(court, mirrorSign) {
    // Sweeps every court line of the top half with the Linienbesen (broom head centered on line,
    // groundsman walking slightly offset to the left of travel direction):
    // outer sidelines, top baseline, singles sidelines, service line, center service line.
    const m = mirrorSign;
    const toPx = (u, v) => {
      const n = courtToNorm(court, u, v);
      return { x: n.nx * 1600, y: n.ny * 900 };
    };
    const broomFwd = 13.8 * PLAYER_SCALE;
    const broomRight = 3.5 * PLAYER_SCALE;

    const lineTasks = [
      // Outer sideline (starting near parked net)
      { u0: -1.0 * m, v0: -0.07, u1: -1.0 * m, v1: -1.0 },
      // Top baseline
      { u0: -1.0 * m, v0: -1.0, u1: 1.0 * m, v1: -1.0 },
      // Opposite outer sideline
      { u0: 1.0 * m, v0: -1.0, u1: 1.0 * m, v1: -0.07 },
      // Opposite singles sideline
      { u0: 0.75 * m, v0: -0.07, u1: 0.75 * m, v1: -1.0 },
      // Service line
      { u0: 0.75 * m, v0: -0.538, u1: -0.75 * m, v1: -0.538 },
      // Near singles sideline
      { u0: -0.75 * m, v0: -1.0, u1: -0.75 * m, v1: -0.07 },
      // Center service line
      { u0: 0.0, v0: -0.07, u1: 0.0, v1: -0.538 },
    ];

    const segments = [];
    let curPt = toPx(-1.16 * m, -0.57);

    const pushSeg = (x0, y0, x1, y1, isSweeping, lineInfo = null) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < 0.5) return;
      segments.push({
        x0,
        y0,
        x1,
        y1,
        len,
        heading: Math.atan2(y1 - y0, x1 - x0),
        isSweeping,
        lineInfo,
      });
    };

    lineTasks.forEach((task) => {
      const lp0 = toPx(task.u0, task.v0);
      const lp1 = toPx(task.u1, task.v1);
      const dx = lp1.x - lp0.x;
      const dy = lp1.y - lp0.y;
      const len = Math.hypot(dx, dy);
      const ux = dx / len;
      const uy = dy / len;
      // Right vector relative to travel direction: (-uy, ux)
      const rx = -uy;
      const ry = ux;
      // Offset groundsman slightly behind & left so the broom head tracks dead-center on the white line
      const walkStart = {
        x: lp0.x - ux * broomFwd - rx * broomRight,
        y: lp0.y - uy * broomFwd - ry * broomRight,
      };
      const walkEnd = {
        x: lp1.x - ux * broomFwd - rx * broomRight,
        y: lp1.y - uy * broomFwd - ry * broomRight,
      };
      pushSeg(curPt.x, curPt.y, walkStart.x, walkStart.y, false, null);
      pushSeg(walkStart.x, walkStart.y, walkEnd.x, walkEnd.y, true, {
        lx0: lp0.x,
        ly0: lp0.y,
        lx1: lp1.x,
        ly1: lp1.y,
      });
      curPt = walkEnd;
    });

    // Walk back to sideline near parked net to admire the freshly groomed court
    const admirePt = toPx(-1.12 * m, -0.57);
    pushSeg(curPt.x, curPt.y, admirePt.x, admirePt.y, false, null);

    let total = 0;
    segments.forEach((seg) => {
      seg.startDist = total;
      total += seg.len;
      seg.endDist = total;
    });
    return { segments, total, admirePt };
  }

  function sampleLineSweepSchedule(schedule, distance) {
    const d = clamp(distance, 0, schedule.total);
    let seg = schedule.segments[schedule.segments.length - 1];
    for (let i = 0; i < schedule.segments.length; i++) {
      if (d <= schedule.segments[i].endDist) {
        seg = schedule.segments[i];
        break;
      }
    }
    const t = seg.len > 0 ? clamp((d - seg.startDist) / seg.len, 0, 1) : 1;
    const x = lerp(seg.x0, seg.x1, t);
    const y = lerp(seg.y0, seg.y1, t);
    let linePoint = null;
    if (seg.isSweeping && seg.lineInfo) {
      linePoint = {
        x: lerp(seg.lineInfo.lx0, seg.lineInfo.lx1, t),
        y: lerp(seg.lineInfo.ly0, seg.lineInfo.ly1, t),
      };
    }
    return { x, y, heading: seg.heading, isSweeping: seg.isSweeping, linePoint };
  }

  // Rich initial rally wear concentrated on the top half (baselines, approaches, service boxes)
  // so every pass of the outside-in drag spiral visibly cleans & transforms the court.
  function createCleaningFootprints(court) {
    const marks = [];
    const addTrail = (fromU, fromV, toU, toV, baseOp = 0.85) => {
      const from = courtToNorm(court, fromU, fromV);
      const to = courtToNorm(court, toU, toV);
      const x1 = from.nx * 1600;
      const y1 = from.ny * 900;
      const dx = to.nx * 1600 - x1;
      const dy = to.ny * 900 - y1;
      const length = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const count = Math.max(2, Math.floor(length / 15));
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const offset = (i % 2 ? 1 : -1) * 4.2;
        const maxOp = clamp(rand(0.58, 0.96) * baseOp, 0.25, 1);
        marks.push({
          x: x1 + dx * t - Math.sin(angle) * offset,
          y: y1 + dy * t + Math.cos(angle) * offset,
          angle: angle + rand(-0.22, 0.22),
          size: rand(0.95, 1.48),
          opacity: maxOp,
          maxOpacity: maxOp,
        });
      }
    };

    // Heavy baseline rally braking & recovery scuffs on top half
    for (let i = 0; i < 12; i++) {
      const vBase = -rand(0.86, 1.07);
      const uMid = rand(-0.25, 0.25);
      const uWide = (i % 2 ? 1 : -1) * rand(0.42, 0.94);
      addTrail(uMid, vBase, uWide, -rand(0.80, 1.05), 1.0);
    }
    // Mid-court & service-box approach/recovery trails
    for (let i = 0; i < 6; i++) {
      addTrail(rand(-0.55, 0.55), -rand(0.74, 0.92), rand(-0.62, 0.62), -rand(0.32, 0.62), 0.78);
    }
    // Scattered net / volley split-step scuffs near front service boxes
    for (let i = 0; i < 14; i++) {
      const pt = courtToNorm(court, rand(-0.78, 0.78), -rand(0.18, 0.68));
      const maxOp = rand(0.42, 0.76);
      marks.push({
        x: pt.nx * 1600,
        y: pt.ny * 900,
        angle: rand(-Math.PI, Math.PI),
        size: rand(0.85, 1.32),
        opacity: maxOp,
        maxOpacity: maxOp,
      });
    }
    return marks;
  }

  function paintGroomedStrip(gCtx, x0, y0, ang0, x1, y1, ang1) {
    const sun = sampleSunFactor((x0 + x1) * 0.5 / 1600, (y0 + y1) * 0.5 / 900);
    const sunMod = lerp(0.46, 1.0, sun);
    const halfW = DRAG_NET_HALF_W;

    // Perpendicular vectors (across the ~2m drag net width) at prev & curr positions
    const p0x = -Math.sin(ang0);
    const p0y = Math.cos(ang0);
    const p1x = -Math.sin(ang1);
    const p1y = Math.cos(ang1);

    const l0x = x0 - p0x * halfW;
    const l0y = y0 - p0y * halfW;
    const r0x = x0 + p0x * halfW;
    const r0y = y0 + p0y * halfW;
    const l1x = x1 - p1x * halfW;
    const l1y = y1 - p1y * halfW;
    const r1x = x1 + p1x * halfW;
    const r1y = y1 + p1y * halfW;

    gCtx.save();

    // 1. Gently clear prior overlapping raked grooves so new passes cleanly re-rake without muddying
    gCtx.globalCompositeOperation = 'destination-out';
    gCtx.fillStyle = 'rgba(0, 0, 0, 0.62)';
    gCtx.beginPath();
    gCtx.moveTo(l0x, l0y);
    gCtx.lineTo(r0x, r0y);
    gCtx.lineTo(r1x, r1y);
    gCtx.lineTo(l1x, l1y);
    gCtx.closePath();
    gCtx.fill();

    // 2. Freshly-turned terracotta clay swath (~68px wide, warm evening tone modulated by tree shadows)
    gCtx.globalCompositeOperation = 'source-over';
    const clayR = Math.round(lerp(136, 196, sun));
    const clayG = Math.round(lerp(74, 108, sun));
    const clayB = Math.round(lerp(44, 62, sun));
    gCtx.fillStyle = `rgba(${clayR}, ${clayG}, ${clayB}, ${(0.24 * sunMod).toFixed(3)})`;
    gCtx.beginPath();
    gCtx.moveTo(l0x, l0y);
    gCtx.lineTo(r0x, r0y);
    gCtx.lineTo(r1x, r1y);
    gCtx.lineTo(l1x, l1y);
    gCtx.closePath();
    gCtx.fill();

    // 3. Fine parallel rake grooves (feine Rillen) continuous in the pull direction
    gCtx.lineCap = 'butt';
    const grooveStep = 4.2;
    let idx = 0;
    for (let off = -30.5; off <= 30.6; off += grooveStep) {
      const gx0 = x0 + p0x * off;
      const gy0 = y0 + p0y * off;
      const gx1 = x1 + p1x * off;
      const gy1 = y1 + p1y * off;
      // Alternating subtle sunlit clay crest & fine shadow trough
      if (idx % 2 === 0) {
        gCtx.strokeStyle = `rgba(232, 152, 102, ${(0.21 * sunMod).toFixed(3)})`;
        gCtx.lineWidth = 1.05;
      } else {
        gCtx.strokeStyle = `rgba(98, 44, 22, ${(0.17 * sunMod).toFixed(3)})`;
        gCtx.lineWidth = 0.85;
      }
      gCtx.beginPath();
      gCtx.moveTo(gx0, gy0);
      gCtx.lineTo(gx1, gy1);
      gCtx.stroke();
      idx++;
    }

    // 4. Faint warm outer edge ridges rolled off both sides of the ~2m net
    gCtx.strokeStyle = `rgba(226, 148, 98, ${(0.22 * sunMod).toFixed(3)})`;
    gCtx.lineWidth = 1.45;
    gCtx.beginPath();
    gCtx.moveTo(x0 - p0x * (halfW - 0.8), y0 - p0y * (halfW - 0.8));
    gCtx.lineTo(x1 - p1x * (halfW - 0.8), y1 - p1y * (halfW - 0.8));
    gCtx.moveTo(x0 + p0x * (halfW - 0.8), y0 + p0y * (halfW - 0.8));
    gCtx.lineTo(x1 + p1x * (halfW - 0.8), y1 + p1y * (halfW - 0.8));
    gCtx.stroke();

    gCtx.restore();
  }

  function paintSweptLineSegment(sCtx, x0, y0, x1, y1) {
    const sun = sampleSunFactor((x0 + x1) * 0.5 / 1600, (y0 + y1) * 0.5 / 900);
    const sunMod = lerp(0.46, 1.0, sun);
    sCtx.save();
    sCtx.lineCap = 'round';
    sCtx.lineJoin = 'round';

    // Soft swept-clean clay margin flanking the white line where bristles cleared loose dust
    sCtx.strokeStyle = `rgba(190, 102, 56, ${(0.14 * sunMod).toFixed(3)})`;
    sCtx.lineWidth = 6.8;
    sCtx.beginPath();
    sCtx.moveTo(x0, y0);
    sCtx.lineTo(x1, y1);
    sCtx.stroke();

    // Crisp freshly-swept warm chalk highlight (#e8dccb modulated by sunFactor)
    sCtx.strokeStyle = `rgba(232, 220, 203, ${(0.52 * sunMod).toFixed(3)})`;
    sCtx.lineWidth = 2.6;
    sCtx.beginPath();
    sCtx.moveTo(x0, y0);
    sCtx.lineTo(x1, y1);
    sCtx.stroke();

    // Fine bright center tape core
    sCtx.strokeStyle = `rgba(242, 234, 222, ${(0.28 * sunMod).toFixed(3)})`;
    sCtx.lineWidth = 1.25;
    sCtx.beginPath();
    sCtx.moveTo(x0, y0);
    sCtx.lineTo(x1, y1);
    sCtx.stroke();

    sCtx.restore();
  }

  function traceFlexibleDragNetPath(halfW, depth, flexLag, ripplePhase, isMoving) {
    const bow = isMoving ? 2.8 : 1.4;
    const wave = isMoving ? Math.sin(ripplePhase) * 0.9 : 0;
    const backX = -depth;
    ctx.beginPath();
    ctx.moveTo(0, -halfW);
    ctx.lineTo(0, halfW);
    // Right flexible hem trailing & curving smoothly on turns
    ctx.quadraticCurveTo(backX * 0.52, halfW + flexLag * 0.42, backX, halfW - 1.2 + flexLag);
    // Curved flexible trailing edge with slight drag bow & subtle ripple
    ctx.bezierCurveTo(
      backX - bow + wave,
      halfW * 0.42 + flexLag * 1.1,
      backX - bow - wave,
      -halfW * 0.42 + flexLag * 1.1,
      backX,
      -(halfW - 1.2) + flexLag
    );
    // Left flexible hem returning to spreader bar
    ctx.quadraticCurveTo(backX * 0.52, -halfW + flexLag * 0.42, 0, -halfW);
    ctx.closePath();
  }

  function drawDragNetShadow(matX, matY, matHeading, flexLag, handleX, handleY, sunFactor, isParked, ripplePhase) {
    const sf = clamp(sunFactor === undefined ? 1 : sunFactor, 0, 1);
    const castWeight = smoothstep(0.05, 0.85, sf);
    const halfW = DRAG_NET_HALF_W;
    const depth = DRAG_NET_DEPTH;

    ctx.save();

    // 1. Grounded contact AO under the net & spreader bar (stays intact in tree shade)
    ctx.save();
    ctx.translate(matX + 0.6, matY + 0.8);
    ctx.rotate(matHeading);
    ctx.fillStyle = 'rgba(20, 8, 3, 0.24)';
    traceFlexibleDragNetPath(halfW + 1.0, depth + 1.0, flexLag, ripplePhase, !isParked);
    ctx.fill();
    ctx.restore();

    if (castWeight > 0.01) {
      // 2. Soft directional sun-cast shadow under the net body & spreader bar
      ctx.save();
      ctx.translate(matX + SUN_X * 3.6, matY + SUN_Y * 3.6);
      ctx.rotate(matHeading);
      ctx.fillStyle = `rgba(24, 9, 4, ${(0.22 * castWeight).toFixed(3)})`;
      traceFlexibleDragNetPath(halfW + 0.6, depth + 0.6, flexLag, ripplePhase, !isParked);
      ctx.fill();
      ctx.restore();

      // 3. Soft V-rope cast shadows from spreader bar eye-bolts to handle
      const cosH = Math.cos(matHeading);
      const sinH = Math.sin(matHeading);
      const eyeOff = 29;
      const lEyeX = matX + cosH * 1.2 + sinH * eyeOff;
      const lEyeY = matY + sinH * 1.2 - cosH * eyeOff;
      const rEyeX = matX + cosH * 1.2 - sinH * eyeOff;
      const rEyeY = matY + sinH * 1.2 + cosH * eyeOff;
      // Handle sits elevated at waist height when active, on ground when parked
      const hShX = handleX + (isParked ? SUN_X * 1.2 : SUN_X * 16);
      const hShY = handleY + (isParked ? SUN_Y * 1.2 : SUN_Y * 22);

      ctx.strokeStyle = `rgba(24, 9, 4, ${(0.20 * castWeight).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (isParked) {
        ctx.moveTo(lEyeX + SUN_X * 1.4, lEyeY + SUN_Y * 1.4);
        ctx.quadraticCurveTo(lerp(lEyeX, hShX, 0.5) - sinH * 4, lerp(lEyeY, hShY, 0.5) + cosH * 4, hShX, hShY);
        ctx.moveTo(rEyeX + SUN_X * 1.4, rEyeY + SUN_Y * 1.4);
        ctx.quadraticCurveTo(lerp(rEyeX, hShX, 0.5) + sinH * 3, lerp(rEyeY, hShY, 0.5) - cosH * 3, hShX, hShY);
      } else {
        ctx.moveTo(lEyeX + SUN_X * 1.8, lEyeY + SUN_Y * 1.8);
        ctx.lineTo(hShX, hShY);
        ctx.moveTo(rEyeX + SUN_X * 1.8, rEyeY + SUN_Y * 1.8);
        ctx.lineTo(hShX, hShY);
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawDragNetBody(matX, matY, matHeading, flexLag, ripplePhase, handleX, handleY, sunFactor, isMoving, isParked) {
    const sf = clamp(sunFactor === undefined ? 1 : sunFactor, 0, 1);
    const sunMod = lerp(0.52, 1.0, sf);
    const halfW = DRAG_NET_HALF_W;
    const depth = DRAG_NET_DEPTH;

    ctx.save();
    ctx.translate(matX, matY);
    ctx.rotate(matHeading);

    // 1. Clay ridge / sand mound (Sandwulst) rolling directly in front of the leading edge while dragging
    if (!isParked && isMoving) {
      const crestGrad = ctx.createLinearGradient(5.5, 0, 0.4, 0);
      crestGrad.addColorStop(0, 'rgba(218, 140, 92, 0)');
      crestGrad.addColorStop(0.45, `rgba(224, 148, 98, ${(0.44 * sunMod).toFixed(3)})`);
      crestGrad.addColorStop(0.82, `rgba(182, 98, 56, ${(0.34 * sunMod).toFixed(3)})`);
      crestGrad.addColorStop(1, `rgba(92, 40, 18, ${(0.28 * sunMod).toFixed(3)})`);
      ctx.fillStyle = crestGrad;
      ctx.beginPath();
      ctx.moveTo(0.8, -(halfW + 1.2));
      for (let y = -halfW; y <= halfW; y += 6) {
        const taper = 1 - Math.pow(y / (halfW + 2), 4);
        const ripple = Math.sin(y * 0.24 + ripplePhase * 1.6) * 0.7;
        ctx.lineTo(1.4 + (3.6 + ripple) * taper, y);
      }
      ctx.lineTo(0.8, halfW + 1.2);
      ctx.closePath();
      ctx.fill();

      // Fine sunlit ridge highlight along the pushed clay crest
      ctx.strokeStyle = `rgba(238, 174, 126, ${(0.36 * sunMod).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(2.4, -(halfW - 3));
      ctx.quadraticCurveTo(4.2, 0, 2.4, halfW - 3);
      ctx.stroke();
    }

    // 2. Flexible woven drag net / coco-fiber brush body (curved trailing edge, NO ladder rungs)
    const meshLit = shadeHexForSun('#5C4C40', sf, '#45382F', 0.45, 0.58, 0.61, 0.69);
    const meshMid = shadeHexForSun('#43372E', sf, null, 0, 0.60, 0.63, 0.71);
    const meshDark = shadeHexForSun('#2A221C', sf, null, 0, 0.68, 0.71, 0.78);

    const bodyGrad = ctx.createLinearGradient(0, -halfW * 0.6, -depth, halfW * 0.6);
    bodyGrad.addColorStop(0, meshLit);
    bodyGrad.addColorStop(0.55, meshMid);
    bodyGrad.addColorStop(1, meshDark);

    traceFlexibleDragNetPath(halfW, depth, flexLag, ripplePhase, isMoving && !isParked);
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Fine woven mesh & coco-fiber bristle texture clipped inside the flexible silhouette
    ctx.save();
    traceFlexibleDragNetPath(halfW, depth, flexLag, ripplePhase, isMoving && !isParked);
    ctx.clip();

    // Warm clay dust dusted into the front fibers of the drag net
    const dustGrad = ctx.createLinearGradient(0, 0, -depth * 0.75, 0);
    dustGrad.addColorStop(0, `rgba(196, 114, 70, ${(0.34 * sunMod).toFixed(3)})`);
    dustGrad.addColorStop(0.6, `rgba(176, 98, 58, ${(0.14 * sunMod).toFixed(3)})`);
    dustGrad.addColorStop(1, 'rgba(176, 98, 58, 0)');
    ctx.fillStyle = dustGrad;
    ctx.fillRect(-depth - 4, -halfW - 8, depth + 6, halfW * 2 + 16);

    // Fine diagonal diamond woven mesh (flexible netting texture)
    ctx.strokeStyle = `rgba(182, 158, 128, ${(0.24 * sunMod).toFixed(3)})`;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let y = -halfW - depth; y <= halfW + depth; y += 4.2) {
      ctx.moveTo(0, y);
      ctx.lineTo(-depth - 4, y + depth * 0.72 + flexLag);
      ctx.moveTo(0, y);
      ctx.lineTo(-depth - 4, y - depth * 0.72 + flexLag);
    }
    ctx.stroke();

    // Fine dark-fiber bristle streaks curving slightly with turn flex
    ctx.strokeStyle = 'rgba(24, 18, 14, 0.34)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let y = -halfW + 1.5; y <= halfW - 1.5; y += 3.0) {
      ctx.moveTo(-1, y);
      ctx.quadraticCurveTo(-depth * 0.55, y + flexLag * 0.45, -depth - 2, y + flexLag);
    }
    ctx.stroke();

    // Subtle woven edge binding along outer sides
    ctx.strokeStyle = 'rgba(28, 22, 18, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -halfW + 0.7);
    ctx.quadraticCurveTo(-depth * 0.52, -halfW + 0.7 + flexLag * 0.42, -depth, -(halfW - 1.5) + flexLag);
    ctx.moveTo(0, halfW - 0.7);
    ctx.quadraticCurveTo(-depth * 0.52, halfW - 0.7 + flexLag * 0.42, -depth, (halfW - 1.5) + flexLag);
    ctx.stroke();
    ctx.restore();

    // Subtle feathered bristle hem along the curved trailing edge
    ctx.strokeStyle = `rgba(68, 54, 44, ${(0.55 * sunMod).toFixed(3)})`;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let y = -halfW + 3; y <= halfW - 3; y += 4.5) {
      const u = y / halfW;
      const bowAtY = (isMoving && !isParked ? 2.2 : 1.0) * (1 - u * u);
      const bx = -depth - bowAtY;
      ctx.moveTo(bx + 1.2, y + flexLag);
      ctx.lineTo(bx - 1.4, y + flexLag * 1.08);
    }
    ctx.stroke();

    // 3. Slim weathered wood / steel front spreader bar (~68px wide) with tow eye-bolts
    const barLit = shadeHexForSun('#8E755B', sf, '#6B5744', 0.45, 0.58, 0.61, 0.69);
    const barDark = shadeHexForSun('#4A3C2F', sf, null, 0, 0.66, 0.69, 0.76);
    const barGrad = ctx.createLinearGradient(1.6, 0, -1.5, 0);
    barGrad.addColorStop(0, barLit);
    barGrad.addColorStop(1, barDark);
    ctx.fillStyle = barGrad;
    ctx.beginPath();
    ctx.roundRect(-1.3, -(halfW + 0.6), 2.7, (halfW + 0.6) * 2, 0.8);
    ctx.fill();

    // Small dark steel end-caps & V-rope attachment eye-bolts at y = ±29
    ctx.fillStyle = 'rgba(38, 34, 32, 0.92)';
    ctx.fillRect(-1.5, -(halfW + 1.0), 3.1, 2.2);
    ctx.fillRect(-1.5, halfW - 1.2, 3.1, 2.2);
    ctx.beginPath();
    ctx.arc(1.4, -29, 1.15, 0, Math.PI * 2);
    ctx.arc(1.4, 29, 1.15, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // 4. V-shaped dual tow ropes (V-Form) running from left/right spreader bar eye-bolts to pull handle
    const cosH = Math.cos(matHeading);
    const sinH = Math.sin(matHeading);
    const eyeOff = 29;
    const lEyeX = matX + cosH * 1.4 + sinH * eyeOff;
    const lEyeY = matY + sinH * 1.4 - cosH * eyeOff;
    const rEyeX = matX + cosH * 1.4 - sinH * eyeOff;
    const rEyeY = matY + sinH * 1.4 + cosH * eyeOff;

    const ropeDark = shadeHexForSun('#6B5B46', sf, null, 0, 0.64, 0.67, 0.74);
    const ropeLit = shadeHexForSun('#C2AE8C', sf, '#9A886B', 0.45, 0.58, 0.61, 0.69);

    const strokeV = (color, width) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      if (isParked) {
        // Slack ropes resting gently curved on the clay beside the parked net
        ctx.moveTo(lEyeX, lEyeY);
        ctx.quadraticCurveTo(lerp(lEyeX, handleX, 0.5) - sinH * 5.5, lerp(lEyeY, handleY, 0.5) + cosH * 5.5, handleX, handleY);
        ctx.moveTo(rEyeX, rEyeY);
        ctx.quadraticCurveTo(lerp(rEyeX, handleX, 0.5) + sinH * 4.5, lerp(rEyeY, handleY, 0.5) - cosH * 4.5, handleX, handleY);
      } else {
        // Taut V-ropes converging cleanly to the groundsman's pull handle
        ctx.moveTo(lEyeX, lEyeY);
        ctx.quadraticCurveTo(lerp(lEyeX, handleX, 0.5), lerp(lEyeY, handleY, 0.5) + 0.8, handleX, handleY);
        ctx.moveTo(rEyeX, rEyeY);
        ctx.quadraticCurveTo(lerp(rEyeX, handleX, 0.5), lerp(rEyeY, handleY, 0.5) + 0.8, handleX, handleY);
      }
      ctx.stroke();
    };
    strokeV(ropeDark, 1.55);
    strokeV(ropeLit, 0.85);

    // If parked, also draw the resting wooden pull handle bar on the clay where the V-ropes meet
    if (isParked) {
      ctx.save();
      ctx.translate(handleX, handleY);
      ctx.rotate(matHeading + 0.25);
      ctx.strokeStyle = shadeHexForSun('#57432E', sf, null, 0, 0.66, 0.69, 0.76);
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -4.2);
      ctx.lineTo(0, 4.2);
      ctx.stroke();
      ctx.strokeStyle = shadeHexForSun('#9C7E5C', sf, '#6E563D', 0.45, 0.58, 0.61, 0.69);
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, -4.0);
      ctx.lineTo(0, 4.0);
      ctx.stroke();
      ctx.restore();
    }
  }

  function createCleaners() {
    return previewCourts.map((court, i) => {
      const mirrorSign = i === 1 ? -1 : 1;
      const player = createPlayer({
        side: -1,
        role: 'singles',
        u: -1.04 * mirrorSign,
        v: -0.12,
        preset: GROUNDSMAN_PRESET,
        speed: 0.24,
      });
      player.cleaning = true;
      player.isGroundsman = true;
      player.mirrorSign = mirrorSign;
      player.cleaningPhase = 'spiral';
      player.phaseDist = 0;
      player.phaseTimer = 0;
      player.cycleAlpha = 1;
      player.isSweepingLine = false;
      player.strideBlend = 0.5;
      player.matX = null;
      player.matY = null;
      player.matHeading = null;
      player.matFlexLag = 0;
      player.ripplePhase = rand(0, Math.PI * 2);
      player.lastGroomX = null;
      player.lastGroomY = null;
      player.lastGroomHeading = null;
      player.lastBroomX = null;
      player.lastBroomY = null;
      player.wasSweepingLine = false;
      player.parkedNet = null;
      player.dragDust = [];
      player.dustTimer = 0;
      player.camPosX = i === 1 ? 0.742 : 0.261;
      player.camPosY = 0.22;
      player.camInit = false;

      // Persistent per-court offscreen canvases (1600×900)
      player.groomedCanvas = document.createElement('canvas');
      player.groomedCanvas.width = 1600;
      player.groomedCanvas.height = 900;
      player.groomedCtx = player.groomedCanvas.getContext('2d', { alpha: true });

      player.sweptLinesCanvas = document.createElement('canvas');
      player.sweptLinesCanvas.width = 1600;
      player.sweptLinesCanvas.height = 900;
      player.sweptLinesCtx = player.sweptLinesCanvas.getContext('2d', { alpha: true });

      player.spiralRoute = buildSpiralRoute(court, mirrorSign);
      player.parkRoute = buildParkNetRoute(court, mirrorSign);
      player.lineSchedule = buildLineSweepSchedule(court, mirrorSign);
      player.footprints = createCleaningFootprints(court);
      return player;
    });
  }

  function resetCleanerCycle(cleaner, court) {
    cleaner.cleaningPhase = 'spiral';
    cleaner.phaseDist = 0;
    cleaner.phaseTimer = 0;
    cleaner.cycleAlpha = 1;
    cleaner.isSweepingLine = false;
    cleaner.parkedNet = null;
    cleaner.matX = null;
    cleaner.matY = null;
    cleaner.matHeading = null;
    cleaner.matFlexLag = 0;
    cleaner.lastGroomX = null;
    cleaner.lastGroomY = null;
    cleaner.lastGroomHeading = null;
    cleaner.lastBroomX = null;
    cleaner.lastBroomY = null;
    cleaner.wasSweepingLine = false;
    cleaner.dragDust.length = 0;
    cleaner.groomedCtx.clearRect(0, 0, 1600, 900);
    cleaner.sweptLinesCtx.clearRect(0, 0, 1600, 900);
    cleaner.footprints = createCleaningFootprints(court);
  }

  function stepCleanerSimulation(cleaner, court, dt, isPreSim = false) {
    const courtHalfW = (court.xRight - court.xLeft) * 0.5 * 1600;
    const courtHalfH = (court.yBottom - court.yTop) * 0.5 * 900;
    const courtCx = (court.xLeft + court.xRight) * 0.5 * 1600;
    const courtNetY = court.yNet * 900;

    let px = 0;
    let py = 0;
    let targetHeading = cleaner.facing;
    let movedPx = 0;
    let isMoving = false;
    let activeLinePoint = null;

    if (cleaner.cleaningPhase === 'spiral' || cleaner.cleaningPhase === 'parkNet') {
      const route = cleaner.cleaningPhase === 'spiral' ? cleaner.spiralRoute : cleaner.parkRoute;
      const stepPx = CLEANING_SPEED * dt;
      cleaner.phaseDist += stepPx;
      movedPx = stepPx;
      isMoving = stepPx > 0.001;
      const sample = samplePolylineRoute(route, cleaner.phaseDist);
      px = sample.x;
      py = sample.y;
      targetHeading = sample.heading;
      cleaner.isSweepingLine = false;

      if (cleaner.phaseDist >= route.total) {
        if (cleaner.cleaningPhase === 'spiral') {
          cleaner.cleaningPhase = 'parkNet';
          cleaner.phaseDist = 0;
        } else {
          // Park the ~2m drag net neatly at the sideline and pick up the Linienbesen
          const cosH = Math.cos(cleaner.matHeading || cleaner.facing);
          const sinH = Math.sin(cleaner.matHeading || cleaner.facing);
          cleaner.parkedNet = {
            x: cleaner.matX !== null ? cleaner.matX : px - cosH * TOW_ROPE_LEN,
            y: cleaner.matY !== null ? cleaner.matY : py - sinH * TOW_ROPE_LEN,
            heading: cleaner.matHeading !== null ? cleaner.matHeading : cleaner.facing,
            handleX: (cleaner.matX !== null ? cleaner.matX : px) + cosH * (TOW_ROPE_LEN * 0.72),
            handleY: (cleaner.matY !== null ? cleaner.matY : py) + sinH * (TOW_ROPE_LEN * 0.72),
          };
          cleaner.cleaningPhase = 'lines';
          cleaner.phaseDist = 0;
          cleaner.lastBroomX = null;
          cleaner.lastBroomY = null;
          cleaner.wasSweepingLine = false;
        }
      }
    } else if (cleaner.cleaningPhase === 'lines') {
      const stepPx = LINE_SWEEP_SPEED * dt;
      cleaner.phaseDist += stepPx;
      movedPx = stepPx;
      isMoving = stepPx > 0.001;
      const sample = sampleLineSweepSchedule(cleaner.lineSchedule, cleaner.phaseDist);
      px = sample.x;
      py = sample.y;
      targetHeading = sample.heading;
      cleaner.isSweepingLine = sample.isSweeping;
      activeLinePoint = sample.linePoint;

      if (cleaner.phaseDist >= cleaner.lineSchedule.total) {
        cleaner.cleaningPhase = 'admire';
        cleaner.phaseTimer = 0;
        cleaner.isSweepingLine = false;
        cleaner.wasSweepingLine = false;
      }
    } else if (cleaner.cleaningPhase === 'admire') {
      px = cleaner.lineSchedule.admirePt.x;
      py = cleaner.lineSchedule.admirePt.y;
      // Turn calmly toward the center of the freshly groomed court
      targetHeading = Math.atan2(courtNetY - courtHalfH * 0.56 - py, courtCx - px);
      cleaner.isSweepingLine = false;
      cleaner.phaseTimer += dt;
      if (cleaner.phaseTimer >= ADMIRE_DURATION) {
        cleaner.cleaningPhase = 'resetFade';
        cleaner.phaseTimer = 0;
        // Prepare fresh worn footprints that fade in cleanly during the cross-fade
        cleaner.nextFootprints = createCleaningFootprints(court);
      }
    } else if (cleaner.cleaningPhase === 'resetFade') {
      px = cleaner.lineSchedule.admirePt.x;
      py = cleaner.lineSchedule.admirePt.y;
      targetHeading = Math.atan2(courtNetY - courtHalfH * 0.56 - py, courtCx - px);
      cleaner.isSweepingLine = false;
      cleaner.phaseTimer += dt;
      const fadeT = clamp(cleaner.phaseTimer / RESET_FADE_DURATION, 0, 1);
      cleaner.cycleAlpha = 1 - smoothstep(0, 1, fadeT);
      if (cleaner.phaseTimer >= RESET_FADE_DURATION) {
        resetCleanerCycle(cleaner, court);
        if (cleaner.nextFootprints) {
          cleaner.footprints = cleaner.nextFootprints;
          cleaner.nextFootprints = null;
        }
        const startSample = samplePolylineRoute(cleaner.spiralRoute, 0);
        px = startSample.x;
        py = startSample.y;
        targetHeading = startSample.heading;
      }
    }

    // Smooth facing & stride cadence
    if (cleaner.matX === null && cleaner.cleaningPhase === 'spiral') {
      cleaner.facing = targetHeading;
    } else {
      const angDelta = Math.atan2(Math.sin(targetHeading - cleaner.facing), Math.cos(targetHeading - cleaner.facing));
      cleaner.facing += angDelta * (isPreSim ? 0.55 : (1 - Math.exp(-dt * 9.5)));
    }
    cleaner.moveAngle = cleaner.facing;
    cleaner.u = (px - courtCx) / courtHalfW;
    cleaner.v = (py - courtNetY) / courtHalfH;
    cleaner.px = px;
    cleaner.py = py;
    cleaner.strideBlend = lerp(cleaner.strideBlend, isMoving ? 0.52 : 0, isPreSim ? 0.6 : Math.min(1, dt * 8));
    const strideLength = 7.6 * (cleaner.legScale || 1) * Math.max(0.25, cleaner.strideBlend) * PLAYER_SCALE;
    if (movedPx > 0 && strideLength > 0) {
      cleaner.stepPhase += (movedPx * Math.PI) / (2 * strideLength);
      cleaner.ripplePhase += dt * 7.5;
    }

    const pose = computePlayerPose(cleaner, px, py, PLAYER_SCALE);
    cleaner.lastPose = pose;

    // Update trailing ~2m drag net physics, persistent grooved swath & footprint erasure during dragging
    if (cleaner.cleaningPhase === 'spiral' || cleaner.cleaningPhase === 'parkNet') {
      const handleCam = pose.towHandle ? pose.projCam(pose.towHandle) : { x: px, y: py };
      const fx = Math.cos(cleaner.facing);
      const fy = Math.sin(cleaner.facing);
      if (cleaner.matX === null) {
        cleaner.matX = handleCam.x - fx * TOW_ROPE_LEN;
        cleaner.matY = handleCam.y - fy * TOW_ROPE_LEN;
        cleaner.matHeading = cleaner.facing;
        cleaner.lastGroomX = cleaner.matX;
        cleaner.lastGroomY = cleaner.matY;
        cleaner.lastGroomHeading = cleaner.matHeading;
      }

      const ropeX = handleCam.x - cleaner.matX;
      const ropeY = handleCam.y - cleaner.matY;
      const ropeDist = Math.hypot(ropeX, ropeY);
      if (ropeDist > TOW_ROPE_LEN) {
        cleaner.matX += (ropeX * (ropeDist - TOW_ROPE_LEN)) / ropeDist;
        cleaner.matY += (ropeY * (ropeDist - TOW_ROPE_LEN)) / ropeDist;
      }

      const prevHeading = cleaner.matHeading;
      const targetMatHeading = Math.atan2(handleCam.y - cleaner.matY, handleCam.x - cleaner.matX);
      const hDelta = Math.atan2(Math.sin(targetMatHeading - cleaner.matHeading), Math.cos(targetMatHeading - cleaner.matHeading));
      cleaner.matHeading += hDelta * (isPreSim ? 0.5 : (1 - Math.exp(-dt * 8.5)));

      // Smooth turn-flex lag for flexible woven trailing mesh
      const turnRate = dt > 0.0005 ? Math.atan2(Math.sin(cleaner.matHeading - prevHeading), Math.cos(cleaner.matHeading - prevHeading)) / dt : 0;
      const targetFlex = clamp(-turnRate * 7.5, -6.5, 6.5);
      cleaner.matFlexLag = lerp(cleaner.matFlexLag, targetFlex, isPreSim ? 0.5 : Math.min(1, dt * 8));

      // Paint persistent grooved clay swath onto groomedCanvas (only while over court clay surface)
      const matDist = Math.hypot(cleaner.matX - cleaner.lastGroomX, cleaner.matY - cleaner.lastGroomY);
      if (matDist >= 2.2) {
        const steps = Math.max(1, Math.ceil(matDist / 3.2));
        let gxPrev = cleaner.lastGroomX;
        let gyPrev = cleaner.lastGroomY;
        let gaPrev = cleaner.lastGroomHeading;
        const aDiff = Math.atan2(Math.sin(cleaner.matHeading - gaPrev), Math.cos(cleaner.matHeading - gaPrev));
        for (let s = 1; s <= steps; s++) {
          const frac = s / steps;
          const gxCurr = lerp(cleaner.lastGroomX, cleaner.matX, frac);
          const gyCurr = lerp(cleaner.lastGroomY, cleaner.matY, frac);
          const gaCurr = gaPrev + aDiff * (1 / steps);
          // Stay within court clay envelope (avoids painting over adjacent fence/trees while parking)
          const matU = (gxCurr - courtCx) / courtHalfW;
          if (Math.abs(matU) <= 1.12) {
            paintGroomedStrip(cleaner.groomedCtx, gxPrev, gyPrev, gaPrev, gxCurr, gyCurr, gaCurr);
          }
          gxPrev = gxCurr;
          gyPrev = gyCurr;
          gaPrev = gaCurr;
        }
        cleaner.lastGroomX = cleaner.matX;
        cleaner.lastGroomY = cleaner.matY;
        cleaner.lastGroomHeading = cleaner.matHeading;
      }

      // Erase rally footprints cleanly under the ~2m drag net (do NOT regenerate until cycle reset!)
      const cosM = Math.cos(cleaner.matHeading);
      const sinM = Math.sin(cleaner.matHeading);
      for (let mIdx = 0; mIdx < cleaner.footprints.length; mIdx++) {
        const mark = cleaner.footprints[mIdx];
        if (mark.opacity <= 0) continue;
        const dx = mark.x - cleaner.matX;
        const dy = mark.y - cleaner.matY;
        // Local net coordinates: lx along pull direction (-depth..+4), ly across width (-halfW..+halfW)
        const lx = dx * cosM + dy * sinM;
        const ly = -dx * sinM + dy * cosM;
        if (lx >= -(DRAG_NET_DEPTH + 3) && lx <= 5 && Math.abs(ly) <= DRAG_NET_HALF_W + 2) {
          mark.opacity = Math.max(0, mark.opacity - dt * 15);
        }
      }

      // Spawn subtle warm terracotta clay dust wisps trailing behind the drag net
      if (!isPreSim && isMoving) {
        cleaner.dustTimer += dt;
        if (cleaner.dustTimer >= 0.09) {
          cleaner.dustTimer = 0;
          const offY = rand(-DRAG_NET_HALF_W * 0.88, DRAG_NET_HALF_W * 0.88);
          const backX = -DRAG_NET_DEPTH - 2;
          const wx = cleaner.matX + cosM * backX - sinM * offY;
          const wy = cleaner.matY + sinM * backX + cosM * offY;
          cleaner.dragDust.push({
            x: wx,
            y: wy,
            vx: -cosM * rand(3, 8) + rand(-2.5, 2.5),
            vy: -sinM * rand(3, 8) + rand(-2.5, 2.5),
            life: 0,
            maxLife: rand(0.55, 0.95),
            size: rand(2.6, 5.2),
            alpha: rand(0.14, 0.24),
          });
          if (cleaner.dragDust.length > 28) cleaner.dragDust.shift();
        }
      }
    } else if (cleaner.cleaningPhase === 'lines') {
      // Paint crisp freshly-swept chalk highlight onto sweptLinesCanvas while brushing a court line
      if (cleaner.isSweepingLine && activeLinePoint) {
        if (cleaner.wasSweepingLine && cleaner.lastBroomX !== null) {
          const bDist = Math.hypot(activeLinePoint.x - cleaner.lastBroomX, activeLinePoint.y - cleaner.lastBroomY);
          if (bDist >= 1.5 && bDist < 60) {
            paintSweptLineSegment(
              cleaner.sweptLinesCtx,
              cleaner.lastBroomX,
              cleaner.lastBroomY,
              activeLinePoint.x,
              activeLinePoint.y
            );
            cleaner.lastBroomX = activeLinePoint.x;
            cleaner.lastBroomY = activeLinePoint.y;
          }
        } else {
          cleaner.lastBroomX = activeLinePoint.x;
          cleaner.lastBroomY = activeLinePoint.y;
        }
        cleaner.wasSweepingLine = true;

        // Tiny warm dust puffs brushed sideways off the white line
        if (!isPreSim) {
          cleaner.dustTimer += dt;
          if (cleaner.dustTimer >= 0.11) {
            cleaner.dustTimer = 0;
            const sideSign = Math.random() < 0.5 ? 1 : -1;
            const rx = -Math.sin(cleaner.facing);
            const ry = Math.cos(cleaner.facing);
            cleaner.dragDust.push({
              x: activeLinePoint.x + rx * sideSign * rand(1.5, 3.5),
              y: activeLinePoint.y + ry * sideSign * rand(1.5, 3.5),
              vx: rx * sideSign * rand(6, 13) + rand(-2, 2),
              vy: ry * sideSign * rand(6, 13) + rand(-2, 2),
              life: 0,
              maxLife: rand(0.35, 0.62),
              size: rand(1.8, 3.4),
              alpha: rand(0.16, 0.28),
            });
            if (cleaner.dragDust.length > 28) cleaner.dragDust.shift();
          }
        }
      } else {
        cleaner.wasSweepingLine = false;
        cleaner.lastBroomX = null;
        cleaner.lastBroomY = null;
      }
    }

    // Update trailing clay dust wisps & broom dust puffs
    if (!isPreSim && cleaner.dragDust.length > 0) {
      for (let dIdx = cleaner.dragDust.length - 1; dIdx >= 0; dIdx--) {
        const d = cleaner.dragDust[dIdx];
        d.life += dt;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.vx *= Math.pow(0.92, dt * 60);
        d.vy *= Math.pow(0.92, dt * 60);
        if (d.life >= d.maxLife) cleaner.dragDust.splice(dIdx, 1);
      }
    }
  }

  function initializeCleaning() {
    if (cleaningCanvas) return;
    cleaningCanvas = document.createElement('canvas');
    cleaningCanvas.width = 1600;
    cleaningCanvas.height = 900;
    cleaningCtx = cleaningCanvas.getContext('2d', { alpha: true });

    cleanerFigureCanvas = document.createElement('canvas');
    cleanerFigureCanvas.width = 1600;
    cleanerFigureCanvas.height = 900;
    cleanerFigureCtx = cleanerFigureCanvas.getContext('2d', { alpha: true });

    cleaners = createCleaners();

    // Pre-advance each court cleanly so the booking preview opens into an immediately legible scene:
    // Court 1: ~11% through outside-in spiral (fresh grooved swath + untouched scuffs ahead)
    // Court 2: ~76% through outside-in spiral (finishing inner loop -> parks net -> sweeps lines soon!)
    const initialFractions = [0.11, 0.76, 0.42];
    cleaners.forEach((cleaner, i) => {
      const court = previewCourts[i];
      const targetDist = cleaner.spiralRoute.total * initialFractions[i];
      const stepDt = 0.14;
      let guard = 0;
      while (cleaner.cleaningPhase === 'spiral' && cleaner.phaseDist < targetDist && guard < 600) {
        stepCleanerSimulation(cleaner, court, stepDt, true);
        guard++;
      }
      // Run one zero-time sync so pose & mat are fully settled
      stepCleanerSimulation(cleaner, court, 0, true);
    });
  }
  if (previewEl) {
    previewLayer = document.createElement('canvas');
    previewLayer.setAttribute('aria-hidden', 'true');
    Object.assign(previewLayer.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%',
      pointerEvents: 'none', zIndex: '1', opacity: '1',
    });
    previewEl.appendChild(previewLayer);
    previewCtx = previewLayer.getContext('2d', { alpha: true });

  }
  let lastTime = performance.now();

  function startLoop() {
    if (!destroyed && !document.hidden && rafId === null) {
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  }
  function onPointerEnter(event) { if (event.type === 'focus' || event.pointerType === 'mouse') { isHovered = true; startLoop(); } }
  function onPointerLeave(event) { if (event.type !== 'pointerleave' || event.pointerType === 'mouse') { isHovered = false; startLoop(); } }
  function onFocusIn() { hasStageFocus = true; startLoop(); }
  function onFocusOut(event) { if (!stageEl.contains(event.relatedTarget)) { hasStageFocus = false; startLoop(); } }
  function onVisibilityChange() {
    if (document.hidden && rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    else startLoop();
  }
  function onMotionChange() {
    prefersReducedMotion = paused || reducedMotionQuery.matches;
    if (prefersReducedMotion && cleaners) cleaners.forEach((cleaner) => cleaner.footprints.forEach((mark) => { mark.opacity = mark.maxOpacity; }));
    startLoop();
  }
  document.documentElement.addEventListener('pointerenter', onPointerEnter);
  document.documentElement.addEventListener('pointerleave', onPointerLeave);
  document.documentElement.addEventListener('pointercancel', onPointerLeave);
  if (stageEl) {
    stageEl.addEventListener('focusin', onFocusIn);
    stageEl.addEventListener('focusout', onFocusOut);
  }
  window.addEventListener('focus', onPointerEnter);
  window.addEventListener('blur', onPointerLeave);
  document.addEventListener('visibilitychange', onVisibilityChange);
  reducedMotionQuery.addEventListener('change', onMotionChange);
  finePointer.addEventListener('change', startLoop);
  function onBookingChange() {
    if (previewEl && !('ResizeObserver' in window)) {
      const rect = previewEl.getBoundingClientRect();
      previewSize = { width: rect.width, height: rect.height };
    }
    startLoop();
  }
  const bookingObserver = bookingEl ? new MutationObserver(onBookingChange) : null;
  bookingObserver?.observe(bookingEl, { attributes: true, attributeFilter: ['hidden'] });
  if (previewEl) bookingObserver?.observe(previewEl, { attributes: true, attributeFilter: ['data-court-id'] });

  window.OSKCourtRally = {
    setPaused(value) {
      paused = value;
      onMotionChange();
    },
    sampleSunFactor,
    applyPhotoGrainToCanvas,
    compositePhotoLayer,
    spawnBird(speciesId) {
      const rect = focusedMediaRect();
      const refH = rect.width > 0 ? (1600 * rect.height) / rect.width : 900;
      createBirdFlock(refH, speciesId || null);
      startLoop();
    },
    spawnLandingCrow() {
      const rect = focusedMediaRect();
      const refH = rect.width > 0 ? (1600 * rect.height) / rect.width : 900;
      createLandingCrow(refH);
      startLoop();
    },
    launchCourtTransition(courtId, optionsOrOnPeak, legacyOnComplete) {
      const callbacks =
        typeof optionsOrOnPeak === 'function'
          ? { onPeakFill: optionsOrOnPeak, onComplete: legacyOnComplete }
          : optionsOrOnPeak || {};

      const sim = sims.find((s) => s.court.id === Number(courtId));
      if (!sim || prefersReducedMotion) {
        if (typeof callbacks.onPeakFill === 'function') callbacks.onPeakFill();
        if (typeof callbacks.onComplete === 'function') callbacks.onComplete();
        return;
      }
      loadSprites();
      startLoop();
      const launchSim = chooseBookingLaunchSim(sim);
      // Only mutate the court that actually performs the launch. Callbacks still belong
      // to the clicked court, so app.js opens the requested booking.
      ensureLiveShotForBookingLaunch(launchSim);

      // Only top players (side === -1) launch the ball into the screen.
      // Let the ball fly cleanly along its natural trajectory until it enters the top player's
      // strike window, then smoothly engage the bullet-time focus charge.
      if (launchSim.shot && launchSim.shot.receiver && launchSim.shot.receiver.side === -1) {
        const remaining = launchSim.shot.tFlight + launchSim.shot.tPost - launchSim.shot.elapsed;
        if (remaining <= CHARGE_TRIGGER_WINDOW) {
          launchSim.pendingLaunch = null;
          startPlayerCharge(launchSim, callbacks, null);
        } else {
          launchSim.pendingLaunch = createPendingLaunch(launchSim, callbacks);
        }
      } else {
        launchSim.pendingLaunch = createPendingLaunch(launchSim, callbacks);
      }
    },
    resetCourt(courtId) {
      activeCharge = null;
      activeLaunch = null;
      resetStageFocus();
      releaseLaunchCanvas();
      sims.forEach((sim) => {
        sim.pendingLaunch = null;
        sim.serveToss.active = false;
        sim.deadBall.active = false;
        sim.hideBall = false;
        sim.pointPhase = 'rally';
        sim.pointPhaseTimer = 0;
        sim.rallyShots = 0;
        sim.targetRallyShots = Math.floor(rand(4, 10));
        sim.players.forEach((p) => {
          p.walkBackMode = false;
          p.servePose = null;
          p.isServeSwing = false;
          p.slideTimer = 0;
          p.slideIntensity = 0;
          p.recoveryPending = false;
          p.splitStepTimer = 0;
          p.splitStepHop = 0;
          p.prepAmount = 0;
          p.prepTurn = 0;
          p.pointReaction = null;
          p.pointReactionAge = 0;
          p.pointReactionStartSwingAngle = null;
        });
        launchNextShot(sim, sim.lastHitter || sim.players[0]);
      });
      startLoop();
    },
    destroy() {
      destroyed = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      io?.disconnect();
      previewIo?.disconnect();
      bookingObserver?.disconnect();
      previewResizeObserver?.disconnect();
      stageResizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('focus', onPointerEnter);
      window.removeEventListener('blur', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotionQuery.removeEventListener('change', onMotionChange);
      finePointer.removeEventListener('change', startLoop);
      document.documentElement.removeEventListener('pointerenter', onPointerEnter);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      document.documentElement.removeEventListener('pointercancel', onPointerLeave);
      stageEl?.removeEventListener('focusin', onFocusIn);
      stageEl?.removeEventListener('focusout', onFocusOut);
      previewLayer?.remove();
    },
  };

  function focusedMediaRect() {
    const width = stageRect.width * (1 + focusZoom);
    const height = stageRect.height * (1 + focusZoom);
    return {
      width, height,
      left: stageRect.left + (stageRect.width - width) / 2 + focusShiftX * stageRect.width / 100 - (window.scrollX - stageRectScrollX),
      top: stageRect.top + (stageRect.height - height) / 2 + focusShiftY * stageRect.height / 100 - (window.scrollY - stageRectScrollY),
    };
  }

  function ensureLaunchCanvas() {
    if (!launchCanvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const targetW = Math.max(1, Math.round(vw * dpr));
    const targetH = Math.max(1, Math.round(vh * dpr));
    if (launchCanvas.hidden) launchCanvas.hidden = false;
    if (launchCanvas.width !== targetW || launchCanvas.height !== targetH) {
      launchCanvas.width = targetW;
      launchCanvas.height = targetH;
    }
    lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function releaseLaunchCanvas() {
    if (!launchCanvas) return;
    if (!launchCanvas.hidden) launchCanvas.hidden = true;
    if (launchCanvas.width !== 1 || launchCanvas.height !== 1) {
      launchCanvas.width = 1;
      launchCanvas.height = 1;
    }
    launchWasDrawn = false;
  }

  let lastCanvasDpr = 0;
  let lastPlayerLayerBoxes = [];

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const currentScale = 1 + focusZoom;
    const width = rect.width / currentScale;
    const height = rect.height / currentScale;
    stageRect = {
      width, height,
      left: rect.left - (width - rect.width) / 2 - focusShiftX * width / 100,
      top: rect.top - (height - rect.height) / 2 - focusShiftY * height / 100,
    };
    stageRectScrollX = window.scrollX;
    stageRectScrollY = window.scrollY;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(width * dpr));
    const targetH = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH || lastCanvasDpr !== dpr) {
      lastCanvasDpr = dpr;
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      playerLayer.width = targetW;
      playerLayer.height = targetH;
      playerLayerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lastPlayerLayerBoxes = [];
      footprintCanvas.width = targetW;
      footprintCanvas.height = targetH;
      const mainCtx = ctx;
      ctx = footprintCanvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      sims.forEach((sim) => sim.footprints.forEach((mark) => {
        const { nx, ny } = courtToNorm(sim.court, mark.u, mark.v);
        drawClayFootprint(nx * width, ny * height, mark.angle, (width / 1600) * (mark.size || 1), mark.opacity);
      }));
      ctx = mainCtx;
    }

    if (launchCanvas && !launchCanvas.hidden) {
      ensureLaunchCanvas();
    }
    startLoop();
  }

  resize();
  window.addEventListener('resize', resize);
  if (previewEl && 'ResizeObserver' in window) {
    previewResizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0].contentRect;
      previewSize = { width: rect.width, height: rect.height };
      startLoop();
    });
    previewResizeObserver.observe(previewEl);
  }
  if ('ResizeObserver' in window) {
    stageResizeObserver = new ResizeObserver(resize);
    stageResizeObserver.observe(canvas.parentElement);
  }

  let io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
        if (isVisible) startLoop();
      },
      { threshold: 0.05 }
    );
    io.observe(canvas);
  }
  // Pause the groundsman preview simulation/render while it is scrolled out of view (with a 200px lead)
  let previewOnScreen = true;
  let previewIo = null;
  if (previewEl && 'IntersectionObserver' in window) {
    previewIo = new IntersectionObserver(
      (entries) => {
        previewOnScreen = entries[entries.length - 1]?.isIntersecting ?? true;
        if (previewOnScreen) startLoop();
      },
      { rootMargin: '200px 0px' }
    );
    previewIo.observe(previewEl);
  }

  // --- Player layer disjoint dirty rects ---------------------------------------------------------
  const POSE_BOUND_KEYS = [
    'footL', 'footR', 'kneeL', 'kneeR', 'hipL', 'hipR', 'pelvis', 'waist', 'chest', 'shoulderL', 'shoulderR',
    'neck', 'head', 'domShoulder', 'offShoulder', 'elbowDom', 'handDom', 'elbowOff', 'handOff', 'racketButt',
    'racketUpperGrip', 'racketThroatBase', 'racketThroatTop', 'racketHead', 'towHandle', 'broomTop', 'broomHead',
    'ponytailBase', 'ponytailMid', 'ponytailTip',
  ];
  // Computes minimal disjoint bounding boxes (user space, clipped to w x h) for all players drawn this frame.
  // Keeping per-player clusters separate instead of one full-stage union cuts grain & 0.5px blur pixels ~15-30x
  // while remaining pixel-identical (pattern is anchored at 0,0 and clusters keep >= 6px separation).
  function computePlayerLayerBoxes(queue, w, h) {
    const boxes = [];
    for (let i = 0; i < queue.length; i++) {
      const entry = queue[i];
      const pad = 24 * entry.pScale + 8;
      for (let j = 0; j < entry.renderItems.length; j++) {
        const pose = entry.renderItems[j].pose;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        const grow = (x, y, p) => {
          if (!Number.isFinite(x) || !Number.isFinite(y)) return;
          if (x - p < minX) minX = x - p;
          if (y - p < minY) minY = y - p;
          if (x + p > maxX) maxX = x + p;
          if (y + p > maxY) maxY = y + p;
        };
        grow(pose.px, pose.py, pad);
        for (let k = 0; k < POSE_BOUND_KEYS.length; k++) {
          const pt = pose[POSE_BOUND_KEYS[k]];
          if (!pt) continue;
          const c = pose.projCam(pt);
          grow(c.x, c.y, pad);
        }
        // Swing smear arc is centred on the dominant shoulder with radius = shoulder -> racket head distance
        const sh = pose.projCam(pose.domShoulder);
        const rh = pose.projCam(pose.racketHead);
        const reach = Math.hypot(rh.x - sh.x, rh.y - sh.y);
        grow(sh.x, sh.y, reach + pad);

        if (!(maxX > minX)) continue;
        const x0 = Math.max(0, Math.floor(minX));
        const y0 = Math.max(0, Math.floor(minY));
        const x1 = Math.min(w, Math.ceil(maxX));
        const y1 = Math.min(h, Math.ceil(maxY));
        if (x1 > x0 && y1 > y0) {
          boxes.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
        }
      }
    }
    const MERGE_GAP = 6;
    let merged = true;
    while (merged) {
      merged = false;
      for (let i = 0; i < boxes.length; i++) {
        const a = boxes[i];
        for (let j = i + 1; j < boxes.length; j++) {
          const b = boxes[j];
          if (
            a.x - MERGE_GAP <= b.x + b.w &&
            b.x - MERGE_GAP <= a.x + a.w &&
            a.y - MERGE_GAP <= b.y + b.h &&
            b.y - MERGE_GAP <= a.y + a.h
          ) {
            const x0 = Math.min(a.x, b.x);
            const y0 = Math.min(a.y, b.y);
            const x1 = Math.max(a.x + a.w, b.x + b.w);
            const y1 = Math.max(a.y + a.h, b.y + b.h);
            boxes[i] = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
            boxes.splice(j, 1);
            merged = true;
            break;
          }
        }
        if (merged) break;
      }
    }
    return boxes;
  }

  function tick(now) {
    rafId = null;
    if (destroyed || document.hidden || !stageRect) return;
    const pendingSimPre = sims.find((s) => Boolean(s.pendingLaunch));
    const previewVisible = Boolean(previewEl && bookingEl && !bookingEl.hidden && previewSize.width && previewOnScreen);
    const mainVisible = isVisible && (!bookingEl || bookingEl.hidden || activeLaunch || activeCharge || pendingSimPre);
    const playing = !prefersReducedMotion && (isHovered || hasStageFocus || !finePointer.matches);
    if (!isVisible && !previewVisible && !activeLaunch && !activeCharge && !pendingSimPre) return;

    // Speed up the whole booking gesture together, keeping ball and racket in sync.
    const playbackRate = pendingSimPre || activeCharge || activeLaunch ? 1.8 : 1;
    const dt = Math.max(0, Math.min(0.05, (now - lastTime) * playbackRate / 1000));
    lastTime = now;

    // Track pending focus time for the camera transition.
    if (pendingSimPre && !activeCharge && !activeLaunch) {
      pendingSimPre.pendingLaunch.elapsed += dt;
    }

    const rect = stageRect;
    const w = rect.width;
    const h = rect.height;

    if (mainVisible) {
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(footprintCanvas, 0, 0, w, h);
    }

    // Update rare overhead birds using the same world time-scale (slows cleanly during bullet-time)
    if (mainVisible && playing) {
      const birdDt = activeCharge
        ? dt *
          getChargeTimeScale(
            clamp(activeCharge.elapsed / activeCharge.chargeDuration, 0, 1),
          )
        : dt;
      updateBirds(birdDt, w, h);
    }

    // Cast bird shadows onto the clay plane beneath players & balls
    if (mainVisible) drawBirdShadows(w, h);

    const mainRenderQueue = [];
    sims.forEach((sim) => {
      const hasActiveRally = Boolean(sim.pendingLaunch)
        || activeCharge?.courtId === sim.court.id
        || activeLaunch?.courtId === sim.court.id;
      if (!prefersReducedMotion && ((mainVisible && playing) || hasActiveRally)) {
        updateSim(sim, dt);
      }
      if (mainVisible) {
        mainRenderQueue.push(prepareAndRenderCourtGround(sim, w, h));
      }
    });

    if (mainVisible && mainRenderQueue.length > 0) {
      const mainCtx = ctx;
      // Disjoint per-cluster dirty rects: erase previous player areas, then grain & blur only each cluster
      const boxes = computePlayerLayerBoxes(mainRenderQueue, w, h);
      for (let i = 0; i < lastPlayerLayerBoxes.length; i++) {
        const prev = lastPlayerLayerBoxes[i];
        playerLayerCtx.clearRect(prev.x, prev.y, prev.w, prev.h);
      }
      lastPlayerLayerBoxes = boxes;
      ctx = playerLayerCtx;
      for (let i = 0; i < mainRenderQueue.length; i++) {
        const entry = mainRenderQueue[i];
        entry.renderItems.forEach((item) => {
          drawPlayerBody(item.p, item.pose, entry.pScale, item.sunFactor);
        });
      }
      for (let i = 0; i < boxes.length; i++) {
        applyPhotoGrainToCanvas(playerLayerCtx, w, h, 0.105, boxes[i]);
      }
      ctx = mainCtx;
      for (let i = 0; i < boxes.length; i++) {
        compositePhotoLayer(ctx, playerLayer, w, h, 0.5, boxes[i]);
      }

      for (let i = 0; i < mainRenderQueue.length; i++) {
        renderCourtForeground(mainRenderQueue[i], w, h);
      }
    }

    if (previewCtx && previewVisible) {
      ensureSoftSprites();
      initializeCleaning();
      const previewCourtIdx = previewCourts.findIndex((court) => court.id === Number(previewEl.dataset.courtId));
      const previewCourt = previewCourtIdx >= 0 ? previewCourts[previewCourtIdx] : null;
      if (previewCourt) {
        const previewRect = previewSize;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pw = Math.max(1, Math.round(previewRect.width * dpr));
        const ph = Math.max(1, Math.round(previewRect.height * dpr));
        if (previewLayer.width !== pw || previewLayer.height !== ph) {
          previewLayer.width = pw;
          previewLayer.height = ph;
        }
        previewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        previewCtx.clearRect(0, 0, previewRect.width, previewRect.height);

        // Advance both courts' maintenance routines and compose onto the 1600×900 reference scene
        const mainCtx = ctx;

        const cleanerFrameData = previewCourts.map((court, i) => {
          const cleaner = cleaners[i];
          if (!prefersReducedMotion) {
            stepCleanerSimulation(cleaner, court, dt, false);
          } else if (!cleaner.lastPose) {
            stepCleanerSimulation(cleaner, court, 0, true);
          }
          const pose = cleaner.lastPose || computePlayerPose(cleaner, cleaner.px || 0, cleaner.py || 0, PLAYER_SCALE);
          const nx = clamp((cleaner.px || 0) / 1600, 0, 1);
          const ny = clamp((cleaner.py || 0) / 900, 0, 1);
          const sun = sampleSunFactor(nx, ny);
          const isPullingNet = cleaner.cleaningPhase === 'spiral' || cleaner.cleaningPhase === 'parkNet';
          const handleCam = isPullingNet && pose.towHandle ? pose.projCam(pose.towHandle) : null;
          return { court, cleaner, pose, sun, isPullingNet, handleCam };
        });

        // 3. Pixel-exact 3.4× zoom registration with courts-empty.webp (1376×768) + smooth clamped camera follow
        const activeCleaner = cleaners[previewCourtIdx];
        const visW = 1 / PREVIEW_SCALE_X;
        const visH = (previewRect.height / previewRect.width) / (PREVIEW_SCALE_X * PHOTO_ASPECT_H_OVER_W);

        // Focal point gently frames both the groundsman and active drag net / line broom
        let focusX = activeCleaner.px || ((previewCourt.xLeft + previewCourt.xRight) * 0.5 * 1600);
        let focusY = activeCleaner.py || ((previewCourt.yTop + previewCourt.yNet) * 0.5 * 900);
        if ((activeCleaner.cleaningPhase === 'spiral' || activeCleaner.cleaningPhase === 'parkNet') && activeCleaner.matX !== null) {
          focusX = lerp(focusX, activeCleaner.matX, 0.36);
          focusY = lerp(focusY, activeCleaner.matY, 0.36);
        } else if (activeCleaner.cleaningPhase === 'lines' && activeCleaner.lastPose?.broomHead) {
          const bh = activeCleaner.lastPose.projCam(activeCleaner.lastPose.broomHead);
          focusX = lerp(focusX, bh.x, 0.25);
          focusY = lerp(focusY, bh.y, 0.25);
        }

        // Clamp strictly within active court envelope (never drifts onto neighboring court or outer edge)
        const platePos = previewCourt.plateId || previewCourt.id;
        const minNx0 = platePos === 1 ? 0.145 : 0.472;
        const maxNx0 = platePos === 1 ? 0.232 : 0.562;
        const minNy0 = 0.068;
        const maxNy0 = Math.max(minNy0, 0.545 - visH);

        const targetNx0 = clamp(focusX / 1600 - visW * 0.5, minNx0, maxNx0);
        const targetNy0 = clamp(focusY / 900 - visH * 0.5, minNy0, maxNy0);
        const denomX = Math.max(0.001, 1 - visW);
        const denomY = Math.max(0.001, 1 - visH);
        const targetPosX = clamp(targetNx0 / denomX, 0, 1);
        const targetPosY = clamp(targetNy0 / denomY, 0, 1);

        const switchedCourt = lastPreviewCourtId !== previewCourt.id;
        lastPreviewCourtId = previewCourt.id;
        if (!activeCleaner.camInit || switchedCourt || prefersReducedMotion) {
          activeCleaner.camPosX = targetPosX;
          activeCleaner.camPosY = targetPosY;
          activeCleaner.camInit = true;
        } else {
          const follow = 1 - Math.exp(-dt * 2.8);
          activeCleaner.camPosX = lerp(activeCleaner.camPosX, targetPosX, follow);
          activeCleaner.camPosY = lerp(activeCleaner.camPosY, targetPosY, follow);
        }

        const posX = activeCleaner.camPosX;
        const posY = activeCleaner.camPosY;
        const bgSize = `auto, ${(PREVIEW_SCALE_X * 100).toFixed(0)}% auto`;
        const bgPos = `center, ${(posX * 100).toFixed(3)}% ${(posY * 100).toFixed(3)}%`;
        if (bgSize !== lastPreviewBgSize) { previewEl.style.backgroundSize = bgSize; lastPreviewBgSize = bgSize; }
        if (bgPos !== lastPreviewBgPos) { previewEl.style.backgroundPosition = bgPos; lastPreviewBgPos = bgPos; }

        const nx0 = (1 - visW) * posX;
        const ny0 = (1 - visH) * posY;
        const sw = cleaningCanvas.width * visW;
        const sh = cleaningCanvas.height * visH;
        const sx = cleaningCanvas.width * nx0;
        const sy = cleaningCanvas.height * ny0;
        // Visible crop of the 1600x900 scene (+ margin for blur/bilinear sampling): all cleaning-canvas work is limited to it
        const cropX0 = Math.max(0, Math.floor(sx) - 8);
        const cropY0 = Math.max(0, Math.floor(sy) - 8);
        const cropX1 = Math.min(1600, Math.ceil(sx + sw) + 8);
        const cropY1 = Math.min(900, Math.ceil(sy + sh) + 8);
        const crop = { x: cropX0, y: cropY0, w: Math.max(1, cropX1 - cropX0), h: Math.max(1, cropY1 - cropY0) };
        cleaningCtx.clearRect(crop.x, crop.y, crop.w, crop.h);
        cleanerFigureCtx.clearRect(crop.x, crop.y, crop.w, crop.h);
        cleaningCtx.save();
        cleaningCtx.beginPath();
        cleaningCtx.rect(crop.x, crop.y, crop.w, crop.h);
        cleaningCtx.clip();
        cleanerFigureCtx.save();
        cleanerFigureCtx.beginPath();
        cleanerFigureCtx.rect(crop.x, crop.y, crop.w, crop.h);
        cleanerFigureCtx.clip();


        // 1. Ground layers (persistent grooved clay, swept chalk lines, remaining footprints, dust, shadows)
        ctx = cleaningCtx;
        // Only the shown court's groundsman is drawn (Platz 3 shares Platz 1's plate region)
        const shownFrameData = cleanerFrameData.filter((d) => d.cleaner === activeCleaner);
        shownFrameData.forEach(({ cleaner, pose, sun, isPullingNet, handleCam }) => {
          // 1a. Persistent freshly-raked clay swath with fine parallel grooves
          if (cleaner.cycleAlpha > 0.004) {
            ctx.save();
            ctx.globalAlpha = cleaner.cycleAlpha;
            ctx.drawImage(cleaner.groomedCanvas, crop.x, crop.y, crop.w, crop.h, crop.x, crop.y, crop.w, crop.h);
            ctx.drawImage(cleaner.sweptLinesCanvas, crop.x, crop.y, crop.w, crop.h, crop.x, crop.y, crop.w, crop.h);
            ctx.restore();
          }

          // 1b. Remaining un-erased clay footprints/scuffs (plus gentle fade-in of next cycle's scuffs)
          for (let m = 0; m < cleaner.footprints.length; m++) {
            const mark = cleaner.footprints[m];
            if (mark.opacity > 0.005 && markInCrop(mark, crop)) {
              drawClayFootprint(mark.x, mark.y, mark.angle, mark.size || 1.25, mark.opacity);
            }
          }
          if (cleaner.nextFootprints && cleaner.cleaningPhase === 'resetFade') {
            const fadeIn = 1 - cleaner.cycleAlpha;
            if (fadeIn > 0.005) {
              for (let m = 0; m < cleaner.nextFootprints.length; m++) {
                const mark = cleaner.nextFootprints[m];
                if (markInCrop(mark, crop)) drawClayFootprint(mark.x, mark.y, mark.angle, mark.size || 1.25, mark.maxOpacity * fadeIn);
              }
            }
          }

          // 1c. Subtle warm clay dust wisps trailing behind drag net & brushed sideways off lines
          for (let dIdx = 0; dIdx < cleaner.dragDust.length; dIdx++) {
            const d = cleaner.dragDust[dIdx];
            const t = clamp(d.life / d.maxLife, 0, 1);
            const alpha = (1 - t) * d.alpha;
            const r = d.size + t * 5.2;
            drawSoftSpriteAt(dragDustSprite, d.x, d.y, r, alpha);
          }

          // 1d. Grounded drag net & V-rope shadows (active or parked at sideline)
          if (isPullingNet && cleaner.matX !== null && handleCam) {
            const matSun = sampleSunFactor(cleaner.matX / 1600, cleaner.matY / 900);
            drawDragNetShadow(
              cleaner.matX,
              cleaner.matY,
              cleaner.matHeading,
              cleaner.matFlexLag,
              handleCam.x,
              handleCam.y,
              matSun,
              false,
              cleaner.ripplePhase
            );
          } else if (cleaner.parkedNet) {
            const pn = cleaner.parkedNet;
            const pnSun = sampleSunFactor(pn.x / 1600, pn.y / 900);
            drawDragNetShadow(pn.x, pn.y, pn.heading, 0, pn.handleX, pn.handleY, pnSun, true, 0);
          }

          // 1e. Groundsman contact AO & sun-masked directional cast shadow (includes broom shadow)
          drawPlayerShadow(cleaner, pose, PLAYER_SCALE, sun);
        });

        // 2. Photo-matched figure & equipment layer (0.5px optical softness + warm film grain)
        ctx = cleanerFigureCtx;
        shownFrameData.forEach(({ cleaner, pose, sun, isPullingNet, handleCam }) => {
          if (isPullingNet && cleaner.matX !== null && handleCam) {
            const matSun = sampleSunFactor(cleaner.matX / 1600, cleaner.matY / 900);
            drawDragNetBody(
              cleaner.matX,
              cleaner.matY,
              cleaner.matHeading,
              cleaner.matFlexLag,
              cleaner.ripplePhase,
              handleCam.x,
              handleCam.y,
              matSun,
              cleaner.strideBlend > 0.08,
              false
            );
          } else if (cleaner.parkedNet) {
            const pn = cleaner.parkedNet;
            const pnSun = sampleSunFactor(pn.x / 1600, pn.y / 900);
            drawDragNetBody(pn.x, pn.y, pn.heading, 0, 0, pn.handleX, pn.handleY, pnSun, false, true);
          }
          drawPlayerBody(cleaner, pose, PLAYER_SCALE, sun);
        });
        applyPhotoGrainToCanvas(cleanerFigureCtx, 1600, 900, 0.105, crop);

        ctx = cleaningCtx;
        compositePhotoLayer(cleaningCtx, cleanerFigureCanvas, 1600, 900, 0.5, crop);
        ctx = mainCtx;
        cleaningCtx.restore();
        cleanerFigureCtx.restore();

        previewCtx.drawImage(cleaningCanvas, sx, sy, sw, sh, 0, 0, previewRect.width, previewRect.height);
      }
    }

    // Draw overhead birds gliding high above the courts, players, nets, and balls
    if (mainVisible) drawBirds(w, h);

    const pendingSimPost = sims.find((s) => Boolean(s.pendingLaunch));

    // Render instant click lock-in, anime charge focus & sky-launching ball on full-viewport overlay canvas
    if (launchCanvas) {
      const needsLaunch = Boolean(activeCharge || activeLaunch || pendingSimPost);
      if (needsLaunch) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        ensureLaunchCanvas();
        lctx.clearRect(0, 0, vw, vh);
        launchWasDrawn = true;
        if (activeCharge) {
          renderChargeOverlay(vw, vh);
        } else if (activeLaunch) {
          updateAndRenderLaunch(dt, vw, vh);
        } else if (pendingSimPost) {
          renderPendingOverlay(pendingSimPost, vw, vh);
        }
      } else if (launchWasDrawn || !launchCanvas.hidden) {
        releaseLaunchCanvas();
      }
    } else if (activeCharge) {
      renderChargeOverlay(w, h);
    } else if (activeLaunch) {
      updateAndRenderLaunch(dt, w, h);
    } else if (pendingSimPost) {
      renderPendingOverlay(pendingSimPost, w, h);
    }
    if ((mainVisible && playing) || (previewVisible && !prefersReducedMotion) || activeCharge || activeLaunch || pendingSimPost) {
      // startLoop() may already have queued the next frame from inside a tick callback: never queue a second one
      if (rafId === null) rafId = requestAnimationFrame(tick);
    }
  }

  startLoop();
})();

