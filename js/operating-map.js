/* The hero: draws the calciner's operating map, runs the swarm on it, and keeps the console in step. */
import { RANGE, clampPoint, createSwarm, score, simulate } from "./twin-model.js";

const $ = id => document.getElementById(id);
const still = matchMedia("(prefers-reduced-motion: reduce)");
const hero = $("top"), canvas = $("field"), screen = canvas.getContext("2d");
/* The map itself changes only with the priorities, so it is drawn once and copied under the moving parts. */
const base = document.createElement("canvas"), baseCtx = base.getContext("2d");
let ctx = screen, stale = true;
const plot = $("plot"), handle = $("handle"), apply = $("apply"), advice = $("advice");
const sliders = { production: $("wProduction"), quality: $("wQuality"), energy: $("wEnergy") };

const STEP_MS = 70;          // time between swarm iterations
const SETTLED = 0.02;        // swarm spread that counts as agreement
const LEVELS = 13;           // contour lines
const CELL = 6;              // px between field samples

const swarm = createSwarm(38);
let now = { t: 1040, f: 130 };
let target = readWeights(), weights = { ...target };   // drawn weights ease towards the target
let best = createSwarm().solve(target);
let searching = true, visible = true, frame = 0, lastStep = 0, glide = null;
let box = { x: 0, y: 0, w: 1, h: 1 }, view = { w: 1, h: 1 }, grid = null, colours = null;

function readWeights() {
    return Object.fromEntries(Object.entries(sliders).map(([k, el]) => [k, +el.value]));
}

/* ---------- Geometry ---------- */
const toX = t => box.x + (t - RANGE.t[0]) / (RANGE.t[1] - RANGE.t[0]) * box.w;
const toY = f => box.y + box.h - (f - RANGE.f[0]) / (RANGE.f[1] - RANGE.f[0]) * box.h;
const toT = x => RANGE.t[0] + (x - box.x) / box.w * (RANGE.t[1] - RANGE.t[0]);
const toF = y => RANGE.f[0] + (box.y + box.h - y) / box.h * (RANGE.f[1] - RANGE.f[0]);

const density = () => Math.min(devicePixelRatio || 1, 2);
function resize(c, context, scale) {
    const w = Math.round(view.w * scale), h = Math.round(view.h * scale);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    context.setTransform(scale, 0, 0, scale, 0, 0);
}

/* The three objectives don't depend on the weights, so sample them once per size and only re-mix per frame. */
function measure() {
    const h = hero.getBoundingClientRect(), p = plot.getBoundingClientRect();
    view = { w: h.width, h: h.height };
    box = { x: p.left - h.left, y: p.top - h.top, w: p.width, h: p.height };
    resize(canvas, screen, density());
    stale = true;

    const cols = Math.ceil(view.w / CELL) + 1, rows = Math.ceil(view.h / CELL) + 1;
    const pick = (production, quality, energy) => ({ production, quality, energy });
    const layer = w => {
        const out = new Float32Array(cols * rows);
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++)
            out[j * cols + i] = score(toT(i * CELL), Math.max(30, toF(j * CELL)), w);
        return out;
    };
    const heat = document.createElement("canvas");
    heat.width = cols; heat.height = rows;
    grid = {
        cols, rows, mix: new Float32Array(cols * rows), heat,
        production: layer(pick(1, 0, 0)), quality: layer(pick(0, 1, 0)), energy: layer(pick(0, 0, 1)),
    };
}

function readColours() {
    const css = getComputedStyle(document.documentElement);
    const get = name => css.getPropertyValue(name).trim();
    const hex = get("--hot");
    colours = {
        ink: get("--ink"), soft: get("--ink-2"), ground: get("--ground"), raised: get("--raised"), hot: hex,
        rgb: [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), contour: get("--contour"),
    };
}

