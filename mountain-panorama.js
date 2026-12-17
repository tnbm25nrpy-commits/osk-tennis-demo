(function (global) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var XLINK_NS = 'http://www.w3.org/1999/xlink';
  var SVG_ID = 'osk-panorama-svg';

  /* Timing constants (ms) */
  var DRAW_DURATION_MS = 5200;
  var HOLD_BEFORE_DISSOLVE_MS = 1800;
  var DISSOLVE_START_MS = DRAW_DURATION_MS + HOLD_BEFORE_DISSOLVE_MS; // 7000ms
  var DISSOLVE_DURATION_MS = 5000;
  var SUB_MAX_STAGGER_MS = 450;
  var REMOVE_INSTANCE_MS = DISSOLVE_START_MS + DISSOLVE_DURATION_MS + SUB_MAX_STAGGER_MS + 150; // 12600ms
  var NEXT_SPAWN_MS = DISSOLVE_START_MS + 1800; // 8800ms (~3.2s overlap with dissolving line)

  /* Initial already-drawn landscape fade-in timing (ms) */
  var INITIAL_REVEAL_MS = 2400;
  var INITIAL_HOLD_MS = 1600;
  var INITIAL_DISSOLVE_START_MS = INITIAL_REVEAL_MS + INITIAL_HOLD_MS; // 4000ms
  var INITIAL_NEXT_SPAWN_MS = INITIAL_DISSOLVE_START_MS + 1800; // 5800ms
  var INITIAL_REMOVE_MS = INITIAL_DISSOLVE_START_MS + DISSOLVE_DURATION_MS + SUB_MAX_STAGGER_MS + 150; // 9600ms

  /* 4 harmonious Alpine mountain landscapes in 0 0 1600 900 viewBox */
  var INITIAL_LANDSCAPE = {
    main: 'M 0,348 C 72,340 132,334 198,354 C 266,374 316,400 374,386 C 446,368 498,302 566,304 C 632,306 676,386 732,444 C 782,496 814,536 864,534 C 918,532 968,468 1034,432 C 1102,394 1152,358 1214,366 C 1278,374 1344,442 1416,482 C 1482,518 1542,534 1600,542',
    subs: [
      'M 48,418 C 162,408 268,434 366,440 C 452,445 508,364 574,362 C 642,360 698,448 762,494 C 804,524 838,546 878,552',
      'M 824,558 C 896,544 966,498 1038,478 C 1108,458 1164,412 1226,418 C 1292,424 1358,488 1428,524 C 1490,556 1548,574 1600,582',
      'M 104,478 C 258,494 396,522 528,536 C 658,550 762,588 884,594 C 1018,600 1126,556 1244,562 C 1368,568 1474,598 1574,616'
    ]
  };

  var LANDSCAPES = [
    INITIAL_LANDSCAPE,
    {
      /* Broad central Alpine summit */
      main: 'M 0,418 C 86,404 164,378 246,386 C 328,394 396,438 474,424 C 556,408 626,338 708,304 C 758,284 812,286 864,316 C 934,356 996,438 1076,478 C 1138,508 1196,506 1258,476 C 1326,442 1384,412 1452,426 C 1510,438 1558,474 1600,494',
      subs: [
        'M 36,474 C 154,458 262,444 378,468 C 478,488 564,442 652,386 C 724,340 788,342 856,374 C 928,408 996,478 1078,512',
        'M 946,488 C 1028,518 1112,538 1196,528 C 1274,518 1344,468 1424,472 C 1492,476 1548,512 1600,534',
        'M 92,524 C 244,536 392,554 548,546 C 698,538 824,562 968,582 C 1108,602 1248,584 1392,576 C 1474,572 1538,588 1586,602'
      ]
    },
    {
      /* Asymmetric eastern massif */
      main: 'M 0,382 C 74,398 148,432 228,458 C 308,484 376,512 454,504 C 534,496 602,442 684,418 C 762,396 828,412 902,374 C 966,342 1014,296 1078,302 C 1146,308 1194,364 1262,376 C 1326,388 1384,362 1448,388 C 1506,412 1554,456 1600,486',
      subs: [
        'M 42,446 C 146,472 248,514 358,536 C 446,554 528,532 612,486 C 692,442 776,454 862,434',
        'M 796,466 C 884,442 964,376 1052,366 C 1132,356 1196,418 1278,426 C 1354,434 1426,418 1498,454 C 1538,474 1572,498 1600,518',
        'M 118,512 C 266,544 402,586 546,582 C 694,578 826,536 968,524 C 1106,512 1238,546 1378,566 C 1464,578 1534,592 1584,606'
      ]
    },
    {
      /* Sweeping panoramic trio */
      main: 'M 0,432 C 88,412 164,368 248,354 C 318,342 378,348 442,392 C 504,434 552,490 618,492 C 686,494 742,386 818,334 C 868,300 924,312 974,364 C 1028,420 1068,504 1134,508 C 1198,512 1252,414 1322,368 C 1378,332 1438,348 1496,404 C 1536,442 1568,476 1600,502',
      subs: [
        'M 54,478 C 162,448 258,402 356,412 C 448,422 522,506 616,522 C 702,536 776,436 854,394',
        'M 786,438 C 864,396 926,396 992,456 C 1052,510 1102,542 1172,538 C 1244,534 1304,442 1378,426 C 1448,410 1524,478 1600,536',
        'M 84,536 C 234,518 378,538 526,568 C 668,596 798,566 936,558 C 1072,550 1202,592 1344,578 C 1446,568 1524,584 1586,604'
      ]
    }
  ];

  var svg = null;
  var sceneGroup = null;
  var isRunning = false;
  var currentIndex = 0;
  var timers = [];

  function prefersReducedMotion() {
    return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function trackTimer(fn, ms) {
    var id = global.setTimeout(function () {
      var idx = timers.indexOf(id);
      if (idx !== -1) timers.splice(idx, 1);
      fn();
    }, ms);
    timers.push(id);
    return id;
  }

  function clearAllTimers() {
    while (timers.length) {
      global.clearTimeout(timers.pop());
    }
  }

  function element(tag, attributes) {
    var node = global.document.createElementNS(SVG_NS, tag);
    Object.keys(attributes || {}).forEach(function (key) {
      if (key === 'xlink:href') {
        node.setAttributeNS(XLINK_NS, 'xlink:href', attributes[key]);
      } else {
        node.setAttribute(key, attributes[key]);
      }
    });
    return node;
  }

  function createUse(refId, className) {
    return element('use', {
      href: '#' + refId,
      'xlink:href': '#' + refId,
      class: className
    });
  }

  function buildInstance(landscapeIndex, isStaticMode) {
    var prefix = 'osk-mountain-' + landscapeIndex;
    var instance = element('g', {
      class: 'booking-mountain-instance' + (isStaticMode ? ' is-static-instance' : '')
    });

    /* Subtle ghost silhouette behind the active draw */
    var ghostGroup = element('g', { class: 'booking-mountain-ghost' });
    ghostGroup.appendChild(createUse(prefix + '-main', 'booking-mountain-ghost-main'));
    ghostGroup.appendChild(createUse(prefix + '-sub-1', 'booking-mountain-ghost-sub'));
    ghostGroup.appendChild(createUse(prefix + '-sub-2', 'booking-mountain-ghost-sub'));
    instance.appendChild(ghostGroup);

    /* Main and secondary ridge lines */
    var drawGroup = element('g', { class: 'booking-mountain-draw' });
    drawGroup.appendChild(createUse(prefix + '-main', 'booking-mountain-main-line'));
    drawGroup.appendChild(createUse(prefix + '-sub-1', 'booking-mountain-sub-line booking-mountain-sub-1'));
    drawGroup.appendChild(createUse(prefix + '-sub-2', 'booking-mountain-sub-line booking-mountain-sub-2'));
    drawGroup.appendChild(createUse(prefix + '-sub-3', 'booking-mountain-contour-line'));
    instance.appendChild(drawGroup);

    /* Warm-gold light trail gliding along the main ridge during draw */
    if (!isStaticMode) {
      instance.appendChild(createUse(prefix + '-main', 'booking-mountain-trail'));
    }

    return instance;
  }

  function clearScene() {
    if (!sceneGroup) return;
    while (sceneGroup.firstChild) {
      sceneGroup.removeChild(sceneGroup.firstChild);
    }
  }

  function spawnInitialCycle(index) {
    if (!isRunning || !sceneGroup) return;

    var instance = buildInstance(index, false);
    instance.classList.add('is-initial-reveal');
    sceneGroup.appendChild(instance);

    /* Begin dissolve with trail sweep after initial fade-in + hold */
    trackTimer(function () {
      if (!instance.parentNode) return;
      instance.classList.add('is-dissolving');
    }, INITIAL_DISSOLVE_START_MS);

    /* Spawn next landscape while initial one is dissolving */
    trackTimer(function () {
      if (!isRunning) return;
      currentIndex = (index + 1) % LANDSCAPES.length;
      spawnCycle(currentIndex);
    }, INITIAL_NEXT_SPAWN_MS);

    /* Clean up initial instance after dissolve finishes */
    trackTimer(function () {
      if (instance.parentNode) {
        instance.parentNode.removeChild(instance);
      }
    }, INITIAL_REMOVE_MS);
  }

  function spawnCycle(index) {
    if (!isRunning || !sceneGroup) return;

    var instance = buildInstance(index, false);
    sceneGroup.appendChild(instance);

    /* Trigger draw animation on next frame */
    if (global.requestAnimationFrame) {
      global.requestAnimationFrame(function () {
        if (instance.parentNode) {
          instance.classList.add('is-drawing');
        }
      });
    } else {
      instance.classList.add('is-drawing');
    }

    /* Begin earlier, slower dissolve */
    trackTimer(function () {
      if (!instance.parentNode) return;
      instance.classList.add('is-dissolving');
    }, DISSOLVE_START_MS);

    /* Spawn next landscape while current one is still dissolving */
    trackTimer(function () {
      if (!isRunning) return;
      currentIndex = (index + 1) % LANDSCAPES.length;
      spawnCycle(currentIndex);
    }, NEXT_SPAWN_MS);

    /* Clean up outgoing instance after dissolve finishes */
    trackTimer(function () {
      if (instance.parentNode) {
        instance.parentNode.removeChild(instance);
      }
    }, REMOVE_INSTANCE_MS);
  }

  function stop() {
    clearAllTimers();
    isRunning = false;
    clearScene();
  }

  function showStatic() {
    if (!svg) mount();
    if (!svg || !sceneGroup) return;
    clearAllTimers();
    isRunning = false;
    svg.classList.add('is-static');
    clearScene();
    sceneGroup.appendChild(buildInstance(0, true));
  }

  function playOnce(options) {
    if (!svg) mount();
    if (!svg || !sceneGroup) return;

    if (prefersReducedMotion()) {
      showStatic();
      return;
    }

    var delayMs = options && typeof options.delayMs === 'number' && options.delayMs > 0
      ? options.delayMs
      : 0;

    isRunning = true;
    clearAllTimers();
    svg.classList.remove('is-static');
    clearScene();
    currentIndex = 0;

    if (delayMs > 0) {
      trackTimer(function () {
        if (isRunning) spawnInitialCycle(currentIndex);
      }, delayMs);
    } else {
      spawnInitialCycle(currentIndex);
    }
  }

  function mount(container) {
    var target = container || global.document.getElementById('booking-mountain-bg');
    if (!target) return null;
    if (svg) return svg;
    svg = target.querySelector('#' + SVG_ID) || global.document.getElementById(SVG_ID);
    if (svg) {
      sceneGroup = svg.querySelector('.booking-mountain-scene');
      return svg;
    }

    svg = element('svg', {
      id: SVG_ID,
      class: 'booking-mountain-svg',
      viewBox: '0 0 1600 900',
      preserveAspectRatio: 'xMidYMid slice',
      focusable: 'false',
      'aria-hidden': 'true'
    });

    var defs = element('defs');

    /* Horizontal edge fade mask */
    var edgeGrad = element('linearGradient', { id: 'osk-edge-fade-grad' });
    [
      { offset: '0%', 'stop-color': '#000' },
      { offset: '7%', 'stop-color': '#fff' },
      { offset: '93%', 'stop-color': '#fff' },
      { offset: '100%', 'stop-color': '#000' }
    ].forEach(function (stopAttrs) {
      edgeGrad.appendChild(element('stop', stopAttrs));
    });
    var edgeMask = element('mask', { id: 'osk-edge-fade-mask' });
    edgeMask.appendChild(element('rect', { width: '1600', height: '900', fill: 'url(#osk-edge-fade-grad)' }));
    defs.appendChild(edgeGrad);
    defs.appendChild(edgeMask);

    /* Soft warm-gold glow filter for the light trail */
    var trailGlow = element('filter', {
      id: 'osk-trail-glow',
      x: '-10%',
      y: '-20%',
      width: '120%',
      height: '140%'
    });
    trailGlow.appendChild(element('feGaussianBlur', { stdDeviation: '3.2', result: 'blur' }));
    var merge = element('feMerge');
    merge.appendChild(element('feMergeNode', { in: 'blur' }));
    merge.appendChild(element('feMergeNode', { in: 'SourceGraphic' }));
    trailGlow.appendChild(merge);
    defs.appendChild(trailGlow);

    /* Pre-define all landscape paths once in <defs> with normalized pathLength="1000" */
    LANDSCAPES.forEach(function (landscape, idx) {
      var prefix = 'osk-mountain-' + idx;
      defs.appendChild(element('path', {
        id: prefix + '-main',
        d: landscape.main,
        pathLength: '1000'
      }));
      landscape.subs.forEach(function (subD, subIdx) {
        defs.appendChild(element('path', {
          id: prefix + '-sub-' + (subIdx + 1),
          d: subD,
          pathLength: '1000'
        }));
      });
    });

    svg.appendChild(defs);

    sceneGroup = element('g', {
      class: 'booking-mountain-scene',
      mask: 'url(#osk-edge-fade-mask)'
    });
    svg.appendChild(sceneGroup);
    target.insertBefore(svg, target.firstChild);

    if (prefersReducedMotion()) {
      showStatic();
    } else {
      var bookingEl = global.document.getElementById('court-booking');
      if (!bookingEl || !bookingEl.hidden) {
        playOnce();
      }
    }

    return svg;
  }

  function maybeAutoMount() {
    var bookingEl = global.document.getElementById('court-booking');
    if (bookingEl && bookingEl.hidden) return;
    mount();
  }

  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', maybeAutoMount, { once: true });
  } else {
    maybeAutoMount();
  }

  global.OSKMountainPanorama = {
    mount: mount,
    playOnce: playOnce,
    stop: stop,
    showStatic: showStatic
  };
})(window);
