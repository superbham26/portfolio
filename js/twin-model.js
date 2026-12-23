/* A toy calciner. Textbook-shaped curves with made-up coefficients: it is not plant data.
   Two things to set (temperature, feed rate), three things to trade off (production, quality, energy). */

export const RANGE = { t: [900, 1100], f: [80, 160] };   // °C, t/h
export const SPEC = { min: 70, max: 80 };                // surface area window, m²/g

const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
export const clampPoint = p => ({ t: clamp(p.t, RANGE.t), f: clamp(p.f, RANGE.f) });

/* Share of a bell curve that falls inside the spec window (logistic approximation of the normal CDF). */
const below = z => 1 / (1 + Math.exp(-1.702 * z));
const shareInSpec = (mean, spread) => below((SPEC.max - mean) / spread) - below((SPEC.min - mean) / spread);

/* What the plant would do at one operating point. */
export function simulate(t, f) {
    // Hotter, or slower feed (longer in the furnace), means more severe calcination.
    const severity = (t - 1000) / 100 + 1.1 * Math.log(118 / f);
    const ssa = 75 - 24 * severity;
    // Too cool for the feed rate and hydrate passes through unconverted.
    const conversion = 1 / (1 + Math.exp(-(t - 925 - 0.55 * (f - 118)) / 16));
    const output = f * conversion;
    // Fixed heat losses punish low feed, blower load punishes high feed, and heat always costs.
    const energy = 2.5 + 1.1 * ((t - 900) / 200) + 0.4 * ((f - 102) / 40) ** 2 + 0.35 * (1 - conversion);
    // Rushed material calcines unevenly. Heat can fix the average but not the spread, so quality costs throughput.
    const spread = 2 + 5.5 * Math.max(0, (f - 76) / 80) ** 1.4;
    return { ssa, output, energy, ftr: shareInSpec(ssa, spread) };   // ftr: first-time-right
}

/* How good that point is, 0 to 1, given what the visitor cares about. */
export function score(t, f, w) {
    const { output, energy, ftr } = simulate(t, f);
    const production = clamp((output - 60) / 100, [0, 1]);
    const thrift = clamp((3.7 - energy) / 0.9, [0, 1]);
    const total = w.production + w.quality + w.energy || 1;
    return (w.production * production + w.quality * ftr + w.energy * thrift) / total;
}

/* Particle swarm optimisation, the ordinary kind: each particle is pulled towards the best
   point it has seen and the best point anyone has seen. */
export function createSwarm(size = 36, random = Math.random) {
    // Positions live in the unit square so both axes pull equally.
    const toPoint = p => ({
        t: RANGE.t[0] + p.x * (RANGE.t[1] - RANGE.t[0]),
        f: RANGE.f[0] + p.y * (RANGE.f[1] - RANGE.f[0]),
    });
    const evaluate = (p, w) => { const q = toPoint(p); return score(q.t, q.f, w); };
    const particles = Array.from({ length: size }, () => ({
        x: random(), y: random(), px: 0, py: 0,
        vx: (random() - 0.5) * 0.08, vy: (random() - 0.5) * 0.08, best: null,
    }));
    particles.forEach(p => { p.px = p.x; p.py = p.y; });
    let leader = null;

    return {
        particles,
        get best() { return leader && { ...toPoint(leader), score: leader.score }; },
        /* The goal changed: old bests are stale, so forget them and shake everyone loose. */
        retarget(kick = 0.06) {
            leader = null;
            particles.forEach(p => {
                p.best = null;
                p.vx += (random() - 0.5) * kick;
                p.vy += (random() - 0.5) * kick;
            });
        },
        step(w) {
            for (const p of particles) {
                const s = evaluate(p, w);
                if (!p.best || s > p.best.score) p.best = { x: p.x, y: p.y, score: s };
                if (!leader || s > leader.score) leader = { x: p.x, y: p.y, score: s };
            }
            let spread = 0;
            for (const p of particles) {
                p.px = p.x; p.py = p.y;
                for (const [axis, v] of [["x", "vx"], ["y", "vy"]]) {
                    p[v] = 0.72 * p[v]
                        + 1.1 * random() * (p.best[axis] - p[axis])
                        + 1.1 * random() * (leader[axis] - p[axis]);
                    p[v] = clamp(p[v], [-0.12, 0.12]);
                    p[axis] += p[v];
                    if (p[axis] < 0 || p[axis] > 1) { p[axis] = clamp(p[axis], [0, 1]); p[v] *= -0.4; }
                }
                spread = Math.max(spread, Math.hypot(p.x - leader.x, p.y - leader.y));
            }
            return spread;   // near zero once the swarm agrees
        },
        /* Run to agreement without drawing anything. */
        solve(w, limit = 160) {
            for (let i = 0; i < limit && this.step(w) > 0.004; i++);
            return this.best;
        },
    };
}
