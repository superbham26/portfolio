// Run from the repo root with: node --test
import test from "node:test";
import assert from "node:assert/strict";
import { RANGE, clampPoint, createSwarm, score, simulate } from "../js/twin-model.js";

const EVEN = { production: 50, quality: 50, energy: 50 };

function gridBest(w) {
    let best = { score: -1 };
    for (let t = RANGE.t[0]; t <= RANGE.t[1]; t++) for (let f = RANGE.f[0]; f <= RANGE.f[1]; f += 0.5) {
        const s = score(t, f, w);
        if (s > best.score) best = { t, f, score: s };
    }
    return best;
}

test("the swarm finds what an exhaustive search finds", () => {
    for (const w of [EVEN, { production: 100, quality: 5, energy: 5 }, { production: 5, quality: 100, energy: 5 }, { production: 5, quality: 5, energy: 100 }]) {
        assert.ok(gridBest(w).score - createSwarm().solve(w).score < 1e-3, JSON.stringify(w));
    }
});

test("every priority visibly moves the best point, both up and down", () => {
    const start = gridBest(EVEN);
    for (const key of Object.keys(EVEN)) for (const value of [5, 100]) {
        const moved = gridBest({ ...EVEN, [key]: value });
        const share = Math.hypot((moved.t - start.t) / 200, (moved.f - start.f) / 80);
        assert.ok(share > 0.05, `${key}=${value} moved the point only ${(share * 100).toFixed(1)}% of the map`);
    }
});

test("each priority improves the thing it is named after", () => {
    const at = w => { const b = gridBest(w); return simulate(b.t, b.f); };
    const start = at(EVEN);
    assert.ok(at({ ...EVEN, production: 100 }).output > start.output);
    assert.ok(at({ ...EVEN, quality: 100 }).ftr > start.ftr);
    assert.ok(at({ ...EVEN, energy: 100 }).energy < start.energy);
});

test("points outside the map are pulled back onto it", () => {
    assert.deepEqual(clampPoint({ t: -50, f: 900 }), { t: RANGE.t[0], f: RANGE.f[1] });
});
