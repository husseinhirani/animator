// The dodge game: a dot the player steers with the arrow keys (or WASD) while the
// revealed part of every path is a hazard. It hooks into the canvas frame
// (canvas.mjs setOverlay), so it shares the renderer's clock and draws over the
// animation: no extra animation loop.

import { setOverlay, setSpeed, resetClock, revealFraction } from "./canvas.mjs";

const RADIUS = 14; // the dot's radius, in world units
const SPEED = 380; // the dot's speed, in world units per second
const LIMIT = 500 - RADIUS; // the world runs from -500 to 500 on both axes
const GRACE = 10; // clock tenths of a second of invulnerability at the start

let active = false;
let name = ""; // the drawing being played: best scores are kept per drawing
let status = "playing"; // "playing", "lost", or "won"
let player = { x: 0, y: 0 };
let survived = 0; // the clock when the run ended, in tenths of a second
let lastTs = 0;
const keys = new Set();
const bests = new Map(); // drawing name -> { seconds, cleared }
let listening = false;

const MOVE_KEYS = {
  ArrowLeft: "left", a: "left", A: "left",
  ArrowRight: "right", d: "right", D: "right",
  ArrowUp: "up", w: "up", W: "up",
  ArrowDown: "down", s: "down", S: "down",
};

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
  } else if (event.key === "r" || event.key === "R") {
    begin();
    event.preventDefault();
  }
}

function onKeyUp(event) {
  const move = MOVE_KEYS[event.key];
  if (move) keys.delete(move);
}

function begin() {
  status = "playing";
  player = { x: 0, y: 0 };
  survived = 0;
  keys.clear();
  lastTs = performance.now();
  resetClock();
  setSpeed(1);
}

// Start (or restart) a run on the drawing called drawingName.
export function start(drawingName) {
  if (!listening) {
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", () => keys.clear());
    listening = true;
  }
  // Arrow keys have to reach the game, not a focused button, slider, or editor.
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
  setOverlay(null);
  setSpeed(rate);
}

// The shortest distance from (px, py) to the segment from (ax, ay) to (bx, by).
function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  let t = lengthSquared === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lengthSquared;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Whether the dot touches the part of path p that is drawn right now: the whole
// segments before the moving tip, and the partial segment the tip is on.
function touches(p, clock) {
  if (clock < p.start) return false;
  const pts = p.pts;
  const segs = pts.length / 2 - 1;
  if (segs < 1) return false;
  const f = revealFraction(p) * segs;
  const whole = Math.min(segs, Math.floor(f));
  const reach = RADIUS + p.thickness / 2;
  for (let i = 0; i < whole; i++) {
    if (distanceToSegment(player.x, player.y, pts[2 * i], pts[2 * i + 1], pts[2 * i + 2], pts[2 * i + 3]) < reach) {
      return true;
    }
  }
  const frac = f - whole;
  if (whole < segs && frac > 0) {
    const ax = pts[2 * whole];
    const ay = pts[2 * whole + 1];
    const bx = ax + (pts[2 * whole + 2] - ax) * frac;
    const by = ay + (pts[2 * whole + 3] - ay) * frac;
    return distanceToSegment(player.x, player.y, ax, ay, bx, by) < reach;
  }
  return false;
}

function movePlayer(dt) {
  let dx = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0);
  let dy = (keys.has("down") ? 1 : 0) - (keys.has("up") ? 1 : 0);
  if (dx !== 0 && dy !== 0) {
    dx *= Math.SQRT1_2;
    dy *= Math.SQRT1_2;
  }
  player.x = Math.max(-LIMIT, Math.min(LIMIT, player.x + dx * SPEED * dt));
  player.y = Math.max(-LIMIT, Math.min(LIMIT, player.y + dy * SPEED * dt));
}

function recordBest(seconds, cleared) {
  const best = bests.get(name);
  if (!best || (cleared && !best.cleared) || (cleared === best.cleared && seconds > best.seconds)) {
    bests.set(name, { seconds, cleared });
  }
}

// Called after every frame's paths are drawn, with the context in world units.
function overlay(ctx, clock, drawing) {
  const now = performance.now();
  const dt = Math.min((now - lastTs) / 1000, 0.1);
  lastTs = now;
  const empty = drawing.paths.length === 0;

  if (status === "playing" && !empty) {
    movePlayer(dt);
    if (clock >= GRACE && drawing.paths.some((p) => touches(p, clock))) {
      status = "lost";
      survived = clock;
      setSpeed(0); // freeze the animation on whatever hit the dot
      recordBest(survived / 10, false);
    } else if (clock >= drawing.endClock) {
      status = "won";
      survived = clock;
      recordBest(survived / 10, true);
    }
  }

  drawPlayer(ctx, clock);
  drawHud(ctx, clock, drawing, empty);
}

function drawPlayer(ctx, clock) {
  const blinking = status === "playing" && clock < GRACE && Math.floor(clock * 2) % 2 === 0;
  ctx.save();
  ctx.globalAlpha = blinking ? 0.45 : 1;
  ctx.beginPath();
  ctx.arc(player.x, player.y, RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = status === "lost" ? "#ff5c5c" : "#ffd166";
  ctx.shadowColor = status === "lost" ? "#ff5c5c" : "#ffd166";
  ctx.shadowBlur = 18;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.restore();
}

function drawHud(ctx, clock, drawing, empty) {
  const seconds = (status === "playing" ? clock : survived) / 10;
  const total = Number.isFinite(drawing.endClock) ? drawing.endClock / 10 : 0;
  const best = bests.get(name);
  ctx.save();
  ctx.textBaseline = "top";
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 26px monospace";
  ctx.textAlign = "left";
  ctx.fillText(`time ${seconds.toFixed(1)}s / ${total.toFixed(1)}s`, -480, -480);
  if (best) {
    ctx.fillStyle = "#b8a888";
    ctx.fillText(`best ${best.seconds.toFixed(1)}s${best.cleared ? " (cleared)" : ""}`, -480, -448);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 44px monospace";
  if (empty) {
    ctx.fillStyle = "#cfe3ff";
    ctx.fillText("Nothing to dodge: draw some paths", 0, -120);
  } else if (status === "lost") {
    ctx.fillStyle = "#ff5c5c";
    ctx.fillText(`Hit! You survived ${survived / 10}s`, 0, -120);
    ctx.font = "bold 26px monospace";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("press R to try again", 0, -75);
  } else if (status === "won") {
    ctx.fillStyle = "#8be28b";
    ctx.fillText("You survived the whole drawing!", 0, -120);
    ctx.font = "bold 26px monospace";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("press R to play again", 0, -75);
  }
  ctx.restore();
}
