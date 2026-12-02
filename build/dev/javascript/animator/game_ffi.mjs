// The dodge game: a dot the player steers with the arrow keys (or WASD) while the
// revealed part of every path is a hazard. It hooks into the canvas frame
// (canvas.mjs setOverlay), so it shares the renderer's clock and draws over the
// animation: no extra animation loop.
//
// On top of the drawing's own lines, a run has:
// - momentum: the dot accelerates and drifts instead of stopping dead;
// - a dash (Space) that bursts forward and passes through anything, on a cooldown;
// - hunters that warp in at the arena's edge and chase the dot. A hunter that
//   touches a revealed path is destroyed, so the trick is to lure them into lines;
// - a shrinking arena: the walls close in as the drawing progresses;
// - an animation that speeds up the longer you survive;
// - orbs to collect for points, with a combo that grows while you keep collecting
//   and resets when an orb expires or you are hit;
// - graze points for skimming close past a line without touching it;
// - lives, with a moment of invulnerability after each hit;
// - four difficulties (keys 1-4) that tune all of the above.

import { setOverlay, setSpeed, resetClock } from "./canvas.mjs";

const RADIUS = 14; // the dot's radius, in world units
const ACCEL = 2400; // world units per second squared while a key is held
const DRAG = 6; // velocity decays by e^(-DRAG * dt): top speed is ACCEL / DRAG
const DASH_SPEED = 1150;
const DASH_TIME = 0.18; // seconds a dash lasts (invulnerable throughout)
const GRACE = 1.2; // seconds of invulnerability at the start of a run
const HIT_INVULN = 1.6; // seconds of invulnerability after losing a life
const GRAZE = 24; // how close to a line (beyond touching) counts as a graze
const HUNTER_R = 11;
const HUNTER_WARN = 0.9; // seconds a hunter's warp-in marker shows before it moves
const ORB_R = 13;
const ORB_LIFE = 7; // seconds before an uncollected orb vanishes
const MAX_COMBO = 8;

const DIFFICULTIES = {
  1: { label: "EASY", lives: 3, rate: 0.8, ramp: 0, maxRate: 0.8, hunterEvery: 9, hunterSpeed: 120, maxHunters: 2, shrink: 0.15, dashCooldown: 1.5, mult: 0.5 },
  2: { label: "NORMAL", lives: 2, rate: 1, ramp: 0.015, maxRate: 1.8, hunterEvery: 6, hunterSpeed: 165, maxHunters: 4, shrink: 0.35, dashCooldown: 2, mult: 1 },
  3: { label: "HARD", lives: 1, rate: 1.2, ramp: 0.025, maxRate: 2.4, hunterEvery: 4, hunterSpeed: 205, maxHunters: 6, shrink: 0.5, dashCooldown: 2.5, mult: 2 },
  4: { label: "INSANE", lives: 1, rate: 1.5, ramp: 0.04, maxRate: 3.2, hunterEvery: 2.5, hunterSpeed: 245, maxHunters: 9, shrink: 0.6, dashCooldown: 3, mult: 4 },
};

let active = false;
let name = ""; // the drawing being played: best scores are kept per drawing
let level = 2; // the difficulty, a key of DIFFICULTIES
let status = "playing"; // "playing", "paused", "lost", or "won"
let lastTs = 0;
const keys = new Set();
let listening = false;
let run = null; // everything about the current run, see newRun

const MOVE_KEYS = {
  ArrowLeft: "left", a: "left", A: "left",
  ArrowRight: "right", d: "right", D: "right",
  ArrowUp: "up", w: "up", W: "up",
  ArrowDown: "down", s: "down", S: "down",
};