/* ---------- Drawing ---------- */
function drawField() {
    const { cols, rows, mix, heat } = grid;
    const total = weights.production + weights.quality + weights.energy;
    const a = weights.production / total, b = weights.quality / total, c = weights.energy / total;
    for (let i = 0; i < mix.length; i++) mix[i] = a * grid.production[i] + b * grid.quality[i] + c * grid.energy[i];

    // Colour only the top of the range: everything ordinary stays grey.
    let lo = 1, hi = 0;
    for (let f = RANGE.f[0]; f <= RANGE.f[1]; f += 4) for (let t = RANGE.t[0]; t <= RANGE.t[1]; t += 8) {
        const s = score(t, f, weights);
        if (s < lo) lo = s;
        if (s > hi) hi = s;
    }
    const hctx = heat.getContext("2d"), img = hctx.createImageData(cols, rows);
    for (let i = 0; i < mix.length; i++) {
        const k = Math.max(0, Math.min(1, ((mix[i] - lo) / (hi - lo) - 0.62) / 0.38));
        img.data.set(colours.rgb, i * 4);
        img.data[i * 4 + 3] = 235 * k * k;
    }
    hctx.putImageData(img, 0, 0);
    ctx.imageSmoothingQuality = "high";
    // Samples sit on cell corners, so shift by half a cell when stretching.
    ctx.drawImage(heat, -CELL / 2, -CELL / 2, cols * CELL, rows * CELL);

    for (let n = 1; n < LEVELS; n++) {
        const level = lo + (hi - lo) * n / LEVELS;
        ctx.strokeStyle = `rgba(${colours.contour}, ${0.13 + 0.25 * n / LEVELS})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        contour(mix, cols, rows, level);
        ctx.stroke();
    }
}

/* Marching squares: join the points where the field crosses a level on each cell's edges. */
function contour(v, cols, rows, level) {
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
        const k = j * cols + i;
        const tl = v[k] - level, tr = v[k + 1] - level, bl = v[k + cols] - level, br = v[k + cols + 1] - level;
        const code = (tl > 0) | (tr > 0) << 1 | (br > 0) << 2 | (bl > 0) << 3;
        if (code === 0 || code === 15) continue;
        const x = i * CELL, y = j * CELL, pts = [];
        if (tl > 0 !== tr > 0) pts.push(x + CELL * tl / (tl - tr), y);
        if (tr > 0 !== br > 0) pts.push(x + CELL, y + CELL * tr / (tr - br));
        if (bl > 0 !== br > 0) pts.push(x + CELL * bl / (bl - br), y + CELL);
        if (tl > 0 !== bl > 0) pts.push(x, y + CELL * tl / (tl - bl));
        for (let p = 0; p + 3 < pts.length; p += 4) { ctx.moveTo(pts[p], pts[p + 1]); ctx.lineTo(pts[p + 2], pts[p + 3]); }
    }
}

/* Clear the map from behind the headline, and calm it outside the axes. */
function drawVeil() {
    const wide = box.y < 200;    // text beside the map rather than above it
    const veil = wide
        ? ctx.createLinearGradient(box.x - Math.min(300, view.w * 0.22), 0, box.x, 0)
        : ctx.createLinearGradient(0, box.y - 44, 0, box.y);
    veil.addColorStop(0, "#000f");
    veil.addColorStop(1, "#0000");
    ctx.globalCompositeOperation = "destination-out";    // erase, so the page shows through without banding
    ctx.fillStyle = veil;
    ctx.fillRect(0, 0, wide ? box.x : view.w, wide ? view.h : box.y);
    ctx.globalCompositeOperation = "source-over";
}

function drawAxes() {
    ctx.font = "500 13px Archivo, sans-serif";
    ctx.strokeStyle = colours.soft;
    ctx.lineWidth = 1;
    const bottom = box.y + box.h, left = box.x;
    ctx.beginPath();
    ctx.moveTo(left, box.y); ctx.lineTo(left, bottom); ctx.lineTo(left + box.w, bottom);
    const ticksT = box.w > 420 ? [900, 950, 1000, 1050, 1100] : [900, 1000, 1100];
    const ticksF = [80, 100, 120, 140, 160];
    ticksT.forEach(t => { ctx.moveTo(toX(t), bottom); ctx.lineTo(toX(t), bottom + 5); });
    ticksF.forEach(f => { ctx.moveTo(left, toY(f)); ctx.lineTo(left - 5, toY(f)); });
    ctx.stroke();

    const label = (text, x, y, align) => {
        ctx.textAlign = align;
        ctx.lineJoin = "round"; ctx.lineWidth = 4; ctx.strokeStyle = colours.ground;
        ctx.strokeText(text, x, y);
        ctx.fillStyle = colours.ink;
        ctx.fillText(text, x, y);
    };
    ticksT.forEach((t, i) => label(t + (i === ticksT.length - 1 ? " °C" : ""), toX(t), bottom + 20, i === ticksT.length - 1 ? "right" : "center"));
    ticksF.forEach(f => label(f, left - 10, toY(f) + 4, "right"));
    label("Calciner temperature", left + box.w / 2, bottom + 40, "center");
    label("Feed rate, t/h", left + 10, box.y + 4, "left");
}

function drawSwarm(k) {
    ctx.lineCap = "round";
    for (const p of swarm.particles) {
        const at = (from, to) => from + (to - from) * k;
        const x = box.x + at(p.px, p.x) * box.w, y = box.y + box.h - at(p.py, p.y) * box.h;
        const tx = box.x + p.px * box.w, ty = box.y + box.h - p.py * box.h;
        ctx.strokeStyle = colours.ink; ctx.globalAlpha = 0.35; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(x, y); ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = colours.ink;
        ctx.beginPath(); ctx.arc(x, y, 2.6, 0, 7); ctx.fill();
    }
}

function drawBest() {
    const x = toX(best.t), y = toY(best.f), nx = toX(now.t), ny = toY(now.f);
    const gap = Math.hypot(nx - x, ny - y);
    if (gap > 30) {
        ctx.strokeStyle = colours.ink; ctx.lineWidth = 1.5; ctx.setLineDash([4, 5]);
        ctx.beginPath();
        ctx.moveTo(nx + (x - nx) * 14 / gap, ny + (y - ny) * 14 / gap);
        ctx.lineTo(x - (x - nx) * 15 / gap, y - (y - ny) * 15 / gap);
        ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.beginPath(); ctx.arc(x, y, 10, 0, 7);
    ctx.fillStyle = colours.hot; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = colours.raised; ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = colours.ink;
    ctx.beginPath(); ctx.arc(x, y, 12, 0, 7); ctx.stroke();
}

function draw(k = 1, reshaping = false) {
    if (stale) {
        ctx = baseCtx;
        resize(base, baseCtx, reshaping ? 1 : density());    // contours are costly on dense screens, so sharpen once they stop
        ctx.clearRect(0, 0, view.w, view.h);
        drawField();
        drawVeil();
        drawAxes();
        ctx = screen;
        stale = false;
    }
    ctx.clearRect(0, 0, view.w, view.h);
    const scale = baseCtx.getTransform().a;
    ctx.drawImage(base, 0, 0, base.width / scale, base.height / scale);    // exact pixels, so text stays crisp
    if (searching) drawSwarm(k);
    drawBest();
    handle.style.left = `${toX(now.t) - box.x}px`;
    handle.style.top = `${toY(now.f) - box.y}px`;
    // Keep the label on the side away from the target, unless that side has no room.
    const x = toX(now.t) - box.x;
    handle.classList.toggle("flip", x < 150 || (now.t > best.t && box.w - x > 150));
}

/* ---------- Console ---------- */
const units = { t: v => `${v.toFixed(0)} °C`, f: v => `${v.toFixed(0)} t/h`, ftr: v => `${(v * 100).toFixed(0)}%`, output: v => `${v.toFixed(0)} t/h`, energy: v => `${v.toFixed(2)} GJ/t` };

function fill(which, point) {
    const values = { ...point, ...simulate(point.t, point.f) };
    for (const [key, show] of Object.entries(units)) {
        document.querySelector(`[data-${which}="${key}"]`).textContent = show(values[key]);
    }
}

function advise() {
    const dt = Math.round(best.t) - Math.round(now.t), df = Math.round(best.f) - Math.round(now.f);
    const parts = [];
    if (Math.abs(dt) >= 2) parts.push(`${dt > 0 ? "raise" : "lower"} temperature by ${Math.abs(dt)} °C`);
    if (Math.abs(df) >= 2) parts.push(`${df > 0 ? "raise" : "cut"} feed by ${Math.abs(df)} t/h`);
    const text = parts.join(" and ");
    const [from, to] = [now, best].map(p => simulate(p.t, p.f));
    advice.textContent = text ? `${text[0].toUpperCase()}${text.slice(1)}.` : "You're at the best point. Change what matters, or drag yourself off it.";
    if (text) {
        const outcome = document.createElement("span");
        outcome.className = "outcome";
        outcome.textContent = ` Output goes from ${from.output.toFixed(0)} to ${units.output(to.output)}, first-time-right from ${units.ftr(from.ftr)} to ${units.ftr(to.ftr)}.`;
        advice.append(outcome);
    }
    apply.disabled = !text;
}

function refresh() {
    fill("now", now);
    fill("best", best);
    if (!searching) advise();
}

/* ---------- Loop: runs only while something is moving and on screen ---------- */
function tick(time) {
    frame = 0;
    let moving = false, reshaping = false;
    for (const key in weights) {
        const gap = target[key] - weights[key];
        if (gap) stale = true;
        weights[key] = Math.abs(gap) < 0.4 ? target[key] : weights[key] + gap * 0.16;
        reshaping ||= weights[key] !== target[key];
    }
    moving = reshaping;
    if (glide) {
        const k = Math.min(1, (time - glide.start) / 600), e = 1 - (1 - k) ** 3;
        now = { t: glide.from.t + (glide.to.t - glide.from.t) * e, f: glide.from.f + (glide.to.f - glide.from.f) * e };
        if (k === 1) glide = null;
        moving = true;
        refresh();
    }
    if (searching) {
        if (time - lastStep >= STEP_MS) {
            lastStep = time;
            const spread = swarm.step(target);
            best = swarm.best;
            if (spread < SETTLED) searching = false;
            refresh();
        }
        moving = true;
    }
    draw(Math.min(1, (time - lastStep) / STEP_MS), reshaping);
    if (moving) wake();
}
function wake() { if (!frame && visible) frame = requestAnimationFrame(tick); }

function search() {
    target = readWeights();
    for (const el of Object.values(sliders)) el.style.setProperty("--fill", `${(el.value - el.min) / (el.max - el.min) * 100}%`);
    if (still.matches) {
        weights = { ...target };
        stale = true;
        best = createSwarm().solve(target);
        searching = false;
        refresh(); draw();
        return;
    }
    swarm.retarget();
    if (!searching) advice.textContent = "Searching…";
    searching = true;
    wake();
}

function moveTo(point) { glide = null; now = clampPoint(point); refresh(); wake(); }

function glideTo(point) {
    if (still.matches) return moveTo(point);
    glide = { from: now, to: clampPoint(point), start: performance.now() };
    wake();
}

/* For the agent: put the visitor's point somewhere, or change what matters. */
export function setPoint(point) { glideTo(point); }
export function setPriorities(w) {
    for (const [key, value] of Object.entries(w)) sliders[key].value = value;
    search();
}

export function startMap() {
    readColours(); measure(); search(); refresh();
    if (!still.matches) advice.textContent = "Searching…";

    Object.values(sliders).forEach(el => el.addEventListener("input", search));
    apply.addEventListener("click", () => glideTo(best));

    let dragging = false;
    const follow = e => {
        const h = hero.getBoundingClientRect();
        moveTo({ t: toT(e.clientX - h.left), f: toF(e.clientY - h.top) });
    };
    handle.addEventListener("pointerdown", e => { dragging = true; handle.setPointerCapture(e.pointerId); });
    handle.addEventListener("pointermove", e => { if (dragging) follow(e); });
    for (const type of ["pointerup", "pointercancel"]) handle.addEventListener(type, () => { dragging = false; });
    plot.addEventListener("click", e => { if (!handle.contains(e.target)) follow(e); });
    handle.addEventListener("keydown", e => {
        const by = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 2], ArrowDown: [0, -2] }[e.key];
        if (!by) return;
        e.preventDefault();
        moveTo({ t: now.t + by[0], f: now.f + by[1] });
    });

    new ResizeObserver(() => { measure(); draw(); }).observe(hero);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) wake(); }).observe(hero);
    const recolour = () => { readColours(); stale = true; draw(); };
    new MutationObserver(recolour).observe(document.documentElement, { attributeFilter: ["data-theme"] });
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", recolour);
    document.fonts.ready.then(() => { stale = true; draw(); });
}

