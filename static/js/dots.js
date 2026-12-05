/**
 * BBU - Animated dot-matrix background
 * ---------------------------------------------------
 * Usage:  <canvas class="dots-canvas" data-dots aria-hidden="true"></canvas>
 *
 *  - staggered lattice of small round dots
 *  - organic clusters and voids driven by animated 3D value noise
 *  - dusty-rose dots with soft edge fade, no glow
 *  - dots drift away from the pointer and the field parallaxes with it
 *  - click drops a droplet: bright rings and a small outward splash
 *
 * Pauses automatically when the canvas scrolls out of view.
 */
(function () {
  'use strict';

  var canvases = document.querySelectorAll('canvas[data-dots]');
  if (!canvases.length) return;

  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var TAU = Math.PI * 2;

  function parseRgb(str, fallback) {
    var m = /(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(str || '');
    return m ? [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)] : fallback;
  }

  /* ---- 3D value noise ------------------------------------------------ */

  function hash3(x, y, z) {
    var h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  function fade(t) {
    return t * t * (3 - 2 * t);
  }

  function noise3(x, y, z) {
    var xi = Math.floor(x);
    var yi = Math.floor(y);
    var zi = Math.floor(z);
    var xf = x - xi;
    var yf = y - yi;
    var zf = z - zi;
    var u = fade(xf);
    var v = fade(yf);
    var w = fade(zf);

    var n000 = hash3(xi, yi, zi);
    var n100 = hash3(xi + 1, yi, zi);
    var n010 = hash3(xi, yi + 1, zi);
    var n110 = hash3(xi + 1, yi + 1, zi);
    var n001 = hash3(xi, yi, zi + 1);
    var n101 = hash3(xi + 1, yi, zi + 1);
    var n011 = hash3(xi, yi + 1, zi + 1);
    var n111 = hash3(xi + 1, yi + 1, zi + 1);

    var nx00 = n000 + (n100 - n000) * u;
    var nx10 = n010 + (n110 - n010) * u;
    var nx01 = n001 + (n101 - n001) * u;
    var nx11 = n011 + (n111 - n011) * u;

    var nxy0 = nx00 + (nx10 - nx00) * v;
    var nxy1 = nx01 + (nx11 - nx01) * v;

    return nxy0 + (nxy1 - nxy0) * w;
  }

  function fbm(x, y, z) {
    return noise3(x, y, z) * 0.58 +
           noise3(x * 2.03 + 5.2, y * 2.03 + 1.3, z * 1.7 + 9.1) * 0.30 +
           noise3(x * 4.07 + 17.7, y * 4.07 + 11.9, z * 2.3 + 3.7) * 0.12;
  }

  function smoothstep(a, b, x) {
    var t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  }

  Array.prototype.forEach.call(canvases, function (canvas) {
    var ctx = canvas.getContext('2d');
    if (!ctx) return;

    // palette comes from CSS --dot-rgb (dusty rose)
    var BASE = [201, 138, 146];
    try {
      BASE = parseRgb(getComputedStyle(canvas).getPropertyValue('--dot-rgb'), BASE);
    } catch (e) { /* default */ }
    var BASE_RGB = BASE[0] + ', ' + BASE[1] + ', ' + BASE[2];
    var dotsLight = document.body.classList.contains('light-mode');

    // theme changes ease the dot colour instead of snapping it
    var colorFrom = BASE.slice();
    var colorTo = BASE.slice();
    var colorStart = 0;
    var colorDuration = 0;

    function themeSpeedMs() {
      var raw = '';
      try { raw = getComputedStyle(document.documentElement).getPropertyValue('--theme-anim-speed'); } catch (e) {}
      var m = /([\d.]+)\s*(ms|s)/.exec(raw || '');
      if (!m) return 600;
      var value = parseFloat(m[1]);
      return m[2] === 's' ? value * 1000 : value;
    }

    function refreshDotsColor(now) {
      var light = document.body.classList.contains('light-mode');
      if (light !== dotsLight) {
        dotsLight = light;
        var next = BASE.slice();
        try { next = parseRgb(getComputedStyle(canvas).getPropertyValue('--dot-rgb'), next); } catch (e) {}
        colorFrom = BASE.slice();
        colorTo = next;
        colorStart = now;
        colorDuration = reduceMotion ? 0 : themeSpeedMs();
      }

      if (!colorDuration) {
        BASE = colorTo.slice();
      } else {
        var p = Math.min(1, Math.max(0, (now - colorStart) / colorDuration));
        var e = p * p * (3 - 2 * p);   // same smooth ease as the background
        BASE = [
          colorFrom[0] + (colorTo[0] - colorFrom[0]) * e,
          colorFrom[1] + (colorTo[1] - colorFrom[1]) * e,
          colorFrom[2] + (colorTo[2] - colorFrom[2]) * e
        ];
        if (p >= 1) colorDuration = 0;
      }
      BASE_RGB = Math.round(BASE[0]) + ', ' + Math.round(BASE[1]) + ', ' + Math.round(BASE[2]);
    }

    var SPACING = 21;           // horizontal gap between dots
    var STEP_Y = SPACING * 0.7;
    var RADIUS = 3;          // base dot radius

    var noiseScale = 0.04;   // recomputed per canvas so cluster size stays proportional
    var threshold = 0.32;      // recomputed per canvas for consistent coverage
    var thresholdOffset = 0;   // keeps coverage steady as the noise field drifts
    var EDGE = 0.008;           // soft fade at cluster edges
    var CORE = 0.4;           // how quickly dots reach full brightness
    var DRIFT_X = 0.03;       // slow sideways drift (noise units / second)
    var DRIFT_Y = -0.02;
    var MORPH = 0.2;          // speed the clusters morph

    var RIPPLE_SPEED = 0.4;    // how fast the reveal spreads outward (px/ms)
    var RIPPLE_LIFE = 3500;    // how long the wave lasts (ms)
    var RIPPLE_BAND = 80;      // wave thickness - wider reveals more dots at once
    var RIPPLE_DELAY = 0;    // spacing between the trailing rings
    var RIPPLE_PUSH = 0;       // dots shift outward as a ring passes
    var SPLASH_LIFE = 500;     // brief centre flash - kept soft
    var SPLASH_RADIUS = 54;
    var ALPHA_STEPS = 10;

    var POINTER_RADIUS = 0;   // how far the pointer pushes dots (px)
    var POINTER_PUSH = 500;      // max displacement right under the pointer (px)
    var PARALLAX_X = 0;        // whole-field shift as the pointer moves (px)
    var PARALLAX_Y = 0;
    var POINTER_GLOW_RADIUS = 150;  // how big the dot brush is (px)
    var POINTER_GLOW = 1;         // how bright the revealed dots are

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = 0;
    var h = 0;
    var dots = [];
    var ripples = [];
    var running = false;
    var born = 0;

    var pointer = { x: 0, y: 0, tx: 0, ty: 0, active: 0, target: 0 };
    var lastFrame = 0;

    function sampleField(nx, ny, nz) {
      var n = fbm(nx, ny, nz);
      var detail = noise3(nx * 5.7 + 13.1, ny * 5.7 + 4.7, nz * 1.9 + 8.3);
      return n * 0.90 + detail * 0.10;
    }

    function build() {
      var rect = canvas.getBoundingClientRect();
      w = Math.max(1, Math.round(rect.width));
      h = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      var cols = Math.ceil(w / SPACING) + 2;
      var rows = Math.ceil(h / STEP_Y) + 2;
      var ox = (w - (cols - 1) * SPACING) / 2;
      var oy = (h - (rows - 1) * STEP_Y) / 2;

      noiseScale = 4.8 / w;

      dots = [];
      for (var r = 0; r < rows; r++) {
        var shift = (r % 2) ? SPACING / 2 : 0;
        for (var c = 0; c < cols; c++) {
          var bx = ox + c * SPACING + shift;
          var by = oy + r * STEP_Y;
          if (bx < -SPACING || bx > w + SPACING) continue;
          dots.push({
            bx: bx,
            by: by,
            size: 0.88 + Math.random() * 0.24,
            jitter: 0.88 + Math.random() * 0.24
          });
        }
      }

      // pick a threshold that keeps roughly a fifth of the grid visible
      var samples = [];
      var sampleSum = 0;
      for (var s = 0; s < dots.length; s++) {
        var sv = sampleField(dots[s].bx * noiseScale, dots[s].by * noiseScale, 0);
        samples.push(sv);
        sampleSum += sv;
      }
      samples.sort(function (a, b) { return a - b; });
      threshold = samples[Math.floor(samples.length * 0.65)] || 0.4;
      thresholdOffset = threshold - sampleSum / dots.length;
    }

    function render(t, intro, now) {
      refreshDotsColor(now);
      ctx.clearRect(0, 0, w, h);

      for (var i = ripples.length - 1; i >= 0; i--) {
        if (now - ripples[i].t > RIPPLE_LIFE) ripples.splice(i, 1);
      }

      var buckets = [];
      for (var b = 0; b < ALPHA_STEPS; b++) buckets.push([]);

      var nx0 = t * DRIFT_X;
      var ny0 = t * DRIFT_Y;
      var nz = t * MORPH;
      var drawn = 0;
      var nSum = 0;

      // ease the pointer so the field glides instead of snapping
      // (frame-rate independent, so it still feels right on slow displays)
      var dt = lastFrame ? Math.min((now - lastFrame) / 1000, 0.5) : 0.016;
      lastFrame = now;
      var kx = 1 - Math.exp(-dt / 0.08);
      var ka = 1 - Math.exp(-dt / 0.20);
      pointer.x += (pointer.tx - pointer.x) * kx;
      pointer.y += (pointer.ty - pointer.y) * kx;
      pointer.active += (pointer.target - pointer.active) * ka;

      var parX = pointer.active ? (pointer.x / w - 0.5) * -PARALLAX_X * pointer.active : 0;
      var parY = pointer.active ? (pointer.y / h - 0.5) * -PARALLAX_Y * pointer.active : 0;

      for (var d = 0; d < dots.length; d++) {
        var dot = dots[d];
        var nx = dot.bx * noiseScale + nx0;
        var ny = dot.by * noiseScale + ny0;

        var n = sampleField(nx, ny, nz);
        nSum += n;

        // water-drop rings reveal dots even in normally empty areas
        var boost = 0;

        // gentle wobble so the dots themselves drift, not just the clusters
        var wob = 0.02;
        var wz = t * 0.20;
        var wx = (noise3(dot.bx * wob, dot.by * wob, wz) - 0.5) * 2.4;
        var wy = (noise3(dot.bx * wob + 31.7, dot.by * wob + 12.4, wz + 7.3) - 0.5) * 2.4;

        var x = dot.bx + parX + wx;
        var y = dot.by + parY + wy;

        // pointer push: nearby dots drift away and swirl slightly
        if (pointer.active > 0.01) {
          var pdx = x - pointer.x;
          var pdy = y - pointer.y;
          var dist2 = pdx * pdx + pdy * pdy;
          if (dist2 < POINTER_RADIUS * POINTER_RADIUS) {
            var dist = Math.sqrt(dist2);
            var falloff = 1 - dist / POINTER_RADIUS;
            var push = falloff * falloff * POINTER_PUSH * pointer.active;
            if (dist > 0.0001) {
              var ux = pdx / dist;
              var uy = pdy / dist;
              x += ux * push - uy * push * 0.25;
              y += uy * push + ux * push * 0.25;
            }
          }
                  // reveal dots under the pointer
        if (pointer.active > 0.01) {
          var gdx = dot.bx - pointer.x;
          var gdy = dot.by - pointer.y;
          var gd2 = gdx * gdx + gdy * gdy;
          if (gd2 < POINTER_GLOW_RADIUS * POINTER_GLOW_RADIUS) {
            var gf = 1 - Math.sqrt(gd2) / POINTER_GLOW_RADIUS;
            boost += gf * gf * POINTER_GLOW * pointer.active;
          }
        }
        }

        // water-drop rings: dots brighten and shift outward as each ring passes
        for (var k = 0; k < ripples.length; k++) {
          var rp = ripples[k];
          var age = now - rp.t;
          if (age < 0 || age > RIPPLE_LIFE) continue;

          var radius = age * RIPPLE_SPEED;
          var rdx = dot.bx - rp.x;
          var rdy = dot.by - rp.y;
          var rdist = Math.sqrt(rdx * rdx + rdy * rdy);
          var diff = Math.abs(rdist - radius);
          if (diff < RIPPLE_BAND) {
            var energy = (1 - diff / RIPPLE_BAND) * (1 - age / RIPPLE_LIFE) * rp.strength;
            boost += energy * 0.85; 
            if (rdist > 0.0001) {
              var wave = RIPPLE_PUSH * energy;
              x += (rdx / rdist) * wave;
              y += (rdy / rdist) * wave;
            }
          }

          // the initial impact: a brief bright splash right under the click
          if (rp.primary && age < SPLASH_LIFE && rdist < SPLASH_RADIUS) {
            var splash = (1 - rdist / SPLASH_RADIUS) * (1 - age / SPLASH_LIFE) * rp.strength;
            boost += splash * 0.5;
            if (rdist > 0.0001) {
              x += (rdx / rdist) * splash * 5;
              y += (rdy / rdist) * splash * 5;
            }
          }
        }

        var edge = smoothstep(threshold, threshold + EDGE, n);
        if (edge <= 0.004 && boost <= 0.02) continue;

        var core = smoothstep(threshold + 0.015, threshold + CORE, n);
        var alpha = (0.14 + edge * 0.55 + core * 0.22) * dot.jitter * intro + boost;
        if (alpha <= 0.02) continue;
        if (alpha > 0.98) alpha = 0.98;

        var rad = RADIUS * dot.size * (0.82 + core * 0.30);
        var q = Math.min(ALPHA_STEPS - 1, Math.floor(alpha * ALPHA_STEPS));
        buckets[q].push(x, y, rad);
        drawn++;
      }

      // keep density steady even as the noise field drifts/morphs
      threshold = nSum / dots.length + thresholdOffset;

      for (var bi = 0; bi < ALPHA_STEPS; bi++) {
        var list = buckets[bi];
        if (!list.length) continue;
        ctx.beginPath();
        for (var j = 0; j < list.length; j += 3) {
          var x = list[j];
          var y = list[j + 1];
          var rr = list[j + 2];
          ctx.moveTo(x + rr, y);
          ctx.arc(x, y, rr, 0, TAU);
        }
        ctx.fillStyle = 'rgba(' + BASE_RGB + ', ' + ((bi + 0.5) / ALPHA_STEPS).toFixed(3) + ')';
        ctx.fill();
      }

      canvas.__dotsDrawn = drawn;
    }

    function frame(now) {
      if (!running) return;
      if (!born) born = now;
      var elapsed = now - born;
      var t = elapsed / 1000;
      var intro = Math.min(1, elapsed / 900);
      render(t, intro, now);
      requestAnimationFrame(frame);
    }

    function drawStatic() {
      render(0, 1, performance.now());
    }

    function startLoop() {
      if (running || reduceMotion) return;
      running = true;
      requestAnimationFrame(frame);
    }

    function stopLoop() {
      running = false;
    }

    function localPoint(e) {
      var rect = canvas.getBoundingClientRect();
      var x = e.clientX - rect.left;
      var y = e.clientY - rect.top;
      if (x >= 0 && y >= 0 && x <= rect.width && y <= rect.height) {
        return { x: x, y: y };
      }
      return null;
    }

    function onMove(e) {
      if (e.pointerType && e.pointerType !== 'mouse' && e.pointerType !== 'pen') return;
      var p = localPoint(e);
      if (!p) {
        pointer.target = 0;
        return;
      }
      // start from the current spot so the field doesn't jump on re-entry
      if (pointer.target === 0 && pointer.active < 0.01) {
        pointer.x = pointer.tx = p.x;
        pointer.y = pointer.ty = p.y;
      }
      pointer.tx = p.x;
      pointer.ty = p.y;
      pointer.target = 1;
    }

    function deactivate() {
      pointer.target = 0;
    }

    function onDown(e) {
      var p = localPoint(e);
      if (!p) return;
      var now = performance.now();
      ripples.push({ x: p.x, y: p.y, t: now, strength: 1, primary: true });
      ripples.push({ x: p.x, y: p.y, t: now + RIPPLE_DELAY, strength: 0.6, primary: false });
      ripples.push({ x: p.x, y: p.y, t: now + 2 * RIPPLE_DELAY, strength: 0.4, primary: false });
      if (ripples.length > 15) ripples.splice(0, ripples.length - 15);
    }

    function onResize() {
      build();
      pointer.target = 0;
      if (reduceMotion) drawStatic();
    }

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('blur', deactivate);
    document.addEventListener('mouseleave', deactivate);

    build();

    if (reduceMotion) {
      drawStatic();
      return;
    }

    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) startLoop();
          else stopLoop();
        });
      }, { threshold: 0 }).observe(canvas);
    } else {
      startLoop();
    }
  });
})();