function newRun() {
  const diff = DIFFICULTIES[level];
  return {
    t: 0, // real seconds since the run began (not the drawing's clock)
    x: 0, y: 0, vx: 0, vy: 0,
    lives: diff.lives,
    invulnUntil: GRACE,
    dashUntil: -1,
    dashReadyAt: 0,
    rate: diff.rate,
    half: 500, // the arena runs from -half to half on both axes
    hunters: [], // { x, y, vx, vy, armedAt }
    nextHunterAt: 3,
    orb: null, // { x, y, expires }
    nextOrbAt: 2,
    combo: 1,
    orbPoints: 0,
    grazePoints: 0,
    hunterPoints: 0,
    grazing: false,
    particles: [], // { x, y, vx, vy, life, max, color }
    texts: [], // { x, y, text, life, color }
    shakeUntil: 0,
    final: 0, // the score, fixed once the run ends
    newBest: false,
  };
}

function inEditor(event) {
  const target = event.target;
  return target instanceof Element && target.closest(".cm-editor") !== null;
}

function onKeyDown(event) {
  if (!active || inEditor(event)) return;
  const move = MOVE_KEYS[event.key];
  if (move) {
    keys.add(move);
    event.preventDefault();
  } else if (event.key === " ") {
    keys.add("dash");
    event.preventDefault();
  } else if (event.key === "r" || event.key === "R") {
    begin();
    event.preventDefault();
  } else if (event.key === "p" || event.key === "P" || event.key === "Escape") {
    togglePause();
    event.preventDefault();
  } else if (DIFFICULTIES[event.key]) {
    level = Number(event.key);
    begin();
    event.preventDefault();
  }
}

function onKeyUp(event) {
  const move = MOVE_KEYS[event.key];
  if (move) keys.delete(move);
  if (event.key === " ") keys.delete("dash");
}

function togglePause() {
  if (status === "playing") {
    status = "paused";
    setSpeed(0);
  } else if (status === "paused") {
    status = "playing";
    setSpeed(run.rate);
  }
}

function begin() {
  status = "playing";
  run = newRun();
  keys.clear();
  lastTs = performance.now();
  shake(0);
  resetClock();
  setSpeed(run.rate);
}

// Start (or restart) a run on the drawing called drawingName.
export function start(drawingName) {
  if (!listening) {
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", () => {
      keys.clear();
      if (active && status === "playing") togglePause();
    });
    listening = true;
  }
  // Arrow keys and Space have to reach the game, not a focused button, slider,
  // or editor.
  if (document.activeElement && document.activeElement.blur) {
    document.activeElement.blur();
  }
  active = true;
  name = drawingName;
  setOverlay(overlay);
  begin();
}

// Leave the game and put the animation back at the given speed.
export function stop(rate) {
  active = false;
  keys.clear();
  shake(0);
  setOverlay(null);
  setSpeed(rate);
}

// ---------------------------------------------------------------- geometry

// The shortest distance from (px, py) to the segment from (ax, ay) to (bx, by).
function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  let t = lengthSquared === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// How much of a path is revealed at clock, in [0, 1] (the same rule the
// renderer uses).
function reveal(p, clock) {
  const duration = p.end - p.start;
  if (duration <= 0) return clock >= p.start ? 1 : 0;
  const u = (clock - p.start) / duration;
  return u < 0 ? 0 : u > 1 ? 1 : u;
}

// The distance from (x, y) to the nearest edge of any line drawn so far: the
// whole segments before each moving tip and the partial segment each tip is on,
// less half the line's thickness. Infinity if nothing is drawn yet.
function clearance(x, y, clock, paths) {
  let best = Infinity;
  for (const p of paths) {
    if (clock < p.start) continue;
    const pts = p.pts;
    const segs = pts.length / 2 - 1;
    if (segs < 1) continue;
    const f = reveal(p, clock) * segs;
    const whole = Math.min(segs, Math.floor(f));
    const half = p.thickness / 2;
    for (let i = 0; i < whole; i++) {
      const d = distanceToSegment(x, y, pts[2 * i], pts[2 * i + 1], pts[2 * i + 2], pts[2 * i + 3]) - half;
      if (d < best) best = d;
    }
    const frac = f - whole;
    if (whole < segs && frac > 0) {
      const ax = pts[2 * whole];
      const ay = pts[2 * whole + 1];
      const bx = ax + (pts[2 * whole + 2] - ax) * frac;
      const by = ay + (pts[2 * whole + 3] - ay) * frac;
      const d = distanceToSegment(x, y, ax, ay, bx, by) - half;
      if (d < best) best = d;
    }
  }
  return best;
}

