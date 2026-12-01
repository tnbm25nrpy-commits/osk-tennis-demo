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
  const CAM_Z_TO_Y = 0.36;     // ~69Â° overhead drone camera foreshortening
  const SHADOW_Z_SCALE = 1.24; // Matches real net-post & player shadow lengths

  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const rand = (min, max) => min + Math.random() * (max - min);

  // =========================================================================
  // DISTINCT GOLDEN-HOUR CHARACTER ARCHETYPES
  // Varied proportions (height, shoulderW, torsoScale, legScale), handedness,
  // two-handed backhand, and distant-readable doubles cues (cap / shoulder panel).
  // =========================================================================
  const CHARACTER_PRESETS = {
    // Doubles Top Team (Blue base): Tall, narrow left-hander with bright cap (baseline)
    blueLeftyCap: {
      id: 'blueLeftyCap',
      label: 'Tall Narrow Left-Hander (Blue + Light Cap)',
      gender: 'male',
      handedness: -1,
      twoHandedBackhand: true,
      heightScale: 1.09,
      torsoScale: 0.96,
      legScale: 1.13,
      shoulderW: 5.5,
      waistW: 3.9,
      hipW: 4.1,
      sleeveStyle: 'short',
      bottomStyle: 'shorts',
      shirtLit: '#4C84CC',
      shirtMid: '#2D60A6',
      shirtDark: '#173766',
      shoulderPanel: null,
      cap: {
        lit: '#F8F5EC',
        mid: '#E5DFD2',
        dark: '#B5AEA0',
        brim: '#DDD6C7',
      },
      shortsLit: '#E8E2D5',
      shortsDark: '#B8B0A0',
      shoeLit: '#F0ECE3',
      shoeDark: '#B5AEA0',
      shoeAccent: '#2D60A6',
      skinLit: '#DFAB83',
      skinMid: '#C48D66',
      skinDark: '#9D6A49',
      hairLit: '#EACC80',
      hairMid: '#C8A355',
      hairDark: '#80602A',
      hairSheen: 'rgba(255, 242, 196, 0.45)',
      hairStyle: 'short-textured',
      wristband: '#F2EFE6',
      racketFrame: '#1A1F28',
      racketAccent: '#3D7AC4',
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
      shoulderW: 7.1,
      waistW: 4.9,
      hipW: 4.9,
      sleeveStyle: 'short',
      bottomStyle: 'shorts',
      shirtLit: '#4C84CC',
      shirtMid: '#2D60A6',
      shirtDark: '#173766',
      shoulderPanel: {
        lit: '#F6F2E7',
        mid: '#E2DBCC',
        dark: '#B5AEA0',
      },
      cap: null,
      shortsLit: '#232B3A',
      shortsDark: '#121721',
      shoeLit: '#F0ECE3',
      shoeDark: '#B5AEA0',
      shoeAccent: '#3D7AC4',
      skinLit: '#D9A27C',
      skinMid: '#BC8560',
      skinDark: '#956242',
      hairLit: '#6E4B34',
      hairMid: '#462C1C',
      hairDark: '#22140C',
      hairSheen: 'rgba(218, 178, 140, 0.34)',
      hairStyle: 'short-textured',
      wristband: '#F2EFE6',
      racketFrame: '#1D2129',
      racketAccent: '#E8A838',
    },
    // Doubles Bottom Team (Green base): Tall athletic right-hander with bright cap (baseline)
    greenTallCap: {
      id: 'greenTallCap',
      label: 'Tall Right-Hander (Green + Light Cap)',
      gender: 'male',
      handedness: 1,
      twoHandedBackhand: true,
      heightScale: 1.06,
      torsoScale: 1.02,
      legScale: 1.09,
      shoulderW: 6.4,
      waistW: 4.4,
      hipW: 4.5,
      sleeveStyle: 'short',
      bottomStyle: 'shorts',
      shirtLit: '#4BAE6F',
      shirtMid: '#2D824E',
      shirtDark: '#164B2B',
      shoulderPanel: null,
      cap: {
        lit: '#F7F3E8',
        mid: '#E3DCCD',
        dark: '#B2AA9B',
        brim: '#DCD4C3',
      },
      shortsLit: '#323944',
      shortsDark: '#1A1E26',
      shoeLit: '#ECE7DC',
      shoeDark: '#B2AAA0',
      shoeAccent: '#2D824E',
      skinLit: '#DDA881',
      skinMid: '#C08A64',
      skinDark: '#996645',
      hairLit: '#704E36',
      hairMid: '#4A301F',
      hairDark: '#26170E',
      hairSheen: 'rgba(218, 178, 140, 0.32)',
      hairStyle: 'short-textured',
      wristband: null,
      racketFrame: '#1C2026',
      racketAccent: '#7C9E46',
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
      shoulderW: 5.8,
      waistW: 3.9,
      hipW: 4.6,
      sleeveStyle: 'cap',
      bottomStyle: 'skirt',
      shirtLit: '#4BAE6F',
      shirtMid: '#2D824E',
      shirtDark: '#164B2B',
      shoulderPanel: {
        lit: '#F5E7B8',
        mid: '#E0CD92',
        dark: '#AE9A60',
      },
      cap: null,
      shortsLit: '#F2EEE5',
      shortsDark: '#C6BEB0',
      shoeLit: '#F2EFE8',
      shoeDark: '#B8B1A5',
      shoeAccent: '#23804A',
      skinLit: '#E6B58F',
      skinMid: '#CC966F',
      skinDark: '#A57250',
      hairLit: '#F2D68D',
      hairMid: '#D4AE5E',
      hairDark: '#8A672C',
      hairSheen: 'rgba(255, 245, 205, 0.55)',
      hairStyle: 'ponytail-wavy',
      tieColor: '#164B2B',
      wristband: '#F2EFE6',
      racketFrame: '#1A1E24',
      racketAccent: '#38995E',
    },
    // Singles Top: Tall, lean right-hander in Red
    blondeRed: {
      id: 'blondeRed',
      label: 'Tall Lean Woman (Red Shirt)',
      gender: 'female',
      handedness: 1,
      twoHandedBackhand: true,
      heightScale: 1.02,
      torsoScale: 0.97,
      legScale: 1.08,
      shoulderW: 5.3,
      waistW: 3.5,
      hipW: 4.3,
      sleeveStyle: 'cap',
      bottomStyle: 'skirt',
      shirtLit: '#E0484A',
      shirtMid: '#BA292F',
      shirtDark: '#73141A',
      shoulderPanel: null,
      cap: null,
      shortsLit: '#F2EFE6',
      shortsDark: '#C8C0B1',
      shoeLit: '#F3EFE6',
      shoeDark: '#BDB5A8',
      shoeAccent: '#C43439',
      skinLit: '#E6B58F',
      skinMid: '#CC966F',
      skinDark: '#A57250',
      hairLit: '#F2D68D',
      hairMid: '#D4AE5E',
      hairDark: '#8A672C',
      hairSheen: 'rgba(255, 245, 205, 0.55)',
      hairStyle: 'ponytail-wavy',
      tieColor: '#2B2428',
      wristband: '#F2EFE6',
      racketFrame: '#1D2129',
      racketAccent: '#D13B3E',
    },
    // Singles Bottom: Compact athletic left-hander in Pink/Coral with shoulder panel
    redheadPink: {
      id: 'redheadPink',
      label: 'Compact Left-Hander (Pink Shirt)',
      gender: 'female',
      handedness: -1,
      twoHandedBackhand: true,
      heightScale: 0.94,
      torsoScale: 1.03,
      legScale: 0.92,
      shoulderW: 6.0,
      waistW: 3.9,
      hipW: 4.7,
      sleeveStyle: 'cap',
      bottomStyle: 'skirt',
      shirtLit: '#F482A6',
      shirtMid: '#D8547E',
      shirtDark: '#8A2A4B',
      shoulderPanel: {
        lit: '#2E3B52',
        mid: '#202B3F',
        dark: '#121926',
      },
      cap: null,
      shortsLit: '#2E3B52',
      shortsDark: '#192232',
      shoeLit: '#F3EFE8',
      shoeDark: '#BAB2A6',
      shoeAccent: '#CB4E76',
      skinLit: '#EDC2A3',
      skinMid: '#D4A17E',
      skinDark: '#AD7B5B',
      hairLit: '#DE6E39',
      hairMid: '#B04820',
      hairDark: '#6A240E',
      hairSheen: 'rgba(255, 198, 148, 0.48)',
      hairStyle: 'ponytail-bouncy',
      tieColor: '#2E3B52',
      wristband: '#F3EFE8',
      racketFrame: '#1E2128',
      racketAccent: '#DE628A',
    },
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
      prepAmount: 0,
      torsoTwist: 0,
      ponytailSwing: 0,
      ponytailVel: 0,
      // Footwork & stance states
      splitStepTimer: 0,
      splitStepDuration: 0.16,
      splitStepHop: 0,
      adjustStepBlend: 0,
      netStanceBlend: opts.role === 'net' ? 1 : 0,
      // Character archetype styling & anatomy
      ...preset,
    };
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

    const sim = {
      court,
      players,
      ball: { u: 0, v: 0, z: 0.95, trail: [] },
      shot: null,
      lastShot: null,
      dust: [],
      scuffs: [],
      clock: initialDelay,
      lastHitter: players[court.mode === 'doubles' ? 2 : 1],
      pendingLaunch: null, // Queued when user clicks this court
    };

    launchNextShot(sim, sim.lastHitter);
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

  // Dynamic coherent speedup across both courts while a click is pending (so worst-case
  // bottom-player clicks stay within a tight wait budget), followed by a velocity-continuous
  // deep slow-mo deceleration right before the top player strikes.
  const PENDING_SPEEDUP_MIN = 1.65;
  const PENDING_SPEEDUP_MAX = 3.4;
  const PENDING_WAIT_BUDGET = 0.48; // Target max real-time wait before focus charge starts
  const CHARGE_TRIGGER_WINDOW = 0.28;
  const CHARGE_SLOWMO_EXP = 3.6;
  const CHARGE_STRIKE_START = 0.78;
  const SWING_CONTACT_PROGRESS = 0.25;

  function estimateSimTimeToCharge(sim) {
    const shot = sim.shot;
    if (!shot || !shot.receiver) return 0;
    const remCurrent = Math.max(0, shot.tFlight + shot.tPost - shot.elapsed);
    if (shot.receiver.side === -1) {
      return Math.max(0, remCurrent - CHARGE_TRIGGER_WINDOW);
    }
    // Bottom player is receiving: add the fast-tracked return flight before charge window
    const fastReturnPreCharge = sim.court.mode === 'doubles' ? 0.14 : 0.36;
    return remCurrent + fastReturnPreCharge;
  }

  function createPendingLaunch(sim, callbacks) {
    if (sim.shot?.receiver?.side === -1) {
      const target = getLaunchContactTarget(sim, sim.shot);
      sim.shot.receiver.targetU = target.u;
      sim.shot.receiver.targetV = target.v;
    }
    const estSim = estimateSimTimeToCharge(sim);
    const targetSpeedup = clamp(
      estSim / PENDING_WAIT_BUDGET,
      PENDING_SPEEDUP_MIN,
      PENDING_SPEEDUP_MAX
    );
    return {
      callbacks,
      elapsed: 0,
      targetSpeedup,
      currentSpeedup: 1,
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

  function getChargeTimeScale(chargeT, startSpeedup = PENDING_SPEEDUP_MIN) {
    return Math.max(0.05, startSpeedup * Math.pow(1 - clamp(chargeT, 0, 1), CHARGE_SLOWMO_EXP - 1));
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
      prepAmount: 0,
      strideBlend: 0,
      splitStepHop: 0,
    };
    const contactPose = computePlayerPose(contactPlayer, 0, 0, PLAYER_SCALE);
    const racketContact = contactPose.projCam(contactPose.racketHead);
    const courtWidth = (sim.court.xRight - sim.court.xLeft) * 0.5 * 1600;
    const courtHeight = (sim.court.yBottom - sim.court.yTop) * 0.5 * 900;
    return { u: shot.strikeU - racketContact.x / courtWidth, v: shot.strikeV - racketContact.y / courtHeight, facing: contactFacing };
  }

  function startPlayerCharge(sim, callbacks, pending = null) {
    const shot = sim.shot;
    if (!shot || !shot.receiver) {
      startBallLaunchTransition(sim, sim.lastHitter, callbacks);
      return;
    }

    const player = shot.receiver;
    player.swingTimer = 0;
    const target = getLaunchContactTarget(sim, shot);
    const shotTotal = shot.tFlight + shot.tPost;
    const remaining = Math.max(0, shotTotal - shot.elapsed);
    const entrySpeedup = pending ? Math.max(PENDING_SPEEDUP_MIN, pending.currentSpeedup) : PENDING_SPEEDUP_MIN;
    const chargeDuration = clamp((remaining * CHARGE_SLOWMO_EXP) / entrySpeedup, 0.34, 0.56);

    activeCharge = {
      sim,
      courtId: sim.court.id,
      player,
      callbacks,
      elapsed: 0,
      chargeDuration,
      hitstopDuration: 0.05,
      entrySpeedup,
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

  function startBallLaunchTransition(sim, hitter, callbacks) {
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

  function launchNextShot(sim, hitter) {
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

    const startU = hitter.u + hitter.swingSide * hitter.side * 0.08;
    const startV = hitter.v - hitter.side * 0.05;
    const isHitterAtNet = hitter.role === 'net' || Math.abs(hitter.v) < 0.56;
    const startZ = isHitterAtNet ? 1.25 : 0.92;
    const maxU = court.mode === 'doubles' ? 0.84 : 0.66;

    let isVolleyTarget = false;
    let isLob = false;
    let isShortAttackable = false;
    let shotType = 'normal';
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
      const clayDamp = isLob ? 0.42 : shotType === 'defensiveHighCross' ? 0.48 : 0.62;
      tPost = isLob
        ? 0.42
        : isFastSetupReturn
          ? rand(0.16, 0.22)
          : isShortAttackable
            ? rand(0.24, 0.32)
            : rand(0.30, 0.40);
      let postScale = (tPost / tFlight) * clayDamp;
      if (dU !== 0) {
        const maxUReach = dU > 0 ? 1.02 - bounceU : -1.02 - bounceU;
        if (Math.abs(dU * postScale) > Math.abs(maxUReach)) {
          postScale = Math.max(0.06, maxUReach / dU);
        }
      }
      if (dV !== 0) {
        const maxVReach = dV > 0 ? 1.14 - bounceV : -1.14 - bounceV;
        if (Math.abs(dV * postScale) > Math.abs(maxVReach)) {
          postScale = Math.max(0.06, maxVReach / dV);
        }
      }
      strikeU = bounceU + dU * postScale;
      strikeV = bounceV + dV * postScale;
      strikeZ = isLob ? 1.08 : isShortAttackable ? 1.14 : shotType === 'defensiveHighCross' ? 1.04 : 0.92;
      tPost = clamp(
        (postScale / clayDamp) * tFlight,
        isFastSetupReturn ? 0.16 : 0.22,
        isLob ? 0.44 : isFastSetupReturn ? 0.22 : 0.38
      );
    };

    if (court.mode === 'doubles') {
      const oppBase = opponents.find((p) => p.role === 'baseline') || opponents[0];
      const oppNet = opponents.find((p) => p.role === 'net') || opponents[1];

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
        const r = Math.random();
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

    hitter.swingTimer = hitter.swingDuration;
    hitter.prepAmount = 0;

    // Anatomical stroke side in the receiver's local frame: +1 = anatomical right, -1 = anatomical left
    receiver.swingSide = (strikeU - receiver.u) * targetSide >= 0 ? 1 : -1;
    receiver.isVolleyStroke = isVolleyTarget;
    receiver.targetU = strikeU - receiver.swingSide * targetSide * 0.08;
    receiver.targetV = strikeV + targetSide * 0.05;

    // Split-step timing: receiver hops on opponent's strike before accelerating to the ball
    if (!isFastSetupReturn) {
      receiver.splitStepDuration = isVolleyTarget ? 0.08 : 0.16;
      receiver.splitStepTimer = receiver.splitStepDuration;
    } else {
      receiver.splitStepTimer = 0;
    }

    // Post-shot & partner positioning
    players.forEach((p) => {
      if (p === receiver) return;
      if (p === hitter) {
        if (court.mode === 'singles') {
          if (shotType === 'approach') {
            // Follow the approach shot in to the net, bisecting the opponent's reply angle
            p.targetU = clamp(bounceU * 0.42, -0.34, 0.34);
            p.targetV = p.side * rand(0.30, 0.42);
          } else if (isHitterAtNet) {
            // Hold net position after hitting a volley
            p.targetU = clamp(bounceU * 0.34, -0.34, 0.34);
            p.targetV = p.side * rand(0.28, 0.40);
          } else if (shotType === 'defensiveHighCross') {
            // Use the longer flight time of the high cross-court ball to recover & cover the open side
            p.targetU = clamp(bounceU * 0.16, -0.22, 0.22);
            p.targetV = p.side * rand(0.92, 1.02);
          } else {
            // Standard baseline recovery bisecting the angle
            p.targetU = clamp(bounceU * 0.22 + rand(-0.10, 0.10), -0.30, 0.30);
            p.targetV = p.side * rand(0.94, 1.04);
          }
        } else if (p.role === 'baseline') {
          p.targetU = clamp(p.homeU + bounceU * 0.18, -0.68, 0.68);
          p.targetV = p.side * rand(0.92, 1.02);
        } else {
          p.targetU = clamp(p.homeU + bounceU * 0.16, -0.64, 0.64);
          p.targetV = p.side * rand(0.30, 0.42);
        }
      } else {
        // Non-receiving partner (doubles)
        if (p.side === targetSide) {
          if (doublesEvent === 'poach' && p.role === 'baseline') {
            // Partner covers the side vacated by the poaching net player
            p.targetU = clamp(p.homeU, -0.66, 0.66);
            p.targetV = p.side * rand(0.86, 0.98);
          } else if (doublesEvent === 'letPass' && p.role === 'net') {
            // Net player lets the wide ball pass and steps over to cover the line
            p.targetU = Math.sign(p.homeU || 1) * rand(0.48, 0.62);
            p.targetV = p.side * rand(0.30, 0.40);
          } else if (doublesEvent === 'lobSwitch' && p.role === 'net') {
            // Lobbed net player switches to the opposite side so both partners have space
            p.targetU = clamp(p.homeU, -0.64, 0.64);
            p.targetV = p.side * rand(0.32, 0.42);
          } else if (p.role === 'net') {
            p.targetU = clamp(p.homeU + bounceU * 0.18, -0.64, 0.64);
            p.targetV = p.side * rand(0.30, 0.42);
          } else {
            p.targetU = clamp(p.homeU * 0.78, -0.60, 0.60);
            p.targetV = p.side * rand(0.88, 1.00);
          }
        } else {
          // Hitter's partner shifts subtly with the ball
          if (p.role === 'net') {
            p.targetU = clamp(p.homeU + bounceU * 0.18, -0.64, 0.64);
            p.targetV = p.side * rand(0.30, 0.42);
          } else {
            p.targetU = clamp(p.homeU + bounceU * 0.16, -0.66, 0.66);
            p.targetV = p.side * rand(0.90, 1.02);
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
      shotType,
      receiver,
    };
    if (sim.pendingLaunch && receiver.side === -1) {
      const target = getLaunchContactTarget(sim, sim.shot);
      receiver.targetU = target.u;
      receiver.targetV = target.v;
    }
    sim.ball.trail.length = 0;
    sim.lastHitter = hitter;
  }

  function spawnBounceDust(sim, u, v) {
    const count = 8;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + rand(-0.3, 0.3);
      const spd = rand(0.015, 0.044);
      sim.dust.push({
        u,
        v,
        du: Math.cos(ang) * spd,
        dv: Math.sin(ang) * spd,
        life: 0,
        maxLife: rand(0.34, 0.54),
        size: rand(1.4, 2.7),
      });
    }
    sim.scuffs.push({ u, v, life: 0, maxLife: 4.5, angle: rand(0, Math.PI) });
    if (sim.scuffs.length > 10) sim.scuffs.shift();
  }

  function updateSim(sim, rawDt) {
    const { shot, players, ball } = sim;
    if (!shot) return;

    const isChargingThisCourt = Boolean(activeCharge && activeCharge.courtId === sim.court.id);
    const isLaunchingThisCourt = Boolean(activeLaunch && activeLaunch.courtId === sim.court.id);
    const pendingSim = sims.find((s) => Boolean(s.pendingLaunch));
    const pendingSpeedup = pendingSim ? pendingSim.pendingLaunch.currentSpeedup : 1;

    // Consistent world time-scale across BOTH courts & all players:
    // - Dynamic speedup across both courts while waiting for the ball to reach the top player
    // - Unified velocity-continuous deep slow-mo curve across both courts during focus charge
    const activeChargeT = activeCharge
      ? clamp(activeCharge.elapsed / activeCharge.chargeDuration, 0, 1)
      : 0;
    const slowMoDt = activeCharge
      ? rawDt * getChargeTimeScale(activeChargeT, activeCharge.entrySpeedup)
      : rawDt;
    const dt = activeCharge
      ? slowMoDt
      : pendingSim && !activeLaunch
        ? rawDt * pendingSpeedup
        : rawDt;

    if (isChargingThisCourt) {
      const ch = activeCharge;
      ch.elapsed += rawDt;
      const chargeT = clamp(ch.elapsed / ch.chargeDuration, 0, 1);
      const inHitstop = ch.elapsed >= ch.chargeDuration;

      // Gentle, subtle camera push-in toward the racket-ball impact point (seamless from pending focus)
      const zoomEase = smoothstep(0, 1, chargeT);
      const { nx: pnx, ny: pny } = courtToNorm(sim.court, shot.strikeU, shot.strikeV);
      const targetShiftX = clamp((0.5 - pnx) * 3.0, -1.2, 1.2);
      const targetShiftY = clamp((0.5 - pny) * 3.0, -1.2, 1.2);
      const zoomAmt = lerp(ch.startZoom, 0.032, zoomEase);
      const shiftX = lerp(ch.startShiftX, targetShiftX, zoomEase);
      const shiftY = lerp(ch.startShiftY, targetShiftY, zoomEase);
      setStageFocus(zoomAmt, shiftX, shiftY);

      // Velocity-continuous deceleration from entrySpeedup straight into deep slow-mo right before contact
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

      if (!inHitstop) {
        ball.trail.push({ u: ball.u, v: ball.v, z: ball.z });
        if (ball.trail.length > 5) ball.trail.shift();
      }

      // Hitstop impact beat right at square racket-ball contact!
      if (inHitstop && !ch.hitstopTriggered) {
        ch.hitstopTriggered = true;
        ch.player.swingTimer = ch.player.swingDuration * (1 - SWING_CONTACT_PROGRESS);
        ch.player.prepAmount = 0;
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
    } else if (!isLaunchingThisCourt) {
      shot.elapsed += dt;

      if (shot.isVolley) {
        const t = clamp(shot.elapsed / shot.tFlight, 0, 1);
        ball.u = lerp(shot.startU, shot.strikeU, t);
        ball.v = lerp(shot.startV, shot.strikeV, t);
        const baseZ = lerp(shot.startZ, shot.strikeZ, t);
        ball.z = baseZ + Math.sin(t * Math.PI) * (shot.peakZ - baseZ);
        if (t >= 1) launchNextShot(sim, shot.receiver);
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
        if (t >= 1) launchNextShot(sim, shot.receiver);
      }

      ball.trail.push({ u: ball.u, v: ball.v, z: ball.z });
      if (ball.trail.length > 5) ball.trail.shift();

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

    const timeToImpact = Math.max(0, shot.tFlight + shot.tPost - shot.elapsed);

    players.forEach((p) => {
      const isChargedPlayer = Boolean(isChargingThisCourt && activeCharge && activeCharge.player === p);
      const pDt = isChargedPlayer ? rawDt : dt;
      const isReceiver = p === shot.receiver;

      const du = p.targetU - p.u;
      const dv = p.targetV - p.v;
      const dist = Math.hypot(du, dv);

      // Smoothly blend net-ready posture (always 1 for doubles net role, dynamically rises when singles rushes net)
      const wantsNetStance = p.role === 'net' || (sim.court.mode === 'singles' && Math.abs(p.v) < 0.60);
      p.netStanceBlend = lerp(p.netStanceBlend || 0, wantsNetStance ? 1 : 0, Math.min(1, pDt * 6.5));

      let isAdjusting = false;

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
      } else if (isReceiver && p.splitStepTimer > 0 && !isLaunchingThisCourt) {
        // Phase 1 (Footwork): Split-step hop on opponent's hit before accelerating toward the ball
        p.splitStepTimer = Math.max(0, p.splitStepTimer - pDt);
        const hopProg = 1 - p.splitStepTimer / Math.max(0.05, p.splitStepDuration || 0.16);
        p.splitStepHop = Math.sin(clamp(hopProg, 0, 1) * Math.PI);
        p.vx *= Math.pow(0.72, dt * 60);
        p.vy *= Math.pow(0.72, dt * 60);
      } else if (dist > 0.004 && !isLaunchingThisCourt) {
        p.splitStepHop = lerp(p.splitStepHop || 0, 0, Math.min(1, pDt * 18));

        // Phase 2 (Sprint) -> Phase 3 (1-2 short adjustment steps right before striking)
        const inAdjustZone = isReceiver && !shot.isVolley && dist < 0.18 && timeToImpact < 0.44 && timeToImpact > 0.05;
        isAdjusting = inAdjustZone;

        let desiredSpeed;
        if (isReceiver && timeToImpact > 0.06) {
          if (inAdjustZone) {
            // Controlled short adjustment steps to dial in swing spacing
            desiredSpeed = clamp(dist / Math.max(0.08, timeToImpact - 0.04), 0.28, p.speed * 0.95);
          } else {
            // Brisk sprint to arrive slightly early so adjustment steps are visible before contact
            const sprintBudget = Math.max(0.10, timeToImpact - 0.10);
            desiredSpeed = clamp(dist / sprintBudget, 0.42, p.speed * 1.65);
          }
        } else {
          desiredSpeed = Math.min(p.speed, dist * 3.8);
        }

        const step = Math.min(dist, desiredSpeed * pDt);
        p.vx = (du / dist) * (step / Math.max(pDt, 0.001));
        p.vy = (dv / dist) * (step / Math.max(pDt, 0.001));
        p.u += (du / dist) * step;
        p.v += (dv / dist) * step;
        // Quicker cadence (shorter choppy steps) during adjustment phase
        p.stepPhase += step * (inAdjustZone ? 46 : 26);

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

      p.adjustStepBlend = lerp(p.adjustStepBlend || 0, isAdjusting ? 1 : 0, Math.min(1, pDt * 14));

      const speedMag = clamp(Math.hypot(p.vx, p.vy) / 1.35, 0, 1);
      p.strideBlend = lerp(p.strideBlend, speedMag, Math.min(1, pDt * 10));
      p.idlePhase += pDt * (3.2 + speedMag * 2.0);

      const targetAngle = isChargedPlayer ? activeCharge.contactFacing : Math.atan2(ball.v - p.v, (ball.u - p.u) * 0.45);
      let diff = targetAngle - p.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.facing += diff * (isChargedPlayer ? smoothstep(0, 0.58, clamp(activeCharge.elapsed / activeCharge.chargeDuration, 0, 1)) : Math.min(1, pDt * 8.5));

      if (isChargedPlayer && activeCharge) {
        const ch = activeCharge;
        if (!ch.hitstopTriggered) {
          const chargeT = clamp(ch.elapsed / ch.chargeDuration, 0, 1);
          if (chargeT < CHARGE_STRIKE_START) {
            const windT = chargeT / CHARGE_STRIKE_START;
            p.prepAmount = clamp(0.32 + windT * 0.68, 0, 1);
            p.swingTimer = 0;
          } else {
            // Whip smoothly from full backswing right into square ball contact at chargeT = 1
            const strikeT = clamp((chargeT - CHARGE_STRIKE_START) / (1 - CHARGE_STRIKE_START), 0, 1);
            const strikeProg = SWING_CONTACT_PROGRESS * Math.pow(strikeT, 1.5);
            p.prepAmount = 0;
            p.swingTimer = p.swingDuration * (1 - strikeProg);
          }
        }
      } else if (isReceiver && timeToImpact < 0.42 && p.splitStepTimer <= 0 && !isLaunchingThisCourt) {
        p.prepAmount = clamp(1 - timeToImpact / 0.42, 0, 1);
      } else {
        p.prepAmount = Math.max(0, p.prepAmount - pDt * 4.5);
      }

      if (p.swingTimer > 0 && !isChargedPlayer) {
        p.swingTimer = Math.max(0, p.swingTimer - pDt);
      }

      // Dynamic torso unit-turn & uncoil during prep and stroke:
      // Baseline groundstrokes coil noticeably more sideways than compact net volleys
      const coilMag = p.isVolleyStroke ? 0.36 : 0.78;
      const finishMag = p.isVolleyStroke ? -0.22 : -0.52;
      let targetTwist = 0;
      if (p.swingTimer > 0) {
        const prog = getSwingProgress(p);
        const uncoil = 1 - Math.pow(1 - prog, 2.4);
        targetTwist = p.swingSide * lerp(coilMag, finishMag, uncoil);
      } else if (p.prepAmount > 0) {
        targetTwist = p.swingSide * lerp(0, coilMag, p.prepAmount);
      }
      p.torsoTwist = lerp(p.torsoTwist, targetTwist, Math.min(1, pDt * 14));

      // Spring-damped ponytail follow-through driven by lateral movement + torso whip
      const latVel = -Math.sin(p.facing) * p.vx + Math.cos(p.facing) * p.vy;
      const targetTail = clamp(-latVel * 0.55 - p.torsoTwist * 0.85, -0.95, 0.95);
      const springForce = (targetTail - p.ponytailSwing) * 42;
      p.ponytailVel = (p.ponytailVel + springForce * pDt) * Math.exp(-6.5 * pDt);
      p.ponytailSwing = clamp(p.ponytailSwing + p.ponytailVel * pDt, -1.05, 1.05);
    });

    for (let i = sim.dust.length - 1; i >= 0; i--) {
      const d = sim.dust[i];
      d.life += dt;
      d.u += d.du * dt;
      d.v += d.dv * dt;
      d.du *= Math.pow(0.94, dt * 60);
      d.dv *= Math.pow(0.94, dt * 60);
      if (d.life >= d.maxLife) sim.dust.splice(i, 1);
    }

    for (let i = sim.scuffs.length - 1; i >= 0; i--) {
      sim.scuffs[i].life += dt;
      if (sim.scuffs[i].life >= sim.scuffs[i].maxLife) sim.scuffs.splice(i, 1);
    }
  }

  // =========================================================================
  // RENDERING â€” 3D-PROJECTED PHOTOGRAPHIC OVERHEAD PLAYERS & MATCHED SHADOWS
  // =========================================================================

  function drawClayFootprint(x, y, angle, scale, opacity) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    // Broken, compressed clay and a pale scraped edge, seen from above.
    // The asymmetric sole and fine streaks blend into the photograph's surface.
    ctx.fillStyle = `rgba(99, 48, 29, ${0.38 * opacity})`;
    ctx.beginPath();
    ctx.moveTo(-6.5, -1.5); ctx.lineTo(-5.4, -2.5); ctx.lineTo(-2.6, -2.4);
    ctx.lineTo(-1.1, -1.8); ctx.lineTo(1, -2.6); ctx.lineTo(4.6, -2.8);
    ctx.quadraticCurveTo(7.5, -2.3, 7.3, 0); ctx.quadraticCurveTo(7, 2.4, 4.3, 2.7);
    ctx.lineTo(1, 2.3); ctx.lineTo(-1.4, 1.5); ctx.lineTo(-3.2, 2);
    ctx.lineTo(-6, 1.8); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(239, 177, 127, ${0.62 * opacity})`;
    ctx.lineWidth = 0.75;
    ctx.beginPath(); ctx.moveTo(-6.8, 2.5); ctx.lineTo(-3.5, 2.7);
    ctx.moveTo(-0.4, 2.7); ctx.quadraticCurveTo(4.5, 4, 7.4, 1.7); ctx.stroke();
    ctx.strokeStyle = `rgba(228, 163, 111, ${0.47 * opacity})`;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(-5.4, -1.2); ctx.lineTo(-3, -0.8);
    ctx.moveTo(0.8, -1.1); ctx.lineTo(5.1, -0.7);
    ctx.moveTo(0.2, 0.4); ctx.lineTo(5.8, 0.8);
    ctx.moveTo(1.3, 1.6); ctx.lineTo(4.4, 1.8);
    ctx.stroke();
    ctx.restore();
  }

  function renderCourtSim(sim, w, h) {
    const { court, players, ball, dust, scuffs } = sim;
    const scale = w / 1600;

    // 1. Subtle fading clay scuff marks
    scuffs.forEach((s) => {
      const { nx, ny } = courtToNorm(court, s.u, s.v);
      const alpha = (1 - s.life / s.maxLife) * 0.14;
      ctx.save();
      ctx.translate(nx * w, ny * h);
      ctx.rotate(s.angle);
      ctx.fillStyle = `rgba(246, 205, 175, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, 4.4 * scale, 2.0 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // 2. Terracotta clay bounce dust puffs
    dust.forEach((d) => {
      const { nx, ny } = courtToNorm(court, d.u, d.v);
      const t = d.life / d.maxLife;
      const alpha = (1 - t) * 0.38;
      const r = (d.size + t * 4.5) * scale;
      ctx.fillStyle = `rgba(232, 166, 124, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(nx * w, ny * h, r, 0, Math.PI * 2);
      ctx.fill();
    });

    // Build unified 3D poses once per frame (shared by both shadow & body for exact grounding)
    const pScale = scale * PLAYER_SCALE;
    const renderItems = players
      .map((p) => {
        const { nx, ny } = courtToNorm(court, p.u, p.v);
        const px = nx * w;
        const py = ny * h;
        return { p, px, py, pose: computePlayerPose(p, px, py, pScale) };
      })
      .sort((a, b) => a.py - b.py);

    // 3. Crisp-to-feathered afternoon cast shadows (exact 3D sun projection)
    renderItems.forEach((item) => drawPlayerShadow(item.p, item.pose, pScale));

    // 3.5. Subtle ground-plane light reflection anchored at the racket-ball impact point
    if (activeCharge && activeCharge.courtId === court.id && sim.shot) {
      const { nx: sNx, ny: sNy } = courtToNorm(court, sim.shot.strikeU, sim.shot.strikeV);
      drawPlayerChargeGround(sNx * w, sNy * h, scale, activeCharge);
    }

    // 4. Photographic 3/4-overhead players
    renderItems.forEach((item) => drawPlayerBody(item.p, item.pose, pScale));

    // 4.5. Energized white-hot racket highlight on the charging player
    if (activeCharge && activeCharge.courtId === court.id) {
      const chargedItem = renderItems.find((item) => item.p === activeCharge.player);
      if (chargedItem) {
        drawPlayerChargeRacketGlow(chargedItem.pose, pScale, activeCharge);
      }
    }

    // 5. Normal rally ball (hidden while this court's ball is rocketing into the lens)
    if (!activeLaunch || activeLaunch.courtId !== court.id) {
      drawBall(court, ball, w, h, scale);
    }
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
  // Mirrored cleanly for left-handers (handedness = -1), with compact punchy arc for volleys
  // and distinct ready angles for net vs baseline players.
  function getSwingAngle(p) {
    const hand = p.handedness || 1;
    const isForehand = (p.swingSide || 1) * hand > 0;
    const isVolley = Boolean(p.isVolleyStroke);
    const netStance = p.netStanceBlend || 0;
    const readyAng = lerp(0.32, 0.08, netStance) * hand;

    const backswing = (isVolley ? (isForehand ? 0.95 : -0.90) : isForehand ? 1.88 : -1.68) * hand;
    const followThrough = (isVolley ? (isForehand ? -0.42 : 0.50) : isForehand ? -1.08 : 1.28) * hand;

    if (p.swingTimer > 0) {
      const progress = getSwingProgress(p);
      const ease = 1 - Math.pow(1 - progress, 2.4);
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

    const swing = getSwingAngle(p);
    const rSide = p.swingSide || 1;
    const isForehand = rSide * hand > 0;
    const isVolley = Boolean(p.isVolleyStroke);
    const netStance = p.netStanceBlend || 0;
    const readyT = 1 - clamp(p.prepAmount + (p.swingTimer > 0 ? 1 : 0), 0, 1);
    const netReady = netStance * readyT;

    const sb = p.strideBlend;
    const adj = p.adjustStepBlend || 0;
    const hopZ = (p.splitStepHop || 0) * 3.4 * hs;
    const idleBob = Math.sin(p.idlePhase) * 0.85 * (1 - sb * 0.6);
    const runBob = Math.abs(Math.sin(p.stepPhase)) * (1.6 * (1 - adj * 0.45)) * sb;

    // Ready stance: wider athletic base for net players and during split-step landing
    const baseStance = lerp(6.1, 7.3, netReady) + (p.splitStepHop || 0) * 1.1;
    const stanceHalf = lerp(baseStance, 4.4, sb) * scale;
    const mCos = Math.cos(p.moveAngle);
    const mSin = Math.sin(p.moveAngle);
    const stepSin = Math.sin(p.stepPhase);
    // Shorter choppy stride during pre-hit adjustment steps; longer stride for long-legged players
    const strideLen = 8.4 * (p.legScale || 1.0) * lerp(1.0, 0.44, adj) * sb * scale;

    // Left (-1) and Right (+1) feet on clay (with split-step hop & running lift)
    const footLiftL = Math.max(0, stepSin) * 5.2 * lerp(1.0, 0.55, adj) * sb * legS + hopZ;
    const footLiftR = Math.max(0, -stepSin) * 5.2 * lerp(1.0, 0.55, adj) * sb * legS + hopZ;

    // Natural front/back stagger in ready stance (mirrored by handedness, slightly more sideways on baseline prep)
    const readyStaggerL = -1.6 * hand * (1 - sb) * scale;
    const readyStaggerR = 1.6 * hand * (1 - sb) * scale;

    const footL = {
      x: -rx * stanceHalf + mCos * (stepSin * strideLen) + fx * readyStaggerL,
      y: -ry * stanceHalf + mSin * (stepSin * strideLen) + fy * readyStaggerL,
      z: footLiftL,
    };
    const footR = {
      x: rx * stanceHalf - mCos * (stepSin * strideLen) + fx * readyStaggerR,
      y: ry * stanceHalf - mSin * (stepSin * strideLen) + fy * readyStaggerR,
      z: footLiftR,
    };

    // Athletic crouch lowers pelvis more deeply for net players in ready stance & during windup
    const crouch = p.cleaning ? 0.2 * legS : (1.6 + netReady * 2.5 + p.prepAmount * 2.2 + idleBob * 0.6) * legS;
    const pelvZ = (24.0 * legS) - crouch + runBob * legS + hopZ;
    const pelvForward = (1.0 + netReady * 1.1 + p.prepAmount * 1.0) * scale;
    const pelvis = {
      x: fx * pelvForward,
      y: fy * pelvForward,
      z: pelvZ,
    };

    const hipHalf = p.hipW * scale;
    const hipL = { x: pelvis.x - rx * hipHalf * 0.72, y: pelvis.y - ry * hipHalf * 0.72, z: pelvZ };
    const hipR = { x: pelvis.x + rx * hipHalf * 0.72, y: pelvis.y + ry * hipHalf * 0.72, z: pelvZ };

    // Bent athletic knees positioned organically between feet and hips, bent noticeably more for net players
    const kneeBend = (2.4 + (1 - sb) * 1.6 + netReady * 2.3) * scale;
    const kneeL = {
      x: lerp(footL.x, hipL.x, 0.52) + fx * kneeBend,
      y: lerp(footL.y, hipL.y, 0.52) + fy * kneeBend,
      z: lerp(footL.z, pelvZ, 0.52) + 1.2 * legS,
    };
    const kneeR = {
      x: lerp(footR.x, hipR.x, 0.52) + fx * kneeBend,
      y: lerp(footR.y, hipR.y, 0.52) + fy * kneeBend,
      z: lerp(footR.z, pelvZ, 0.52) + 1.2 * legS,
    };

    // Torso lean forward in athletic tennis stance (stronger forward pitch for net player) + unit-turn twist
    const torsoAngle = f + p.torsoTwist;
    const tfx = Math.cos(torsoAngle);
    const tfy = Math.sin(torsoAngle);
    const trx = -tfy;
    const try_ = tfx;

    const leanFwd = (p.cleaning ? 0.4 : 1.8 + sb * 1.0 + netReady * 2.4 + p.prepAmount * 0.8) * scale;
    const waist = {
      x: pelvis.x + fx * (leanFwd * 0.45),
      y: pelvis.y + fy * (leanFwd * 0.45),
      z: pelvZ + 7.5 * torsoS,
    };
    const chest = {
      x: pelvis.x + fx * leanFwd,
      y: pelvis.y + fy * leanFwd,
      z: pelvZ + 17.5 * torsoS,
    };

    const shHalf = p.shoulderW * scale;
    const shoulderL = { x: chest.x - trx * shHalf, y: chest.y - try_ * shHalf, z: chest.z + 0.8 * torsoS };
    const shoulderR = { x: chest.x + trx * shHalf, y: chest.y + try_ * shHalf, z: chest.z + 0.8 * torsoS };

    // Neck & Head
    const neck = {
      x: chest.x + fx * 0.7 * scale,
      y: chest.y + fy * 0.7 * scale,
      z: chest.z + 4.2 * hs,
    };
    const head = {
      x: chest.x + fx * 1.1 * scale,
      y: chest.y + fy * 1.1 * scale,
      z: chest.z + 8.6 * hs,
    };

    // Dominant (racket) arm & non-dominant (balance / two-hand) arm â€” mirrored cleanly by handedness
    const domShoulder = hand > 0 ? shoulderR : shoulderL;
    const offShoulder = hand > 0 ? shoulderL : shoulderR;

    const swingProg = getSwingProgress(p);
    const swingEase = p.swingTimer > 0 ? 1 - Math.pow(1 - swingProg, 2.4) : 0;
    const rWorldAng = f + swing;
    // Dominant elbow bends anatomically outward (+angle for righty, -angle for lefty)
    const elbowWorldAng = rWorldAng + 0.34 * hand;

    // Swing height arc: baseline ready holds racket lower; net ready holds hands & racket high in front of chest
    const readyHandZ = lerp(-3.6, 2.2, netStance);
    let handZOffset = readyHandZ;
    if (p.swingTimer > 0) {
      handZOffset = isVolley ? lerp(1.6, 2.4, swingEase) : lerp(-4.2, 5.2, swingEase);
    } else if (p.prepAmount > 0) {
      handZOffset = lerp(readyHandZ, isVolley ? 1.6 : -4.2, p.prepAmount);
    }

    // Gently fold arm reach when wrapping across the torso so the elbow bends naturally
    const crossBodyFold = clamp((-swing * hand) / 1.45, 0, 1);
    const armScale = lerp(1.0, p.heightScale || 1.0, 0.55);
    const handReach = lerp(12.0, 9.6, crossBodyFold) * lerp(1.0, 0.86, netReady) * armScale * scale;
    const elbowReach = lerp(6.4, 5.6, crossBodyFold) * armScale * scale;

    // Net player keeps elbows tucked forward in front of the torso in ready stance
    const handDom = p.cleaning
      ? { x: -fx * 10 * scale, y: -fy * 10 * scale, z: domShoulder.z - 10 * hs }
      : {
          x: domShoulder.x + Math.cos(rWorldAng) * handReach - rx * hand * 2.2 * netReady * scale,
          y: domShoulder.y + Math.sin(rWorldAng) * handReach - ry * hand * 2.2 * netReady * scale,
          z: domShoulder.z - lerp(2.4, 0.4, netReady) * hs + handZOffset * hs,
        };
    const elbowDom = p.cleaning
      ? { x: lerp(domShoulder.x, handDom.x, 0.53) - fy * 1.8 * scale, y: lerp(domShoulder.y, handDom.y, 0.53) + fx * 1.8 * scale, z: domShoulder.z - 5 * hs }
      : {
          x: domShoulder.x + Math.cos(elbowWorldAng) * elbowReach + fx * 3.8 * netReady * scale - rx * hand * 1.6 * netReady * scale,
          y: domShoulder.y + Math.sin(elbowWorldAng) * elbowReach + fy * 3.8 * netReady * scale - ry * hand * 1.6 * netReady * scale,
          z: domShoulder.z - lerp(4.0, 2.2, netReady) * hs + handZOffset * 0.35 * hs,
        };

    // Racket geometry: subtle wrist lag during takeback, square at contact, natural whip through finish;
    // high upright racket head in front of chest for net players in ready stance
    const wristOffset =
      p.swingTimer > 0
        ? rSide * lerp(0.14, -0.18, swingEase)
        : rSide * lerp(0.05, 0.14, p.prepAmount);
    const racketAng = rWorldAng + wristOffset;
    const rCos = Math.cos(racketAng);
    const rSin = Math.sin(racketAng);
    const headPitchBoost = netReady * 4.8 * hs;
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
      x: handDom.x + rCos * 3.0 * scale,
      y: handDom.y + rSin * 3.0 * scale,
      z: handDom.z + 1.0 * hs + headPitchBoost * 0.25,
    };
    const racketThroatTop = {
      x: handDom.x + rCos * 6.2 * scale,
      y: handDom.y + rSin * 6.2 * scale,
      z: handDom.z + 2.0 * hs + headPitchBoost * 0.62,
    };
    const racketHead = {
      x: handDom.x + rCos * 11.1 * scale,
      y: handDom.y + rSin * 11.1 * scale,
      z: handDom.z + 3.0 * hs + headPitchBoost,
    };

    // Two-handed backhand blend: second hand visibly grips above the dominant hand on the handle
    let twoHandBlend = 0;
    if (!isForehand && p.twoHandedBackhand && !isVolley) {
      if (p.swingTimer > 0) {
        twoHandBlend = 1 - smoothstep(0.76, 1.0, swingProg);
      } else if (p.prepAmount > 0.04) {
        twoHandBlend = smoothstep(0.04, 0.35, p.prepAmount);
      }
    }

    // Non-dominant arm: rests near racket throat in ready stance (especially firm for net players),
    // grips above dominant hand on two-handed backhand, or sweeps out for counter-balance on forehands
    const offAng =
      isForehand
        ? f - hand * lerp(0.55, 1.15, p.swingTimer > 0 ? swingEase : 0)
        : f - hand * lerp(0.75, 1.45, p.swingTimer > 0 ? swingEase : 0);
    const elbowOffBalance = {
      x: offShoulder.x + Math.cos(offAng - 0.34 * hand) * 5.8 * armScale * scale + fx * 3.8 * netReady * scale + rx * hand * 1.4 * netReady * scale,
      y: offShoulder.y + Math.sin(offAng - 0.34 * hand) * 5.8 * armScale * scale + fy * 3.8 * netReady * scale + ry * hand * 1.4 * netReady * scale,
      z: offShoulder.z - lerp(4.0, 2.2, netReady) * hs,
    };
    const handOffReady = {
      x: lerp(offShoulder.x, racketThroatBase.x, 0.88),
      y: lerp(offShoulder.y, racketThroatBase.y, 0.88),
      z: racketThroatBase.z,
    };
    const handOffBalance = {
      x: offShoulder.x + Math.cos(offAng) * 9.8 * armScale * scale,
      y: offShoulder.y + Math.sin(offAng) * 9.8 * armScale * scale,
      z: offShoulder.z - 2.2 * hs,
    };
    const readyWeight = readyT * lerp(0.74, 0.94, netStance);
    const handOffBase = {
      x: lerp(handOffBalance.x, handOffReady.x, readyWeight),
      y: lerp(handOffBalance.y, handOffReady.y, readyWeight),
      z: lerp(handOffBalance.z, handOffReady.z, readyWeight),
    };
    const handOff = {
      x: lerp(handOffBase.x, racketUpperGrip.x, twoHandBlend),
      y: lerp(handOffBase.y, racketUpperGrip.y, twoHandBlend),
      z: lerp(handOffBase.z, racketUpperGrip.z, twoHandBlend),
    };
    const elbowOffTwoHand = {
      x: lerp(offShoulder.x, racketUpperGrip.x, 0.5) + fx * 2.2 * scale - rx * hand * 2.4 * scale,
      y: lerp(offShoulder.y, racketUpperGrip.y, 0.5) + fy * 2.2 * scale - ry * hand * 2.4 * scale,
      z: lerp(offShoulder.z, racketUpperGrip.z, 0.5) - 2.6 * hs,
    };
    const elbowOff = {
      x: lerp(elbowOffBalance.x, elbowOffTwoHand.x, twoHandBlend),
      y: lerp(elbowOffBalance.y, elbowOffTwoHand.y, twoHandBlend),
      z: lerp(elbowOffBalance.z, elbowOffTwoHand.z, twoHandBlend),
    };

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
      ponytailBase,
      ponytailMid,
      ponytailTip,
      projCam,
      projSh,
    };
  }

  function drawPlayerShadow(p, pose, scale) {
    const s = pose.projSh;

    const sFootL = s(pose.footL);
    const sFootR = s(pose.footR);
    const sKneeL = s(pose.kneeL);
    const sKneeR = s(pose.kneeR);
    const sPelvis = s(pose.pelvis);
    const sChest = s(pose.chest);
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

    // 1. Crisp grounded contact AO right under each planted shoe
    const cFootL = pose.projCam(pose.footL);
    const cFootR = pose.projCam(pose.footR);
    const aoL = clamp(0.46 - pose.footL.z * 0.04, 0.14, 0.46);
    const aoR = clamp(0.46 - pose.footR.z * 0.04, 0.14, 0.46);

    ctx.fillStyle = `rgba(22, 7, 2, ${aoL.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(cFootL.x + 1.2 * scale, cFootL.y + 1.2 * scale, 4.2 * scale, 2.3 * scale, pose.f, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(22, 7, 2, ${aoR.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(cFootR.x + 1.2 * scale, cFootR.y + 1.2 * scale, 4.2 * scale, 2.3 * scale, pose.f, 0, Math.PI * 2);
    ctx.fill();

    // 2. Full-body 3D-projected afternoon shadow on clay (crisp near feet, gently softened toward head)
    const grad = ctx.createLinearGradient(pose.px, pose.py, sHead.x, sHead.y);
    grad.addColorStop(0, 'rgba(20, 6, 2, 0.62)');
    grad.addColorStop(0.55, 'rgba(24, 8, 3, 0.52)');
    grad.addColorStop(1, 'rgba(28, 10, 4, 0.38)');

    ctx.fillStyle = grad;
    ctx.strokeStyle = grad;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Legs (feet -> knees -> pelvis)
    ctx.lineWidth = 3.2 * scale;
    ctx.beginPath();
    ctx.moveTo(sFootL.x, sFootL.y);
    ctx.lineTo(sKneeL.x, sKneeL.y);
    ctx.lineTo(sPelvis.x, sPelvis.y);
    ctx.moveTo(sFootR.x, sFootR.y);
    ctx.lineTo(sKneeR.x, sKneeR.y);
    ctx.lineTo(sPelvis.x, sPelvis.y);
    ctx.stroke();

    // Tapered athletic torso & skirt/shorts silhouette
    ctx.beginPath();
    if (p.bottomStyle === 'skirt') {
      // Flared skirt + waist + shoulders silhouette
      const skW = 4.8 * scale;
      ctx.moveTo(sPelvis.x - pose.rx * skW, sPelvis.y - pose.ry * skW);
      ctx.lineTo(sShL.x, sShL.y);
      ctx.lineTo(sShR.x, sShR.y);
      ctx.lineTo(sPelvis.x + pose.rx * skW, sPelvis.y + pose.ry * skW);
    } else {
      const shHip = 3.8 * scale;
      ctx.moveTo(sPelvis.x - pose.rx * shHip, sPelvis.y - pose.ry * shHip);
      ctx.lineTo(sShL.x, sShL.y);
      ctx.lineTo(sShR.x, sShR.y);
      ctx.lineTo(sPelvis.x + pose.rx * shHip, sPelvis.y + pose.ry * shHip);
    }
    ctx.closePath();
    ctx.fill();

    // Arms
    ctx.lineWidth = 2.3 * scale;
    ctx.beginPath();
    ctx.moveTo(sDomSh.x, sDomSh.y);
    ctx.lineTo(sElbowDom.x, sElbowDom.y);
    ctx.lineTo(sHandDom.x, sHandDom.y);
    ctx.moveTo(sOffSh.x, sOffSh.y);
    ctx.lineTo(sElbowOff.x, sElbowOff.y);
    ctx.lineTo(sHandOff.x, sHandOff.y);
    ctx.stroke();

    // Head + optional cap brim / ponytail shadow
    ctx.beginPath();
    ctx.arc(sHead.x, sHead.y, 4.1 * scale, 0, Math.PI * 2);
    ctx.fill();

    if (p.cap) {
      ctx.save();
      ctx.translate(sHead.x + pose.fx * 3.1 * scale, sHead.y + pose.fy * 3.1 * scale);
      ctx.rotate(pose.f);
      ctx.beginPath();
      ctx.ellipse(0, 0, 2.7 * scale, 3.1 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if (p.gender === 'female') {
      const sTailBase = s(pose.ponytailBase);
      const sTailMid = s(pose.ponytailMid);
      const sTailTip = s(pose.ponytailTip);
      ctx.lineWidth = 2.4 * scale;
      ctx.beginPath();
      ctx.moveTo(sTailBase.x, sTailBase.y);
      ctx.quadraticCurveTo(sTailMid.x, sTailMid.y, sTailTip.x, sTailTip.y);
      ctx.stroke();
    }

    // The court cleaner pulls a drag mat instead of carrying a racket.
    if (!p.cleaning) {
    ctx.lineWidth = 1.45 * scale;
    ctx.beginPath();
    ctx.moveTo(sHandDom.x, sHandDom.y);
    ctx.lineTo(sRacketBase.x, sRacketBase.y);
    ctx.stroke();

    const rShAng = Math.atan2(sRacketHead.y - sHandDom.y, sRacketHead.x - sHandDom.x);
    ctx.save();
    ctx.translate(sRacketHead.x, sRacketHead.y);
    ctx.rotate(rShAng);
    ctx.lineWidth = 1.35 * scale;
    ctx.fillStyle = 'rgba(28, 10, 4, 0.14)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 5.2 * scale, 3.3 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x1 + nx * r1, y1 + ny * r1);
    ctx.lineTo(x2 + nx * r2, y2 + ny * r2);
    ctx.arc(x2, y2, r2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
    ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
    ctx.arc(x1, y1, r1, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
    ctx.closePath();
    ctx.fill();
  }

  function drawShoe(cFoot, facing, p, scale) {
    ctx.save();
    ctx.translate(cFoot.x, cFoot.y);
    ctx.rotate(facing);

    // Subtle dark rubber outsole rim
    ctx.fillStyle = 'rgba(26, 22, 20, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0.9 * scale, 0.3 * scale, 3.8 * scale, 1.85 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sunlit athletic court shoe upper
    const shoeGrad = ctx.createLinearGradient(-2 * scale, -2 * scale, 3 * scale, 2 * scale);
    shoeGrad.addColorStop(0, p.shoeLit);
    shoeGrad.addColorStop(1, p.shoeDark);
    ctx.fillStyle = shoeGrad;
    ctx.beginPath();
    ctx.ellipse(0.7 * scale, 0, 3.6 * scale, 1.65 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp side accent stripe on shoe
    ctx.fillStyle = p.shoeAccent;
    ctx.beginPath();
    ctx.ellipse(0.4 * scale, 0, 1.5 * scale, 0.65 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // White ankle sock collar
    ctx.fillStyle = '#F3F0E8';
    ctx.beginPath();
    ctx.arc(-1.1 * scale, 0, 1.45 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawRacket(p, pose, cHand, scale) {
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
      ctx.strokeStyle = 'rgba(248, 244, 236, 0.22)';
      ctx.lineWidth = 4.6 * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cSh.x, cSh.y, rDist, ang + pose.rSide * 0.55, ang, pose.rSide > 0);
      ctx.stroke();
      ctx.restore();
    }

    // Wrapped white overgrip
    ctx.strokeStyle = '#ECE7DA';
    ctx.lineWidth = 1.75 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cButt.x, cButt.y);
    ctx.lineTo(cThroatBase.x, cThroatBase.y);
    ctx.stroke();

    // Iconic V-throat (two diverging graphite arms connecting grip to hoop)
    const throatSpread = 2.0 * scale;
    ctx.strokeStyle = p.racketFrame;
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

    // Subtle translucent string bed fill
    ctx.fillStyle = 'rgba(246, 243, 236, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Delicate string grid clipped inside the hoop
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(246, 243, 236, 0.34)';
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

    // Graphite frame with accent & sunlit rim highlight
    ctx.strokeStyle = p.racketFrame;
    ctx.lineWidth = 1.35 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = p.racketAccent;
    ctx.lineWidth = 0.75 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, -0.7, 0.7);
    ctx.stroke();

    ctx.restore();
  }

  function drawPlayerBody(p, pose, scale) {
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

    // 1. LEGS & SHOES (depth-sorted by screen Y so nearer leg overlaps cleanly)
    const legs = [
      { foot: cFootL, knee: cKneeL, hip: cHipL },
      { foot: cFootR, knee: cKneeR, hip: cHipR },
    ].sort((a, b) => a.foot.y - b.foot.y);

    legs.forEach((leg) => {
      drawShoe(leg.foot, pose.f, p, scale);
      // Calf (ankle -> knee)
      drawTaperedLimb(leg.foot.x, leg.foot.y, 1.35 * scale, leg.knee.x, leg.knee.y, 1.85 * scale, p.skinMid, p.skinDark);
      // Thigh (knee -> hip)
      drawTaperedLimb(leg.knee.x, leg.knee.y, 1.95 * scale, leg.hip.x, leg.hip.y, 2.55 * scale, p.skinLit, p.skinDark);
    });

    // 2. SHORTS / PLEATED TENNIS SKIRT
    const botGrad = ctx.createLinearGradient(
      cPelvis.x - 6 * scale,
      cPelvis.y - 6 * scale,
      cPelvis.x + 6 * scale,
      cPelvis.y + 6 * scale
    );
    botGrad.addColorStop(0, p.shortsLit);
    botGrad.addColorStop(1, p.shortsDark);
    ctx.fillStyle = botGrad;

    if (p.bottomStyle === 'skirt') {
      // Flared athletic pleated tennis skirt
      ctx.save();
      ctx.translate(cPelvis.x, cPelvis.y);
      ctx.rotate(pose.f);
      ctx.beginPath();
      ctx.ellipse(-0.3 * scale, 0, 3.8 * scale, 5.6 * scale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Subtle radial pleat shadow creases
      ctx.strokeStyle = 'rgba(20, 14, 10, 0.14)';
      ctx.lineWidth = 0.65 * scale;
      for (let a = -1.2; a <= 1.21; a += 0.6) {
        ctx.beginPath();
        ctx.moveTo(0, Math.sin(a) * 1.3 * scale);
        ctx.lineTo(-Math.cos(a) * 3.5 * scale, Math.sin(a) * 5.2 * scale);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      // Tailored athletic tennis shorts covering hips & upper thighs
      drawTaperedLimb(cHipL.x, cHipL.y, 2.7 * scale, lerp(cHipL.x, cKneeL.x, 0.56), lerp(cHipL.y, cKneeL.y, 0.56), 2.35 * scale, p.shortsLit, p.shortsDark);
      drawTaperedLimb(cHipR.x, cHipR.y, 2.7 * scale, lerp(cHipR.x, cKneeR.x, 0.56), lerp(cHipR.y, cKneeR.y, 0.56), 2.35 * scale, p.shortsLit, p.shortsDark);
      ctx.fillStyle = botGrad;
      ctx.beginPath();
      ctx.ellipse(cPelvis.x, cPelvis.y, 4.6 * scale, 4.2 * scale, pose.f, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. NON-DOMINANT ARM (drawn before torso; on two-handed backhand its forearm & grip hand
    // are also over-drawn cleanly onto the racket handle right above the dominant hand)
    drawTaperedLimb(cOffSh.x, cOffSh.y, 1.9 * scale, cElbowOff.x, cElbowOff.y, 1.5 * scale, p.skinLit, p.skinDark);
    if (pose.twoHandBlend <= 0.35) {
      drawTaperedLimb(cElbowOff.x, cElbowOff.y, 1.45 * scale, cHandOff.x, cHandOff.y, 1.15 * scale, p.skinLit, p.skinDark);
      ctx.fillStyle = p.skinMid;
      ctx.beginPath();
      ctx.arc(cHandOff.x, cHandOff.y, 1.25 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. SCULPTED ATHLETIC TORSO & SHIRT (world-space golden-hour lighting)
    const torsoGrad = ctx.createLinearGradient(
      cChest.x - SUN_X * 10 * scale,
      cChest.y - SUN_Y * 10 * scale,
      cChest.x + SUN_X * 10 * scale,
      cChest.y + SUN_Y * 10 * scale
    );
    torsoGrad.addColorStop(0, p.shirtLit);
    torsoGrad.addColorStop(0.52, p.shirtMid);
    torsoGrad.addColorStop(1, p.shirtDark);

    const wHalf = p.waistW * scale;
    const waistL = { x: cWaist.x - pose.trx * wHalf, y: cWaist.y - pose.try_ * wHalf };
    const waistR = { x: cWaist.x + pose.trx * wHalf, y: cWaist.y + pose.try_ * wHalf };

    // Torso core connecting waist to broad sculpted shoulders
    ctx.fillStyle = torsoGrad;
    ctx.beginPath();
    ctx.moveTo(waistL.x, waistL.y);
    ctx.quadraticCurveTo(
      lerp(waistL.x, cShL.x, 0.5) - pose.trx * 0.9 * scale,
      lerp(waistL.y, cShL.y, 0.5) - pose.try_ * 0.9 * scale,
      cShL.x,
      cShL.y
    );
    // Rounded upper shoulder & trapezius ridge
    ctx.quadraticCurveTo(
      cChest.x + pose.tfx * 3.6 * scale,
      cChest.y + pose.tfy * 3.6 * scale,
      cShR.x,
      cShR.y
    );
    ctx.quadraticCurveTo(
      lerp(waistR.x, cShR.x, 0.5) + pose.trx * 0.9 * scale,
      lerp(waistR.y, cShR.y, 0.5) + pose.try_ * 0.9 * scale,
      waistR.x,
      waistR.y
    );
    // Curved shirt hem meeting the waistband cleanly
    ctx.quadraticCurveTo(
      cPelvis.x + pose.tfx * 0.6 * scale,
      cPelvis.y + pose.tfy * 0.6 * scale,
      waistL.x,
      waistL.y
    );
    ctx.closePath();
    ctx.fill();

    // Optional broad contrasting shoulder panel / yoke (distant-readable doubles cue)
    if (p.shoulderPanel) {
      const panelGrad = ctx.createLinearGradient(
        cChest.x - SUN_X * 8 * scale,
        cChest.y - SUN_Y * 8 * scale,
        cChest.x + SUN_X * 8 * scale,
        cChest.y + SUN_Y * 8 * scale
      );
      panelGrad.addColorStop(0, p.shoulderPanel.lit);
      panelGrad.addColorStop(0.55, p.shoulderPanel.mid || p.shoulderPanel.lit);
      panelGrad.addColorStop(1, p.shoulderPanel.dark);

      const panelL = { x: lerp(cShL.x, waistL.x, 0.42), y: lerp(cShL.y, waistL.y, 0.42) };
      const panelR = { x: lerp(cShR.x, waistR.x, 0.42), y: lerp(cShR.y, waistR.y, 0.42) };
      ctx.fillStyle = panelGrad;
      ctx.beginPath();
      ctx.moveTo(panelL.x, panelL.y);
      ctx.lineTo(cShL.x, cShL.y);
      ctx.quadraticCurveTo(
        cChest.x + pose.tfx * 3.6 * scale,
        cChest.y + pose.tfy * 3.6 * scale,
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
    ctx.strokeStyle = 'rgba(12, 6, 4, 0.16)';
    ctx.lineWidth = 0.85 * scale;
    ctx.beginPath();
    ctx.moveTo(lerp(cShL.x, waistL.x, 0.35), lerp(cShL.y, waistL.y, 0.35));
    ctx.quadraticCurveTo(cChest.x, cChest.y, lerp(cShR.x, waistR.x, 0.45), lerp(cShR.y, waistR.y, 0.45));
    ctx.stroke();

    // Warm sunlit rim highlight along upper-left shoulder edge
    ctx.strokeStyle = 'rgba(255, 242, 218, 0.22)';
    ctx.lineWidth = 0.9 * scale;
    ctx.beginPath();
    ctx.moveTo(cShL.x, cShL.y);
    ctx.quadraticCurveTo(cChest.x - SUN_X * 2 * scale, cChest.y - SUN_Y * 2 * scale, cShR.x, cShR.y);
    ctx.stroke();

    // 5. DOMINANT RACKET ARM + REALISTIC RACKET
    drawTaperedLimb(cDomSh.x, cDomSh.y, 2.0 * scale, cElbowDom.x, cElbowDom.y, 1.55 * scale, p.skinLit, p.skinDark);
    drawTaperedLimb(cElbowDom.x, cElbowDom.y, 1.5 * scale, cHandDom.x, cHandDom.y, 1.15 * scale, p.skinLit, p.skinDark);

    // Optional athletic wristband near racket hand
    if (p.wristband) {
      const wx = lerp(cElbowDom.x, cHandDom.x, 0.82);
      const wy = lerp(cElbowDom.y, cHandDom.y, 0.82);
      ctx.fillStyle = p.wristband;
      ctx.beginPath();
      ctx.arc(wx, wy, 1.45 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Racket drawn cleanly from the gripping hand
    if (!p.cleaning) drawRacket(p, pose, cHandDom, scale);

    // Gripping dominant hand over the lower racket handle
    ctx.fillStyle = p.skinLit;
    ctx.beginPath();
    ctx.arc(cHandDom.x, cHandDom.y, 1.35 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Two-handed backhand: second hand visibly grips above the dominant hand on the handle
    if (pose.twoHandBlend > 0.35) {
      drawTaperedLimb(cElbowOff.x, cElbowOff.y, 1.45 * scale, cHandOff.x, cHandOff.y, 1.15 * scale, p.skinLit, p.skinDark);
      ctx.fillStyle = p.skinLit;
      ctx.beginPath();
      ctx.arc(cHandOff.x, cHandOff.y, 1.35 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sleeves / bare tank shoulders blending arms cleanly into torso
    if (p.sleeveStyle === 'short' || p.sleeveStyle === 'cap') {
      const slLen = p.sleeveStyle === 'short' ? 0.48 : 0.26;
      const slRad = p.sleeveStyle === 'short' ? 2.35 * scale : 2.15 * scale;
      const slLit = p.shoulderPanel ? p.shoulderPanel.lit : p.shirtLit;
      const slDark = p.shoulderPanel ? p.shoulderPanel.dark : p.shirtDark;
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
      // Bare sunlit athletic shoulders for racerback tank
      ctx.fillStyle = p.skinLit;
      ctx.beginPath();
      ctx.arc(cShL.x, cShL.y, 2.05 * scale, 0, Math.PI * 2);
      ctx.arc(cShR.x, cShR.y, 2.05 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. HEAD CAST OCCLUSION SHADOW ONTO OWN SHOULDER/UPPER BACK
    ctx.fillStyle = 'rgba(20, 7, 3, 0.30)';
    ctx.beginPath();
    ctx.ellipse(
      cHead.x + SUN_X * 3.8 * scale,
      cHead.y + SUN_Y * 3.8 * scale,
      3.9 * scale,
      3.2 * scale,
      0.55,
      0,
      Math.PI * 2
    );
    ctx.fill();

    // 7. NECK & SUBTLE SKIN/FACE PEEK
    ctx.fillStyle = p.skinMid;
    ctx.beginPath();
    ctx.arc(cNeck.x, cNeck.y, 2.2 * scale, 0, Math.PI * 2);
    ctx.fill();

    // Subtle sunlit forehead/cheek/nose peek on the facing edge of the head
    ctx.fillStyle = p.skinLit;
    ctx.beginPath();
    ctx.ellipse(
      cHead.x + pose.fx * 1.45 * scale,
      cHead.y + pose.fy * 1.45 * scale,
      3.15 * scale,
      2.95 * scale,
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
      ctx.strokeStyle = p.hairDark;
      ctx.lineWidth = (p.hairStyle === 'ponytail-wavy' ? 3.5 : 2.9) * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cTailBase.x + 0.4 * scale, cTailBase.y + 0.6 * scale);
      ctx.quadraticCurveTo(cTailMid.x + 0.4 * scale, cTailMid.y + 0.6 * scale, cTailTip.x, cTailTip.y);
      ctx.stroke();

      // Main ponytail volume
      const tailGrad = ctx.createLinearGradient(cTailBase.x, cTailBase.y, cTailTip.x, cTailTip.y);
      tailGrad.addColorStop(0, p.hairMid);
      tailGrad.addColorStop(0.55, p.hairLit);
      tailGrad.addColorStop(1, p.hairDark);
      ctx.strokeStyle = tailGrad;
      ctx.lineWidth = (p.hairStyle === 'ponytail-wavy' ? 3.0 : 2.4) * scale;
      ctx.beginPath();
      ctx.moveTo(cTailBase.x, cTailBase.y);
      ctx.quadraticCurveTo(cTailMid.x, cTailMid.y, cTailTip.x, cTailTip.y);
      ctx.stroke();

      // Sunlit hair strand highlight along upper-left edge of ponytail
      ctx.strokeStyle = p.hairSheen;
      ctx.lineWidth = 0.9 * scale;
      ctx.beginPath();
      ctx.moveTo(cTailBase.x - 0.5 * scale, cTailBase.y - 0.5 * scale);
      ctx.quadraticCurveTo(cTailMid.x - 0.6 * scale, cTailMid.y - 0.6 * scale, lerp(cTailMid.x, cTailTip.x, 0.7), lerp(cTailMid.y, cTailTip.y, 0.7));
      ctx.stroke();

      // Hair tie / scrunchie at ponytail base
      ctx.fillStyle = p.tieColor || '#222';
      ctx.beginPath();
      ctx.arc(cTailBase.x, cTailBase.y, 1.35 * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // 9. SCULPTED HEAD & LAYERED HAIR CROWN (golden-hour lit)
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
    hairGrad.addColorStop(0, p.hairLit);
    hairGrad.addColorStop(0.55, p.hairMid);
    hairGrad.addColorStop(1, p.hairDark);

    ctx.save();
    ctx.translate(cHead.x, cHead.y);
    ctx.rotate(pose.f);

    if (p.cap) {
      // Bright athletic tennis cap with forward-facing brim (clear overhead visual marker)
      const brimGrad = ctx.createLinearGradient(0, -3.5 * scale, 5.4 * scale, 3.5 * scale);
      brimGrad.addColorStop(0, p.cap.lit);
      brimGrad.addColorStop(1, p.cap.brim || p.cap.dark);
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
      capGrad.addColorStop(0, p.cap.lit);
      capGrad.addColorStop(0.58, p.cap.mid);
      capGrad.addColorStop(1, p.cap.dark);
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

      ctx.fillStyle = p.cap.dark;
      ctx.beginPath();
      ctx.arc(-0.3 * scale, 0, 0.75 * scale, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Base hair volume
      ctx.fillStyle = hairGrad;
      ctx.beginPath();
      ctx.ellipse(-0.2 * scale, 0, headRx, headRy, 0, 0, Math.PI * 2);
      ctx.fill();

      // Specular hair sheen arc (gives authentic photographic hair luster!)
      ctx.strokeStyle = p.hairSheen;
      ctx.lineWidth = (p.gender === 'female' ? 1.35 : 1.15) * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(-0.3 * scale, -0.2 * scale, headRx * 0.62, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();

      // Subtle textured crown detail
      if (p.gender === 'male') {
        // Short layered crown texture
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
        ctx.lineWidth = 0.65 * scale;
        ctx.beginPath();
        ctx.moveTo(-1.8 * scale, -1.4 * scale);
        ctx.quadraticCurveTo(0.2 * scale, -0.6 * scale, 1.5 * scale, -1.1 * scale);
        ctx.moveTo(-1.5 * scale, 1.1 * scale);
        ctx.quadraticCurveTo(0.3 * scale, 0.8 * scale, 1.4 * scale, 1.3 * scale);
        ctx.stroke();
      } else {
        // Pulled-back hair lines converging toward the ponytail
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
    const { nx, ny } = courtToNorm(court, ball.u, ball.v);
    const bx = nx * w;
    const by = ny * h;
    const z = Math.max(0, ball.z);

    // Crisp ground shadow converging with the ball at z = 0
    const shadowOffset = z * 11.5 * scale;
    const sx = bx + SUN_X * shadowOffset;
    const sy = by + SUN_Y * shadowOffset;
    const shadowRadius = (2.6 + z * 0.45) * scale;
    const shadowAlpha = clamp(0.62 - z * 0.08, 0.20, 0.62);

    ctx.save();
    ctx.fillStyle = `rgba(22, 8, 3, ${shadowAlpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(sx, sy, shadowRadius * 1.15, shadowRadius * 0.9, 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Subtle motion blur trail
    for (let i = 0; i < ball.trail.length - 1; i++) {
      const pt = ball.trail[i];
      const pNorm = courtToNorm(court, pt.u, pt.v);
      const t = (i + 1) / ball.trail.length;
      const r = (2.0 + pt.z * 0.28) * scale * t;
      ctx.fillStyle = `rgba(225, 240, 74, ${(t * 0.20).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(pNorm.nx * w, pNorm.ny * h, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3D-scaled optic-yellow ball
    const ballR = (2.6 + z * 0.42) * scale;
    const ballGrad = ctx.createRadialGradient(
      bx - ballR * 0.35,
      by - ballR * 0.35,
      ballR * 0.15,
      bx,
      by,
      ballR
    );
    ballGrad.addColorStop(0, '#F5FF94');
    ballGrad.addColorStop(0.55, '#D8EB38');
    ballGrad.addColorStop(1, '#93A316');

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

    const { nx, ny } = courtToNorm(sim.court, sim.ball.u, sim.ball.v);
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
  // AMBIENT OVERHEAD BIRDS & ALTITUDE-PROJECTED CAST SHADOWS
  // Rare, naturalistic Alpine flybys (mostly solo, occasionally a loose pair)
  // with flap/glide kinematics, golden-hour sun shading, and soft feathered
  // ground shadows synced to the exact late-afternoon sun vector.
  // =========================================================================
  const BIRD_SPECIES = [
    {
      id: 'swift',
      halfSpan: 13.5,
      bodyLen: 9.5,
      bodyWidth: 2.3,
      wingChord: 5.0,
      tailStyle: 'forked',
      tailLen: 6.5,
      tailSpread: 3.4,
      speedMin: 205,
      speedMax: 255,
      flapFreqMin: 5.2,
      flapFreqMax: 6.4,
      flapDur: [0.55, 1.15],
      glideDur: [0.75, 1.65],
      lit: '#5B514B',
      mid: '#352E2A',
      dark: '#1B1614',
      accent: null,
      rim: 'rgba(255, 224, 178, 0.30)',
    },
    {
      id: 'dove',
      halfSpan: 15.8,
      bodyLen: 11.4,
      bodyWidth: 3.1,
      wingChord: 6.8,
      tailStyle: 'fanned',
      tailLen: 7.0,
      tailSpread: 3.8,
      speedMin: 175,
      speedMax: 220,
      flapFreqMin: 4.1,
      flapFreqMax: 5.0,
      flapDur: [0.75, 1.45],
      glideDur: [0.65, 1.45],
      lit: '#958B84',
      mid: '#645D58',
      dark: '#332E2B',
      accent: '#C4BCB2',
      rim: 'rgba(255, 234, 198, 0.36)',
    },
    {
      id: 'crow',
      halfSpan: 18.2,
      bodyLen: 12.6,
      bodyWidth: 3.3,
      wingChord: 7.4,
      tailStyle: 'rounded',
      tailLen: 7.2,
      tailSpread: 3.5,
      speedMin: 160,
      speedMax: 205,
      flapFreqMin: 3.3,
      flapFreqMax: 4.1,
      flapDur: [0.65, 1.35],
      glideDur: [1.05, 2.2],
      lit: '#47403C',
      mid: '#25211F',
      dark: '#12100F',
      accent: null,
      rim: 'rgba(255, 218, 168, 0.24)',
    },
  ];

  const SUN_LEN = Math.hypot(SUN_X, SUN_Y);
  const SUN_DIR_X = SUN_X / SUN_LEN;
  const SUN_DIR_Y = SUN_Y / SUN_LEN;

  const birds = [];
  let birdSpawnCooldown = rand(8, 16); // Quiet initial delay before the first rare flyby

  function createBirdFlock(refH = 900) {
    const refW = 1600;
    const margin = 240;
    const species = BIRD_SPECIES[Math.floor(Math.random() * BIRD_SPECIES.length)];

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
      // Left -> Right across courts
      startX = -margin;
      startY = rand(refH * 0.08, refH * 0.78);
      targetX = refW + margin;
      targetY = rand(refH * 0.10, refH * 0.82);
    } else if (rEdge < 0.72) {
      // Right -> Left across courts
      startX = refW + margin;
      startY = rand(refH * 0.08, refH * 0.78);
      targetX = -margin;
      targetY = rand(refH * 0.10, refH * 0.82);
    } else if (rEdge < 0.88) {
      // Top -> Bottom diagonal
      startX = rand(refW * 0.15, refW * 0.85);
      startY = -margin;
      targetX = rand(refW * 0.15, refW * 0.85);
      targetY = refH + margin;
    } else {
      // Bottom -> Top diagonal
      startX = rand(refW * 0.15, refW * 0.85);
      startY = refH + margin;
      targetX = rand(refW * 0.15, refW * 0.85);
      targetY = -margin;
    }

    const baseHeading = Math.atan2(targetY - startY, targetX - startX);
    const baseSpeed = rand(species.speedMin, species.speedMax);
    const baseAlt = rand(92, 165); // High above players/nets, keeping bird + shadow linked on clay
    const baseTurn = rand(-0.028, 0.028);

    const fwdX = Math.cos(baseHeading);
    const fwdY = Math.sin(baseHeading);
    const sideX = -fwdY;
    const sideY = fwdX;

    for (let i = 0; i < count; i++) {
      // Organic loose trailing offset for pair/trio
      const trailBack = i === 0 ? 0 : i * rand(38, 68);
      const sideOffset = i === 0 ? 0 : (i % 2 === 1 ? 1 : -1) * rand(28, 56);
      const startInGlide = Math.random() < 0.38;

      birds.push({
        species,
        x: startX - fwdX * trailBack + sideX * sideOffset,
        y: startY - fwdY * trailBack + sideY * sideOffset,
        alt: clamp(baseAlt + rand(-14, 14), 82, 180),
        heading: baseHeading + rand(-0.04, 0.04),
        speed: baseSpeed * rand(0.95, 1.05),
        sizeScale: rand(0.92, 1.10),
        turnRate: baseTurn + rand(-0.008, 0.008),
        wanderPhase: rand(0, Math.PI * 2),
        wanderFreq: rand(0.35, 0.65),
        flapPhase: rand(0, Math.PI * 2),
        flapFreq: rand(species.flapFreqMin, species.flapFreqMax),
        mode: startInGlide ? 'glide' : 'flap',
        modeTimer: startInGlide
          ? rand(species.glideDur[0], species.glideDur[1])
          : rand(species.flapDur[0], species.flapDur[1]),
        glideBlend: startInGlide ? 1 : 0,
        age: 0,
      });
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
        // Rare cadence: 24â€“48 seconds between flybys so the scene stays calm and uncluttered
        birdSpawnCooldown = rand(24, 48);
      }
      return;
    }

    const despawnPad = 280;
    for (let i = birds.length - 1; i >= 0; i--) {
      const b = birds[i];
      b.age += dt;

      // Gentle breeze drift & subtle heading arc
      const wander = Math.sin(b.wanderPhase + b.age * b.wanderFreq) * 0.018;
      b.heading += (b.turnRate + wander) * dt;

      // Flap <-> Glide state machine
      b.modeTimer -= dt;
      if (b.modeTimer <= 0) {
        if (b.mode === 'flap') {
          b.mode = 'glide';
          b.modeTimer = rand(b.species.glideDur[0], b.species.glideDur[1]);
        } else {
          b.mode = 'flap';
          b.modeTimer = rand(b.species.flapDur[0], b.species.flapDur[1]);
        }
      }

      const targetGlide = b.mode === 'glide' ? 1 : 0;
      b.glideBlend = lerp(b.glideBlend, targetGlide, Math.min(1, dt * 6.5));

      if (b.glideBlend < 0.96) {
        b.flapPhase += dt * b.flapFreq * Math.PI * 2 * (1 - b.glideBlend * 0.55);
      }

      // Slight forward thrust pulse during active flapping vs steady glide
      const flapBoost = (1 - b.glideBlend) * (0.04 * Math.sin(b.flapPhase));
      const curSpeed = b.speed * (1 + flapBoost);
      b.x += Math.cos(b.heading) * curSpeed * dt;
      b.y += Math.sin(b.heading) * curSpeed * dt;

      // Despawn only once BOTH the bird and its projected shadow are cleanly off-screen
      const shX = b.x + SUN_X * b.alt * SHADOW_Z_SCALE;
      const shY = b.y + SUN_Y * b.alt * SHADOW_Z_SCALE;
      const birdOut =
        b.x < -despawnPad || b.x > refW + despawnPad || b.y < -despawnPad || b.y > refH + despawnPad;
      const shadowOut =
        shX < -despawnPad || shX > refW + despawnPad || shY < -despawnPad || shY > refH + despawnPad;

      if ((birdOut && shadowOut) || b.age > 24) {
        birds.splice(i, 1);
      }
    }
  }

  function getBirdWingKinematics(b) {
    const stroke = Math.sin(b.flapPhase);
    // Overhead foreshortening: wings narrow and sweep back on upstroke, reach wide on downstroke/glide
    const spanFactor = lerp(0.82 + stroke * 0.20, 1.0, b.glideBlend);
    const sweepBack = lerp(0.24 - stroke * 0.28, 0.30, b.glideBlend);
    const tipLag = lerp(-stroke * 0.22, 0.10, b.glideBlend);
    const bank = clamp(b.turnRate * 4.2, -0.14, 0.14);
    return { stroke, spanFactor, sweepBack, tipLag, bank };
  }

  function traceBirdPath(b, s, kin) {
    const sp = b.species;
    const halfSpan = sp.halfSpan * s * kin.spanFactor;
    const chord = sp.wingChord * s;
    const bodyLen = sp.bodyLen * s;
    const bodyW = sp.bodyWidth * s;
    const tailLen = sp.tailLen * s;
    const tailSpread = sp.tailSpread * s;

    ctx.beginPath();

    // Nose -> right wing leading edge -> wingtip -> trailing edge -> tail -> left wing -> nose
    const noseX = bodyLen * 0.56;
    const tailBaseX = -bodyLen * 0.42;

    const rSpan = halfSpan * (1 - kin.bank);
    const lSpan = halfSpan * (1 + kin.bank);
    const rSweep = rSpan * kin.sweepBack;
    const lSweep = lSpan * kin.sweepBack;
    const tipOffsetR = rSpan * kin.tipLag * 0.35;
    const tipOffsetL = lSpan * kin.tipLag * 0.35;

    // Right wing (positive Y in local space)
    ctx.moveTo(noseX, 0);
    ctx.quadraticCurveTo(bodyLen * 0.30, bodyW * 0.85, bodyLen * 0.16, bodyW * 0.92);
    ctx.bezierCurveTo(
      bodyLen * 0.22 - rSweep * 0.15,
      rSpan * 0.42,
      bodyLen * 0.08 - rSweep * 0.65,
      rSpan * 0.82,
      -rSweep - tipOffsetR,
      rSpan
    );
    // Wingtip & trailing edge returning to body
    ctx.bezierCurveTo(
      -rSweep - chord * 0.55 - tipOffsetR,
      rSpan * 0.82,
      -chord * 0.65 - rSweep * 0.35,
      rSpan * 0.42,
      tailBaseX + bodyLen * 0.16,
      bodyW * 0.66
    );

    // Tail (forked for swift, fanned for dove, rounded for crow)
    if (sp.tailStyle === 'forked') {
      ctx.lineTo(tailBaseX - tailLen, tailSpread);
      ctx.quadraticCurveTo(tailBaseX - tailLen * 0.45, tailSpread * 0.25, tailBaseX - tailLen * 0.38, 0);
      ctx.quadraticCurveTo(tailBaseX - tailLen * 0.45, -tailSpread * 0.25, tailBaseX - tailLen, -tailSpread);
    } else if (sp.tailStyle === 'fanned') {
      ctx.lineTo(tailBaseX - tailLen, tailSpread);
      ctx.quadraticCurveTo(tailBaseX - tailLen * 1.15, 0, tailBaseX - tailLen, -tailSpread);
    } else {
      ctx.quadraticCurveTo(tailBaseX - tailLen * 0.72, tailSpread * 0.9, tailBaseX - tailLen, tailSpread * 0.45);
      ctx.quadraticCurveTo(tailBaseX - tailLen * 1.12, 0, tailBaseX - tailLen, -tailSpread * 0.45);
      ctx.quadraticCurveTo(tailBaseX - tailLen * 0.72, -tailSpread * 0.9, tailBaseX + bodyLen * 0.16, -bodyW * 0.66);
    }

    if (sp.tailStyle !== 'rounded') {
      ctx.lineTo(tailBaseX + bodyLen * 0.16, -bodyW * 0.66);
    }

    // Left wing (negative Y in local space)
    ctx.bezierCurveTo(
      -chord * 0.65 - lSweep * 0.35,
      -lSpan * 0.42,
      -lSweep - chord * 0.55 - tipOffsetL,
      -lSpan * 0.82,
      -lSweep - tipOffsetL,
      -lSpan
    );
    ctx.bezierCurveTo(
      bodyLen * 0.08 - lSweep * 0.65,
      -lSpan * 0.82,
      bodyLen * 0.22 - lSweep * 0.15,
      -lSpan * 0.42,
      bodyLen * 0.16,
      -bodyW * 0.92
    );
    ctx.quadraticCurveTo(bodyLen * 0.30, -bodyW * 0.85, noseX, 0);
    ctx.closePath();
  }

  function drawBirdShadows(w, h) {
    if (birds.length === 0) return;
    const scale = w / 1600;

    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const kin = getBirdWingKinematics(b);
      const sx = (b.x + SUN_X * b.alt * SHADOW_Z_SCALE) * scale;
      const sy = (b.y + SUN_Y * b.alt * SHADOW_Z_SCALE) * scale;
      const shadowScale = b.sizeScale * (0.94 + b.alt * 0.0008) * scale;
      const blurPx = (1.7 + b.alt * 0.018) * scale;
      const shadowAlpha = clamp(0.27 - b.alt * 0.00075, 0.13, 0.24);

      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(b.heading);
      ctx.fillStyle = `rgba(20, 7, 2, ${shadowAlpha.toFixed(3)})`;
      traceBirdPath(b, shadowScale, kin);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawBirds(w, h) {
    if (birds.length === 0) return;
    const scale = w / 1600;

    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const sp = b.species;
      const kin = getBirdWingKinematics(b);
      const bx = b.x * scale;
      const by = b.y * scale;
      // Subtle perspective enlargement for higher-altitude birds closer to the overhead drone
      const persp = 1 + (b.alt - 95) * 0.0022;
      const s = b.sizeScale * persp * scale;

      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(b.heading);

      // Transform world sun-source direction (-SUN_DIR_X, -SUN_DIR_Y) into bird-local space
      const cosH = Math.cos(b.heading);
      const sinH = Math.sin(b.heading);
      const localSunX = -SUN_DIR_X * cosH - SUN_DIR_Y * sinH;
      const localSunY = SUN_DIR_X * sinH - SUN_DIR_Y * cosH;
      const gradR = sp.halfSpan * s * 0.95;

      const grad = ctx.createLinearGradient(
        localSunX * gradR,
        localSunY * gradR,
        -localSunX * gradR,
        -localSunY * gradR
      );
      grad.addColorStop(0, sp.lit);
      grad.addColorStop(0.52, sp.mid);
      grad.addColorStop(1, sp.dark);

      // 1. Main sculpted bird silhouette
      traceBirdPath(b, s, kin);
      ctx.fillStyle = grad;
      ctx.fill();

      // 2. Subtle inner wing covert highlight for wood-pigeon/dove species
      if (sp.accent) {
        const coverSpan = sp.halfSpan * s * kin.spanFactor * 0.56;
        const coverSweep = coverSpan * kin.sweepBack;
        ctx.strokeStyle = sp.accent;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = 1.6 * s;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sp.bodyLen * 0.06 * s, sp.bodyWidth * 0.75 * s);
        ctx.quadraticCurveTo(-coverSweep * 0.4, coverSpan * 0.55, -coverSweep, coverSpan);
        ctx.moveTo(sp.bodyLen * 0.06 * s, -sp.bodyWidth * 0.75 * s);
        ctx.quadraticCurveTo(-coverSweep * 0.4, -coverSpan * 0.55, -coverSweep, -coverSpan);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // 3. Sleek tapered upper back & sunlit crown highlight
      ctx.fillStyle = sp.lit;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.ellipse(
        sp.bodyLen * 0.08 * s + localSunX * 0.5 * s,
        localSunY * 0.5 * s,
        sp.bodyLen * 0.34 * s,
        sp.bodyWidth * 0.52 * s,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.globalAlpha = 1;

      // 4. Delicate golden-hour sunward rim catchlight (strictly on the sun-facing edge)
      ctx.save();
      traceBirdPath(b, s, kin);
      ctx.clip();
      ctx.translate(-localSunX * 0.85 * s, -localSunY * 0.85 * s);
      ctx.strokeStyle = sp.rim;
      ctx.lineWidth = Math.max(0.7, 0.9 * s);
      traceBirdPath(b, s, kin);
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }
  }

  // =========================================================================
  // LIFECYCLE & PUBLIC API
  // =========================================================================
  const sims = [createCourtSim(COURTS[0], 0), createCourtSim(COURTS[1], 1.7)];
  sims.forEach((sim) => {
    sim.footprints = [];
    // Most movement is behind the baselines; doubles also wears the volley areas.
    const zones = [-0.93, 0.93];
    if (sim.court.mode === 'doubles') zones.push(-0.36, 0.36);
    zones.forEach((v) => {
      const count = Math.abs(v) > 0.8 ? 38 : 14;
      for (let i = 0; i < count; i++) {
        sim.footprints.push({
          u: rand(-0.78, 0.78),
          v: v + rand(-0.12, 0.12),
          angle: (v < 0 ? Math.PI / 2 : -Math.PI / 2) + rand(-0.9, 0.9),
          opacity: rand(0.35, 0.75),
        });
      }
    });
  });
  let isVisible = true;
  // Keep the photographic court plate calm until someone explores it.
  let isHovered = false;
  let hasStageFocus = false;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const bookingEl = document.getElementById('court-booking');
  let rafId = null;
  let destroyed = false;
  let stageRect;
  let stageRectScrollX = 0;
  let stageRectScrollY = 0;
  let stageRectScale = 1;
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
  let cleaners = null;
  function createCleaners() { return sims.map((sim) => {
    const player = createPlayer({ side: -1, role: 'singles', u: 0, v: -0.6, preset: sim.players[0], speed: 0.2 });
    player.cleaning = true;
    player.strideBlend = 0.18;
    player.cleaningPathDistance = 0;
    player.matX = null;
    player.matY = null;
    player.matAngle = null;
    player.cleaningTrailRemainder = 0;
    player.cleaningTrail = [];
    return player;
  }); }
  // Each visit assigns one pattern to each court; switching courts keeps that assignment.
  const cleaningPatterns = Math.random() < 0.5 ? ['spiral', 'sweep'] : ['sweep', 'spiral'];

  const CLEANING_ROUTE_SAMPLES = 2048;
  function cleaningRoutePoint(pattern, t) {
    const a = t * Math.PI * 2;
    if (pattern === 'spiral') {
      // Radius grows to the outer sweep halfway around, then winds back to the start.
      const theta = t * Math.PI * 6;
      const radius = 0.12 + 0.56 * (0.5 - 0.5 * Math.cos(a));
      return { u: Math.cos(theta) * radius, v: -0.53 + Math.sin(theta) * radius * 0.48 };
    }
    return { u: 0.68 * Math.sin(a) + 0.07 * Math.sin(2 * a), v: -0.53 + 0.30 * Math.sin(a + 0.72) + 0.045 * Math.sin(3 * a + 0.72) };
  }
  function createCleaningRoute(pattern, court) {
    const points = Array.from({ length: CLEANING_ROUTE_SAMPLES + 1 }, (_, i) => cleaningRoutePoint(pattern, i / CLEANING_ROUTE_SAMPLES));
    const sx = (court.xRight - court.xLeft) * 0.5 * 1600;
    const sy = (court.yBottom - court.yTop) * 0.5 * 900;
    const lengths = [0];
    for (let i = 1; i < points.length; i++) {
      lengths.push(lengths[i - 1] + Math.hypot((points[i].u - points[i - 1].u) * sx, (points[i].v - points[i - 1].v) * sy));
    }
    return { points, lengths, total: lengths[lengths.length - 1] };
  }
  function cleaningRouteAt(route, distance) {
    const d = ((distance % route.total) + route.total) % route.total;
    let lo = 0, hi = route.lengths.length - 1;
    while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (route.lengths[mid] < d) lo = mid; else hi = mid; }
    const span = route.lengths[hi] - route.lengths[lo];
    const f = span ? (d - route.lengths[lo]) / span : 0;
    return { u: lerp(route.points[lo].u, route.points[hi].u, f), v: lerp(route.points[lo].v, route.points[hi].v, f) };
  }
  let cleaningRoutes = null;
  // Start beside each court and walk to the beginning of its cleaning loop once.
  let cleaningApproaches = null;
  function initializeCleaning() {
    if (cleaningCanvas) return;
    cleaningCanvas = document.createElement('canvas');
    cleaningCanvas.width = 1600;
    cleaningCanvas.height = 900;
    cleaningCtx = cleaningCanvas.getContext('2d');
    cleaners = createCleaners();
    cleaningRoutes = sims.map((sim, i) => createCleaningRoute(cleaningPatterns[i], sim.court));
    cleaningApproaches = cleaningRoutes.map((route, i) => {
    const end = route.points[0];
    const start = { u: i === 0 ? -1.18 : 1.18, v: end.v };
    const court = sims[i].court;
    const length = Math.abs(end.u - start.u) * (court.xRight - court.xLeft) * 0.5 * 1600;
    cleaners[i].facing = end.u > start.u ? 0 : Math.PI;
    return { start, end, length };
    });
    cleaners.forEach((cleaner, i) => {
      cleaner.footprints = createCleaningFootprints(sims[i].court);
      if (prefersReducedMotion) cleaner.footprints.forEach((mark) => { mark.opacity = mark.maxOpacity; });
    });
  }
  function cleaningPosition(route, approach, distance) {
    if (distance < approach.length) {
      const t = clamp(distance / approach.length, 0, 1);
      return { u: lerp(approach.start.u, approach.end.u, t), v: lerp(approach.start.v, approach.end.v, t) };
    }
    return cleaningRouteAt(route, distance - approach.length);
  }
  const CLEANING_SPEED = 31;
  // Rally wear: repeated lateral trips from a central baseline recovery position,
  // with a few shorter approaches toward the service line on each half.
  function createCleaningFootprints(court) {
    const marks = [];
    const addTrail = (fromU, fromV, toU, toV) => {
      const from = courtToNorm(court, fromU, fromV);
      const to = courtToNorm(court, toU, toV);
      const x1 = from.nx * 1600, y1 = from.ny * 900;
      const dx = to.nx * 1600 - x1, dy = to.ny * 900 - y1;
      const length = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const count = Math.max(2, Math.floor(length / 16));
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const offset = (i % 2 ? 1 : -1) * 4.5;
        marks.push({
          x: x1 + dx * t - Math.sin(angle) * offset,
          y: y1 + dy * t + Math.cos(angle) * offset,
          angle: angle + rand(-0.15, 0.15),
          opacity: 0,
          maxOpacity: rand(0.7, 1),
          appearIn: rand(2, 14),
        });
      }
    };
    [-1, 1].forEach((side) => {
      for (let i = 0; i < 9; i++) {
        const baseline = side * rand(0.86, 1.05);
        const center = rand(-0.2, 0.2);
        const wide = (i % 2 ? 1 : -1) * rand(0.38, 0.78);
        addTrail(center, baseline, wide, side * rand(0.79, 1.04));
      }
      for (let i = 0; i < 2; i++) {
        addTrail(rand(-0.3, 0.3), side * 0.88, rand(-0.48, 0.48), side * rand(0.35, 0.55));
      }
    });
    return marks;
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
  function onPointerEnter(event) { if (event.pointerType === 'mouse') { isHovered = true; startLoop(); } }
  function onPointerLeave(event) { if (event.type !== 'pointerleave' || event.pointerType === 'mouse') { isHovered = false; startLoop(); } }
  function onFocusIn() { hasStageFocus = true; startLoop(); }
  function onFocusOut(event) { if (!stageEl.contains(event.relatedTarget)) { hasStageFocus = false; startLoop(); } }
  function onVisibilityChange() {
    if (document.hidden && rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    else startLoop();
  }
  function onMotionChange(event) {
    prefersReducedMotion = event.matches;
    if (prefersReducedMotion && cleaners) cleaners.forEach((cleaner) => cleaner.footprints.forEach((mark) => { mark.opacity = mark.maxOpacity; }));
    startLoop();
  }
  if (stageEl) {
    stageEl.addEventListener('pointerenter', onPointerEnter);
    stageEl.addEventListener('pointerleave', onPointerLeave);
    stageEl.addEventListener('pointercancel', onPointerLeave);
    stageEl.addEventListener('focusin', onFocusIn);
    stageEl.addEventListener('focusout', onFocusOut);
  }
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
    spawnBird() {
      const rect = focusedMediaRect();
      const refH = rect.width > 0 ? (1600 * rect.height) / rect.width : 900;
      createBirdFlock(refH);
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
      // Only top players (side === -1) launch the ball into the screen.
      // Let the ball fly cleanly along its natural trajectory until it enters the top player's
      // strike window, then smoothly engage the bullet-time focus charge.
      if (sim.shot && sim.shot.receiver && sim.shot.receiver.side === -1) {
        const remaining = sim.shot.tFlight + sim.shot.tPost - sim.shot.elapsed;
        if (remaining <= CHARGE_TRIGGER_WINDOW) {
          sim.pendingLaunch = null;
          startPlayerCharge(sim, callbacks, null);
        } else {
          sim.pendingLaunch = createPendingLaunch(sim, callbacks);
        }
      } else {
        sim.pendingLaunch = createPendingLaunch(sim, callbacks);
      }
    },
    resetCourt(courtId) {
      activeCharge = null;
      activeLaunch = null;
      resetStageFocus();
      if (launchCanvas) {
        lctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      }
      sims.forEach((sim) => {
        sim.pendingLaunch = null;
        launchNextShot(sim, sim.lastHitter);
      });
      startLoop();
    },
    destroy() {
      destroyed = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      io?.disconnect();
      bookingObserver?.disconnect();
      previewResizeObserver?.disconnect();
      stageResizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('blur', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotionQuery.removeEventListener('change', onMotionChange);
      finePointer.removeEventListener('change', startLoop);
      stageEl?.removeEventListener('pointerenter', onPointerEnter);
      stageEl?.removeEventListener('pointerleave', onPointerLeave);
      stageEl?.removeEventListener('pointercancel', onPointerLeave);
      stageEl?.removeEventListener('focusin', onFocusIn);
      stageEl?.removeEventListener('focusout', onFocusOut);
      previewLayer?.remove();
    },
  };

  function focusedMediaRect() {
    const width = stageRect.width * (stageRectScale + focusZoom) / stageRectScale;
    const height = stageRect.height * (stageRectScale + focusZoom) / stageRectScale;
    return {
      width, height,
      left: stageRect.left + (stageRect.width - width) / 2 + focusShiftX * stageRect.width / stageRectScale / 100 - (window.scrollX - stageRectScrollX),
      top: stageRect.top + (stageRect.height - height) / 2 + focusShiftY * stageRect.height / stageRectScale / 100 - (window.scrollY - stageRectScrollY),
    };
  }

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const baseScale = window.matchMedia('(max-width: 768px)').matches ? 1.14 : 1.07;
    const currentScale = baseScale + focusZoom;
    const width = rect.width * baseScale / currentScale;
    const height = rect.height * baseScale / currentScale;
    stageRect = {
      width, height,
      left: rect.left - (width - rect.width) / 2 - focusShiftX * width / baseScale / 100,
      top: rect.top - (height - rect.height) / 2 - focusShiftY * height / baseScale / 100,
    };
    stageRectScale = baseScale;
    stageRectScrollX = window.scrollX;
    stageRectScrollY = window.scrollY;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    footprintCanvas.width = canvas.width;
    footprintCanvas.height = canvas.height;
    const mainCtx = ctx;
    ctx = footprintCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sims.forEach((sim) => sim.footprints.forEach((mark) => {
      const { nx, ny } = courtToNorm(sim.court, mark.u, mark.v);
      drawClayFootprint(nx * width, ny * height, mark.angle, width / 1600, mark.opacity);
    }));
    ctx = mainCtx;

    if (launchCanvas) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      launchCanvas.width = Math.max(1, Math.round(vw * dpr));
      launchCanvas.height = Math.max(1, Math.round(vh * dpr));
      lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

  function tick(now) {
    rafId = null;
    if (destroyed || document.hidden) return;
    const pendingSimPre = sims.find((s) => Boolean(s.pendingLaunch));
    const previewVisible = Boolean(previewEl && bookingEl && !bookingEl.hidden && previewSize.width);
    const mainVisible = isVisible && (!bookingEl || bookingEl.hidden || activeLaunch || activeCharge || pendingSimPre);
    const playing = !prefersReducedMotion && (isHovered || hasStageFocus || !finePointer.matches);
    if (!isVisible && !previewVisible && !activeLaunch && !activeCharge && !pendingSimPre) return;

    const dt = Math.max(0, Math.min(0.05, (now - lastTime) / 1000));
    lastTime = now;

    // Advance pending-launch timer & ramp dynamic speedup once per frame so both courts stay in sync
    if (pendingSimPre && !activeCharge && !activeLaunch) {
      const pending = pendingSimPre.pendingLaunch;
      pending.elapsed += dt;
      const ramp = smoothstep(0, 0.08, pending.elapsed);
      pending.currentSpeedup = lerp(1, pending.targetSpeedup, ramp);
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
            activeCharge.entrySpeedup
          )
        : pendingSimPre && !activeLaunch
          ? dt * pendingSimPre.pendingLaunch.currentSpeedup
          : dt;
      updateBirds(birdDt, w, h);
    }

    // Cast bird shadows onto the clay plane beneath players & balls
    if (mainVisible) drawBirdShadows(w, h);

    sims.forEach((sim) => {
      const hasActiveRally = Boolean(sim.pendingLaunch)
        || activeCharge?.courtId === sim.court.id
        || activeLaunch?.courtId === sim.court.id;
      if (!prefersReducedMotion && ((mainVisible && playing) || hasActiveRally)) {
        updateSim(sim, dt);
      }
      if (mainVisible) renderCourtSim(sim, w, h);
    });

    if (previewCtx && previewVisible) {
      initializeCleaning();
      const previewCourt = COURTS.find((court) => court.id === Number(previewEl.dataset.courtId));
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
        // Render a separate, quiet maintenance scene over the same photograph crop.
        cleaningCtx.clearRect(0, 0, 1600, 900);
        const mainCtx = ctx;
        ctx = cleaningCtx;
        // Both courts keep working in the same scene; the preview crop reveals
        // the neighboring cleaner only when they reach its edge.
        sims.forEach((sim, i) => {
        const court = sim.court;
        const cleaner = cleaners[i];
        const route = cleaningRoutes[i];
        const travel = cleaner.cleaningPathDistance;
        const approach = cleaningApproaches[i];
        const location = cleaningPosition(route, approach, travel);
        const ahead = cleaningPosition(route, approach, travel + 5);
        const behind = cleaningPosition(route, approach, Math.max(0, travel - 5));
        cleaner.u = location.u;
        cleaner.v = location.v;
        const point = courtToNorm(court, location.u, location.v);
        const nextPoint = courtToNorm(court, ahead.u, ahead.v);
        const prevPoint = courtToNorm(court, behind.u, behind.v);
        const px = point.nx * 1600;
        const py = point.ny * 900;
        const angle = Math.atan2((nextPoint.ny - point.ny) * 900, (nextPoint.nx - point.nx) * 1600);
        const backAngle = travel === 0 ? angle : Math.atan2((point.ny - prevPoint.ny) * 900, (point.nx - prevPoint.nx) * 1600);
        const smoothAngle = Math.atan2(Math.sin(angle) + Math.sin(backAngle), Math.cos(angle) + Math.cos(backAngle));
        const angleDelta = Math.atan2(Math.sin(smoothAngle - cleaner.facing), Math.cos(smoothAngle - cleaner.facing));
        cleaner.facing += angleDelta * (prefersReducedMotion ? 1 : (1 - Math.exp(-dt * 8)));
        cleaner.moveAngle = cleaner.facing;
        const traveledPx = prefersReducedMotion ? 0 : CLEANING_SPEED * dt;
        cleaner.cleaningPathDistance += traveledPx;
        cleaner.strideBlend = prefersReducedMotion ? 0 : 0.45;
        const strideLength = 8.4 * (cleaner.legScale || 1) * cleaner.strideBlend * PLAYER_SCALE;
        if (strideLength) cleaner.stepPhase += traveledPx * Math.PI / (2 * strideLength);
        const pose = computePlayerPose(cleaner, px, py, PLAYER_SCALE);
        const fx = Math.cos(cleaner.facing), fy = Math.sin(cleaner.facing);
        const hand = pose.projCam(pose.handDom);
        // The rope pulls the persistent mat only when taut, so it swings through turns.
        if (cleaner.matX === null) {
          cleaner.matX = hand.x - fx * 42;
          cleaner.matY = hand.y - fy * 42;
        }
        const ropeX = hand.x - cleaner.matX;
        const ropeY = hand.y - cleaner.matY;
        const ropeDistance = Math.hypot(ropeX, ropeY);
        if (ropeDistance > 42) {
          cleaner.matX += ropeX * (ropeDistance - 42) / ropeDistance;
          cleaner.matY += ropeY * (ropeDistance - 42) / ropeDistance;
        }
        const matX = cleaner.matX, matY = cleaner.matY;
        const matAngleTarget = Math.atan2(hand.y - matY, hand.x - matX) + Math.PI / 2;
        if (cleaner.matAngle === null) cleaner.matAngle = matAngleTarget;
        const matAngleDelta = Math.atan2(Math.sin(matAngleTarget - cleaner.matAngle), Math.cos(matAngleTarget - cleaner.matAngle));
        cleaner.matAngle += matAngleDelta * (prefersReducedMotion ? 1 : (1 - Math.exp(-dt * 8)));
        cleaner.footprints.forEach((mark) => {
          // Fresh rally wear fades in gradually and returns after the mat clears it.
          if (!prefersReducedMotion) {
            mark.appearIn -= dt;
            if (mark.appearIn <= 0) mark.opacity = Math.min(mark.maxOpacity, mark.opacity + dt * 0.12);
          }
          const dx = mark.x - matX, dy = mark.y - matY;
          const cos = Math.cos(cleaner.matAngle), sin = Math.sin(cleaner.matAngle);
          if (Math.abs(dx * cos + dy * sin) < 27 && Math.abs(-dx * sin + dy * cos) < 14) {
            mark.opacity = Math.max(0, mark.opacity - dt * 5);
            mark.appearIn = rand(12, 24);
          }
          if (mark.opacity > 0) drawClayFootprint(mark.x, mark.y, mark.angle, 1.35, mark.opacity);
        });
        cleaner.cleaningTrailRemainder += traveledPx;
        while (cleaner.cleaningTrailRemainder >= 8) {
          cleaner.cleaningTrailRemainder -= 8;
          cleaner.cleaningTrail.push({ x: matX, y: matY, angle: cleaner.matAngle, age: 0 });
        }
        if (cleaner.cleaningTrail.length > 48) cleaner.cleaningTrail.shift();
        cleaner.cleaningTrail.forEach((mark) => { mark.age += dt; });
        cleaner.cleaningTrail = cleaner.cleaningTrail.filter((mark) => mark.age < 6);
        cleaner.cleaningTrail.forEach((mark) => {
          const alpha = (1 - mark.age / 6) * 0.025;
          ctx.save(); ctx.translate(mark.x, mark.y); ctx.rotate(mark.angle);
          ctx.fillStyle = `rgba(112, 75, 48, ${alpha.toFixed(3)})`;
          ctx.fillRect(-24, -9, 48, 18);
          ctx.strokeStyle = `rgba(218, 164, 112, ${(alpha * 0.6).toFixed(3)})`; ctx.lineWidth = 0.7;
          for (let x = -21; x <= 21; x += 6) { ctx.beginPath(); ctx.moveTo(x, -8); ctx.lineTo(x + 2, 8); ctx.stroke(); }
          ctx.restore();
        });
        // Soft ground shadow trails the frame, offset in the afternoon sun direction.
        ctx.save(); ctx.translate(matX + SUN_X * 5, matY + SUN_Y * 5); ctx.rotate(cleaner.matAngle);
        ctx.fillStyle = 'rgba(27, 12, 6, .18)'; ctx.fillRect(-28, -12, 56, 26);
        ctx.fillStyle = 'rgba(27, 12, 6, .10)'; ctx.fillRect(-26, -10, 52, 22); ctx.restore();
        ctx.save();
        ctx.translate(matX, matY);
        ctx.rotate(cleaner.matAngle);
        ctx.fillStyle = 'rgba(37, 25, 19, .40)';
        ctx.fillRect(-27, -12, 54, 25);
        ctx.fillStyle = 'rgba(130, 113, 92, .96)';
        ctx.fillRect(-25, -11, 50, 22);
        ctx.strokeStyle = 'rgba(218, 204, 179, .78)';
        ctx.lineWidth = 0.8;
        for (let x = -22; x <= 22; x += 4) {
          ctx.beginPath(); ctx.moveTo(x, -10); ctx.lineTo(x + 1, 10); ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(68, 56, 44, .44)'; ctx.lineWidth = 0.55;
        for (let y = -8; y <= 8; y += 4) {
          ctx.beginPath(); ctx.moveTo(-24, y); ctx.lineTo(24, y); ctx.stroke();
        }
        // Rigid crossbar with capped ends and the short tow fitting at its center.
        ctx.strokeStyle = 'rgba(45, 34, 27, .92)'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(-25, 0); ctx.lineTo(25, 0); ctx.stroke();
        ctx.fillStyle = 'rgba(54, 42, 33, .92)';
        ctx.fillRect(-27, -2, 3, 4); ctx.fillRect(24, -2, 3, 4);
        ctx.strokeStyle = 'rgba(48, 37, 30, .68)'; ctx.lineWidth = 1.4; ctx.strokeRect(-25, -11, 50, 22);
        ctx.restore();
        ctx.strokeStyle = 'rgba(54, 41, 32, .9)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.moveTo(matX, matY);
        ctx.lineTo(hand.x, hand.y);
        ctx.stroke();
        drawPlayerShadow(cleaner, pose, PLAYER_SCALE);
        drawPlayerBody(cleaner, pose, PLAYER_SCALE);
        });
        ctx = mainCtx;
        // Match the second CSS background layer's 200% crop and position so
        // transparent player motion stays registered to the photographed court.
        // These values match the static background crop in .booking-court-card__image.
        const scaleX = 2;
        const positionX = previewCourt.id === 2 ? 0.841 : 0.162;
        const positionY = 0.1;
        const sw = cleaningCanvas.width / scaleX;
        const sh = sw * (previewRect.height / previewRect.width);
        const sx = (cleaningCanvas.width - sw) * positionX;
        const sy = (cleaningCanvas.height - sh) * positionY;
        previewCtx.drawImage(cleaningCanvas, sx, sy, sw, sh, 0, 0, previewRect.width, previewRect.height);
      }
    }

    // Draw overhead birds gliding high above the courts, players, nets, and balls
    if (mainVisible) drawBirds(w, h);

    const pendingSimPost = sims.find((s) => Boolean(s.pendingLaunch));

    // Render instant click lock-in, anime charge focus & sky-launching ball on full-viewport overlay canvas
    if (launchCanvas) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const needsLaunch = Boolean(activeCharge || activeLaunch || pendingSimPost);
      if (needsLaunch || launchWasDrawn) lctx.clearRect(0, 0, vw, vh);
      launchWasDrawn = needsLaunch;
      if (activeCharge) {
        renderChargeOverlay(vw, vh);
      } else if (activeLaunch) {
        updateAndRenderLaunch(dt, vw, vh);
      } else if (pendingSimPost) {
        renderPendingOverlay(pendingSimPost, vw, vh);
      }
    } else if (activeCharge) {
      renderChargeOverlay(w, h);
    } else if (activeLaunch) {
      updateAndRenderLaunch(dt, w, h);
    } else if (pendingSimPost) {
      renderPendingOverlay(pendingSimPost, w, h);
    }
    if ((mainVisible && playing) || (previewVisible && !prefersReducedMotion) || activeCharge || activeLaunch || pendingSimPost) rafId = requestAnimationFrame(tick);
  }

  startLoop();
})();