function clampToArena(obj, r) {
  const lim = run.half - r;
  if (obj.x < -lim) { obj.x = -lim; obj.vx = Math.max(0, obj.vx); }
  if (obj.x > lim) { obj.x = lim; obj.vx = Math.min(0, obj.vx); }
  if (obj.y < -lim) { obj.y = -lim; obj.vy = Math.max(0, obj.vy); }
  if (obj.y > lim) { obj.y = lim; obj.vy = Math.min(0, obj.vy); }
}

// ---------------------------------------------------------------- effects

function burst(x, y, color, count, speed) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const s = speed * (0.3 + Math.random() * 0.7);
    const life = 0.4 + Math.random() * 0.4;
    run.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, color });
  }
}

function floatText(x, y, text, color) {
  run.texts.push({ x, y, text, life: 1, color });
}

// Shake the canvas element for the given number of seconds (0 stops it).
function shake(seconds) {
  if (run) run.shakeUntil = run.t + seconds;
  if (seconds === 0) {
    const el = document.getElementById("animation-canvas");
    if (el) el.style.transform = "";
  }
}

function updateShake() {
  const el = document.getElementById("animation-canvas");
  if (!el) return;
  if (run.t < run.shakeUntil) {
    const k = 7 * (run.shakeUntil - run.t);
    el.style.transform = `translate(${(Math.random() - 0.5) * k * 2}px, ${(Math.random() - 0.5) * k * 2}px)`;
  } else if (el.style.transform) {
    el.style.transform = "";
  }
}

// ---------------------------------------------------------------- the run

function invulnerable() {
  return run.t < run.invulnUntil || run.t < run.dashUntil;
}

function movePlayer(dt) {
  if (run.t < run.dashUntil) {
    run.x += run.vx * dt;
    run.y += run.vy * dt;
    if (Math.random() < 0.8) burst(run.x, run.y, "#ffd166", 1, 60);
    clampToArena(run, RADIUS);
    return;
  }
  let dx = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0);
  let dy = (keys.has("down") ? 1 : 0) - (keys.has("up") ? 1 : 0);
  if (dx !== 0 && dy !== 0) {
    dx *= Math.SQRT1_2;
    dy *= Math.SQRT1_2;
  }
  if (keys.has("dash") && run.t >= run.dashReadyAt) {
    // Dash the way the keys point, or the way the dot is drifting.
    let ux = dx;
    let uy = dy;
    if (ux === 0 && uy === 0) {
      const s = Math.hypot(run.vx, run.vy);
      if (s > 1) { ux = run.vx / s; uy = run.vy / s; }
    }
    if (ux !== 0 || uy !== 0) {
      run.vx = ux * DASH_SPEED;
      run.vy = uy * DASH_SPEED;
      run.dashUntil = run.t + DASH_TIME;
      run.dashReadyAt = run.t + DIFFICULTIES[level].dashCooldown;
      keys.delete("dash"); // one dash per press
      return;
    }
  }
  run.vx += dx * ACCEL * dt;
  run.vy += dy * ACCEL * dt;
  const decay = Math.exp(-DRAG * dt);
  run.vx *= decay;
  run.vy *= decay;
  run.x += run.vx * dt;
  run.y += run.vy * dt;
  clampToArena(run, RADIUS);
}

function spawnHunter() {
  const diff = DIFFICULTIES[level];
  if (run.hunters.length >= diff.maxHunters) return;
  // Pick an edge point, preferring ones far from the dot.
  let best = null;
  for (let i = 0; i < 6; i++) {
    const along = (Math.random() * 2 - 1) * (run.half - 30);
    const edge = run.half - 25;
    const side = Math.floor(Math.random() * 4);
    const x = side === 0 ? -edge : side === 1 ? edge : along;
    const y = side === 2 ? -edge : side === 3 ? edge : along;
    const d = Math.hypot(x - run.x, y - run.y);
    if (!best || d > best.d) best = { x, y, d };
  }
  run.hunters.push({ x: best.x, y: best.y, vx: 0, vy: 0, armedAt: run.t + HUNTER_WARN });
}

function updateHunters(dt, clock, paths) {
  const diff = DIFFICULTIES[level];
  // Hunters get a little faster as the run goes on.
  const speed = diff.hunterSpeed * (1 + Math.min(0.5, run.t / 120));
  const kept = [];
  for (const h of run.hunters) {
    if (run.t < h.armedAt) {
      kept.push(h);
      continue;
    }
    const dx = run.x - h.x;
    const dy = run.y - h.y;
    const d = Math.hypot(dx, dy) || 1;
    const steer = Math.min(1, 2.2 * dt);
    h.vx += ((dx / d) * speed - h.vx) * steer;
    h.vy += ((dy / d) * speed - h.vy) * steer;
    h.x += h.vx * dt;
    h.y += h.vy * dt;
    clampToArena(h, HUNTER_R);
    if (clearance(h.x, h.y, clock, paths) < HUNTER_R) {
      // Lured into a line: destroyed.
      const points = 50 * run.combo;
      run.hunterPoints += points;
      burst(h.x, h.y, "#c77dff", 18, 260);
      floatText(h.x, h.y, `+${points}`, "#c77dff");
      continue;
    }
    if (Math.hypot(h.x - run.x, h.y - run.y) < RADIUS + HUNTER_R && !invulnerable()) {
      burst(h.x, h.y, "#c77dff", 12, 200);
      loseLife(clock, "a hunter");
      continue; // the hunter that hit you is spent
    }
    kept.push(h);
  }
  run.hunters = kept;
}

function placeOrb(clock, paths) {
  let best = null;
  const span = run.half * 0.85;
  for (let i = 0; i < 40; i++) {
    const x = (Math.random() * 2 - 1) * span;
    const y = (Math.random() * 2 - 1) * span;
    const fromPlayer = Math.hypot(x - run.x, y - run.y);
    if (fromPlayer < 160) continue;
    const c = Math.min(clearance(x, y, clock, paths), 400);
    if (!best || c > best.c) best = { x, y, c };
    if (c > 90) break;
  }
  if (best) run.orb = { x: best.x, y: best.y, expires: run.t + ORB_LIFE };
}

function updateOrb(clock, paths) {
  if (!run.orb) {
    if (run.t >= run.nextOrbAt) placeOrb(clock, paths);
    return;
  }
  const o = run.orb;
  if (Math.hypot(o.x - run.x, o.y - run.y) < RADIUS + ORB_R) {
    const points = 100 * run.combo;
    run.orbPoints += points;
    floatText(o.x, o.y, `+${points}${run.combo > 1 ? ` x${run.combo}` : ""}`, "#4cc9f0");
    burst(o.x, o.y, "#4cc9f0", 14, 220);
    run.combo = Math.min(MAX_COMBO, run.combo + 1);
    run.orb = null;
    run.nextOrbAt = run.t + 1.2;
  } else if (run.t >= o.expires || Math.abs(o.x) > run.half - ORB_R || Math.abs(o.y) > run.half - ORB_R) {
    // Missed it (or the wall swallowed it): the combo is lost.
    if (run.combo > 1) floatText(o.x, o.y, "combo lost", "#ff8fa3");
    run.combo = 1;
    run.orb = null;
    run.nextOrbAt = run.t + 1.5;
  }
}

function loseLife(clock, cause) {
  run.lives -= 1;
  run.combo = 1;
  burst(run.x, run.y, "#ff5c5c", 30, 320);
  shake(0.45);
  if (run.lives <= 0) {
    endRun(false, cause);
    return;
  }
  floatText(run.x, run.y - 30, "-1 life", "#ff5c5c");
  run.invulnUntil = run.t + HIT_INVULN;
  // Mercy: hunters right next to you are knocked back to their warp-in.
  for (const h of run.hunters) {
    if (Math.hypot(h.x - run.x, h.y - run.y) < 160) h.armedAt = run.t + HUNTER_WARN;
  }
}

function score(won) {
  const base = run.t * 10 + run.orbPoints + run.grazePoints + run.hunterPoints;
  const bonus = won ? 500 + 250 * run.lives : 0;
  return Math.round((base + bonus) * DIFFICULTIES[level].mult);
}

function endRun(won, cause) {
  status = won ? "won" : "lost";
  run.cause = cause;
  run.final = score(won);
  if (!won) setSpeed(0); // freeze the animation on whatever hit the dot
  run.newBest = recordBest(run.final, won);
}

// Best scores, kept per drawing and difficulty, across page loads when possible.
const STORAGE_KEY = "animator-dodge-bests";
let bests = loadBests();

function loadBests() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
}

function bestKey() {
  return `${name}|${level}`;
}

function recordBest(points, cleared) {
  const best = bests[bestKey()];
  if (best && best.score >= points) return false;
  bests[bestKey()] = { score: points, seconds: run.t, cleared: cleared || (best ? best.cleared : false) };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(bests));
  } catch {
    // Storage unavailable: the best still lasts for this session.
  }
  return true;
}

function updateEffects(dt) {
  for (const p of run.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
    p.life -= dt;
  }
  run.particles = run.particles.filter((p) => p.life > 0);
  for (const t of run.texts) {
    t.y -= 50 * dt;
    t.life -= dt;
  }
  run.texts = run.texts.filter((t) => t.life > 0);
}

// Called after every frame's paths are drawn, with the context in world units.
function overlay(ctx, clock, drawing) {
  const now = performance.now();
  const dt = Math.min((now - lastTs) / 1000, 0.1);
  lastTs = now;
  const paths = drawing.paths;
  const empty = paths.length === 0;

  if (status === "playing" && !empty) {
    const diff = DIFFICULTIES[level];
    run.t += dt;
    // The animation speeds up the longer you last.
    run.rate = Math.min(diff.maxRate, diff.rate + diff.ramp * run.t);
    setSpeed(run.rate);
    // The walls close in as the drawing progresses.
    const progress = Math.min(1, clock / drawing.endClock);
    run.half = 500 * (1 - diff.shrink * progress);

    movePlayer(dt);
    if (run.t >= run.nextHunterAt) {
      spawnHunter();
      run.nextHunterAt = run.t + diff.hunterEvery * (0.75 + Math.random() * 0.5);
    }
    updateHunters(dt, clock, paths);
    if (status === "playing") {
      const c = clearance(run.x, run.y, clock, paths);
      if (c < RADIUS && !invulnerable()) {
        loseLife(clock, "a line");
      } else if (c < RADIUS + GRAZE && !invulnerable()) {
        run.grazing = true;
        run.grazePoints += 60 * dt * run.combo;
        if (Math.random() < 0.3) burst(run.x, run.y, "#ffffff", 1, 120);
      } else {
        run.grazing = false;
      }
    }
    if (status === "playing") {
      updateOrb(clock, paths);
      if (clock >= drawing.endClock) {
        endRun(true, null);
        burst(run.x, run.y, "#8be28b", 40, 360);
      }
    }
  }
  if (status !== "paused") updateEffects(dt);
  updateShake();

  if (!empty) {
    drawArena(ctx);
    drawOrb(ctx);
    drawHunters(ctx);
    drawParticles(ctx);
    if (status !== "lost" || Math.floor(now / 150) % 2 === 0) drawPlayer(ctx);
    drawTexts(ctx);
  }
  drawHud(ctx, clock, drawing, empty);
}

// ---------------------------------------------------------------- drawing

function drawArena(ctx) {
  if (run.half >= 499.5) return;
  const h = run.half;
  ctx.save();
  ctx.beginPath();
  ctx.rect(-500, -500, 1000, 1000);
  ctx.rect(-h, -h, 2 * h, 2 * h);
  ctx.fillStyle = "rgba(255, 60, 60, 0.16)";
  ctx.fill("evenodd");
  ctx.setLineDash([18, 12]);
  ctx.lineDashOffset = -performance.now() / 30;
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(255, 92, 92, 0.85)";
  ctx.strokeRect(-h, -h, 2 * h, 2 * h);
  ctx.restore();
}

function drawPlayer(ctx) {
  const blinking = status === "playing" && run.t < run.invulnUntil && Math.floor(run.t * 8) % 2 === 0;
  const dashing = run.t < run.dashUntil;
  const color = status === "lost" ? "#ff5c5c" : dashing ? "#ffffff" : "#ffd166";
  ctx.save();
  if (run.grazing && status === "playing") {
    ctx.beginPath();
    ctx.arc(run.x, run.y, RADIUS + GRAZE * (0.6 + 0.4 * Math.sin(run.t * 30)), 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.globalAlpha = blinking ? 0.35 : 1;
  ctx.beginPath();
  ctx.arc(run.x, run.y, RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = dashing ? 30 : 18;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.restore();
}

function drawHunters(ctx) {
  ctx.save();
  for (const h of run.hunters) {
    if (run.t < h.armedAt) {
      // Warp-in marker: a shrinking ring.
      const k = (h.armedAt - run.t) / HUNTER_WARN;
      ctx.beginPath();
      ctx.arc(h.x, h.y, HUNTER_R + 30 * k, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(199, 125, 255, ${0.4 + 0.6 * (1 - k)})`;
      ctx.lineWidth = 3;
      ctx.stroke();
      continue;
    }
    const a = Math.atan2(h.vy, h.vx);
    ctx.beginPath();
    ctx.moveTo(h.x + Math.cos(a) * HUNTER_R * 1.5, h.y + Math.sin(a) * HUNTER_R * 1.5);
    ctx.lineTo(h.x + Math.cos(a + 2.4) * HUNTER_R, h.y + Math.sin(a + 2.4) * HUNTER_R);
    ctx.lineTo(h.x + Math.cos(a - 2.4) * HUNTER_R, h.y + Math.sin(a - 2.4) * HUNTER_R);
    ctx.closePath();
    ctx.fillStyle = "#c77dff";
    ctx.shadowColor = "#c77dff";
    ctx.shadowBlur = 14;
    ctx.fill();
  }
  ctx.restore();
}

function drawOrb(ctx) {
  const o = run.orb;
  if (!o) return;
  const left = o.expires - run.t;
  if (left < 2 && Math.floor(left * 8) % 2 === 0) return; // blinks before expiring
  ctx.save();
  ctx.beginPath();
  ctx.arc(o.x, o.y, ORB_R * (1 + 0.12 * Math.sin(run.t * 6)), 0, Math.PI * 2);
  ctx.fillStyle = "#4cc9f0";
  ctx.shadowColor = "#4cc9f0";
  ctx.shadowBlur = 20;
  ctx.fill();
  // A ring that empties as the orb's time runs out.
  ctx.beginPath();
  ctx.arc(o.x, o.y, ORB_R + 8, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * left) / ORB_LIFE);
  ctx.strokeStyle = "rgba(76, 201, 240, 0.7)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

function drawParticles(ctx) {
  ctx.save();
  for (const p of run.particles) {
    ctx.globalAlpha = p.life / p.max;
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
  }
  ctx.restore();
}

function drawTexts(ctx) {
  ctx.save();
  ctx.font = "bold 24px monospace";
  ctx.textAlign = "center";
  for (const t of run.texts) {
    ctx.globalAlpha = Math.min(1, t.life * 2);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, t.x, t.y);
  }
  ctx.restore();
}

function drawHud(ctx, clock, drawing, empty) {
  const diff = DIFFICULTIES[level];
  const best = bests[bestKey()];
  const live = status === "playing" || status === "paused";
  const points = live ? score(false) : run.final;
  const progress = Number.isFinite(drawing.endClock) && drawing.endClock > 0 ? Math.min(1, clock / drawing.endClock) : 0;

  ctx.save();
  ctx.textBaseline = "top";
  ctx.font = "bold 26px monospace";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`score ${points}`, -480, -480);
  ctx.fillStyle = "#cfe3ff";
  ctx.fillText(`time ${run.t.toFixed(1)}s`, -480, -450);
  if (run.combo > 1) {
    ctx.fillStyle = "#4cc9f0";
    ctx.fillText(`combo x${run.combo}`, -480, -420);
  }
  if (best) {
    ctx.fillStyle = "#b8a888";
    ctx.font = "bold 20px monospace";
    ctx.fillText(`best ${best.score}${best.cleared ? " ✓" : ""}`, -480, run.combo > 1 ? -390 : -420);
  }

  ctx.textAlign = "right";
  ctx.font = "bold 26px monospace";
  ctx.fillStyle = "#ffd166";
  ctx.fillText(`${diff.label}  ${"♥".repeat(Math.max(0, run.lives))}${"♡".repeat(Math.max(0, diff.lives - run.lives))}`, 480, -480);
  ctx.font = "bold 20px monospace";
  ctx.fillStyle = "#cfe3ff";
  ctx.fillText(`speed x${run.rate.toFixed(2)}`, 480, -450);
  // Dash meter.
  const cd = diff.dashCooldown;
  const ready = Math.min(1, 1 - (run.dashReadyAt - run.t) / cd);
  ctx.fillText("dash", 380, -422);
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(390, -420, 90, 14);
  ctx.fillStyle = ready >= 1 ? "#8be28b" : "#ffd166";
  ctx.fillRect(390, -420, 90 * Math.max(0, ready), 14);

  // Progress through the drawing, along the bottom.
  ctx.fillStyle = "rgba(255,255,255,0.2)";
  ctx.fillRect(-480, 470, 960, 8);
  ctx.fillStyle = "#8be28b";
  ctx.fillRect(-480, 470, 960 * progress, 8);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 44px monospace";
  if (empty) {
    ctx.fillStyle = "#cfe3ff";
    ctx.fillText("Nothing to dodge: draw some paths", 0, -120);
  } else if (status === "paused") {
    ctx.fillStyle = "#ffffff";
    ctx.fillText("PAUSED", 0, -120);
    ctx.font = "bold 22px monospace";
    ctx.fillText("P to resume · 1-4 change difficulty", 0, -75);
  } else if (status === "lost") {
    ctx.fillStyle = "#ff5c5c";
    ctx.fillText(`Hit by ${run.cause}!`, 0, -140);
    ctx.font = "bold 30px monospace";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`score ${run.final}${run.newBest ? "  NEW BEST" : ""}`, 0, -95);
    ctx.font = "bold 22px monospace";
    ctx.fillText("R to retry · 1-4 change difficulty", 0, -55);
  } else if (status === "won") {
    ctx.fillStyle = "#8be28b";
    ctx.fillText("You survived the whole drawing!", 0, -140);
    ctx.font = "bold 30px monospace";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(`score ${run.final}${run.newBest ? "  NEW BEST" : ""}`, 0, -95);
    ctx.font = "bold 22px monospace";
    ctx.fillText("R to play again · 1-4 change difficulty", 0, -55);
  } else if (run.t < 2.5) {
    ctx.font = "bold 22px monospace";
    ctx.fillStyle = `rgba(255,255,255,${Math.min(1, 2.5 - run.t)})`;
    ctx.fillText("move: arrows/WASD · dash: Space · pause: P", 0, 120);
    ctx.fillText("lure purple hunters into lines · grab blue orbs", 0, 152);
  }
  ctx.restore();
}
