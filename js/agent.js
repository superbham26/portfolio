/* A miniature supervisor agent: classify the question, route it to a tool, remember the last turn.
   Everything it knows is read from the page, so editing the page is all it takes to keep it current. */
import { RANGE, SPEC, clampPoint, createSwarm, simulate } from "./twin-model.js";
import { setPoint, setPriorities } from "./operating-map.js";

/* ---------- Words ---------- */
const STOP = new Set(("a an and any are as at be been but by can could did do does doing for from had has have he her him his how i in into is it its "
    + "know me much my of on or she so some tell than that the their them there they this to use used using was we were what when where which who whom why will with work "
    + "worked working would you your about ever experience experienced familiar good shubham jain skill skills project projects please show give explain describe based hello hi hey thanks thank many year years happen happened happens time").split(" "));
const stem = w => w.length < 4 || /\d/.test(w) ? w : w.replace(/(isations?|izations?|ising|izing|ised|ized|ises|izes|ise|ize)$/, "iz").replace(/ies$/, "y").replace(/(ings?|ers?|ed|es|s|e)$/, "").replace(/(.)\1$/, "$1");
const words = text => (text.toLowerCase().replace(/₹/g, " rupee ").replace(/(\d),(\d)/g, "$1$2").match(/[a-z0-9]+/g) || []);
const terms = text => words(text).filter(w => w.length > 1 && !STOP.has(w)).map(stem);

/* What people type, in the page's own vocabulary. */
const ALIASES = [
    [/\bcausal( inference| ml)?\b/i, "causal"], [/\b(genetic|evolutionary)( algorithms?)?\b/i, "ga"], [/\b(particle swarm|swarm|pso)\b/i, "pso"],
    [/\bretrieval([- ]augmented)?( generation)?\b/i, "rag"], [/\b(llms?|large language models?)\b/i, "llm"], [/\b(slms?|small language models?)\b/i, "slm"],
    [/\b(text|nl|natural language)[- ]?(to|2)[- ]?sql\b/i, "nl2sql"], [/\b(ai )?agents?\b|\bagentic\b/i, "agent"], [/\bforecast(s|ing)?\b/i, "forecast"],
    [/\b(insurance|claims?|fraud)\b/i, "claims"], [/\boptimi[sz](e|ation|ing)\b/i, "optimization"], [/\bdigital twins?\b/i, "digital twin"],
    [/\bwhere\b.*\b(based|live|located)\b|\blocation\b/i, "location"], [/\b(won|win|winner)\b/i, "winner"],
    [/\b(trading|quant|stocks?|equit(y|ies))\b/i, "trading"], [/\b(hemm|earth.?mov\w*|fleet|predictive maintenance|maintenance|mining)\b/i, "maintenance"], [/\bstakeholders?\b/i, "adoption"], [/\b(rca|root.cause\w*)\b/i, "rca"],
    [/\b(manufactur\w*|factor(y|ies)|industrial|industry)\b/i, "plant"],
];
const TOOLS = ["RAG", "LightGBM", "XGBoost", "DoubleML", "LangGraph", "LangChain", "Databricks", "Streamlit", "React", "SQL", "Genie", "Lakebase", "Vector Search", "Python", "PySpark"];
function topic(q) {
    const tool = TOOLS.find(t => new RegExp(`\\b${t}\\b`, "i").test(q));
    return tool ? tool.toLowerCase() : ALIASES.find(([re]) => re.test(q))?.[1];
}

/* ---------- Knowledge, read from the page ---------- */
let passages, tables;
const clean = el => el.textContent.replace(/\s+/g, " ").trim();
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const monthIndex = s => { const [y, m] = s.split("-"); return y * 12 + (m - 1); };

function readPage() {
    passages = [];
    const add = (el, source, hash, extra = "", text = clean(el)) => passages.push({ text, source, hash, index: terms(`${text} ${source} ${extra}`) });

    const projects = [...document.querySelectorAll("#details article")].map(el => {
        const title = clean(el.querySelector("h2")), tools = clean(el.querySelector(".tools-used"));
        add(el.querySelector(".body"), title, `#${el.id}`, `${title} ${el.dataset.area} ${tools} ${clean(el.querySelector(".lead"))} ${el.dataset.result} ${clean(el.querySelector(".flow"))}`);
        return { title, area: el.dataset.area, result: el.dataset.result, tools, summary: clean(el.querySelector(".body")), hash: `#${el.id}` };
    });
    add(document.querySelector(".hero-text p"), "Introduction", "#top", "manufacturing plant");
    const today = new Date(), thisMonth = `${today.getFullYear()}-${today.getMonth() + 1}`;
    const roles = [...document.querySelectorAll("[data-role]")].map(el => {
        const org = clean(el.closest(".org").querySelector("h3")), title = clean(el.querySelector("h4"));
        const [start, end] = [...el.querySelectorAll("time")].map(t => t.dateTime);
        el.querySelectorAll("li").forEach(li => add(li, `${title}, ${org}`, "#experience", clean(el.querySelector(".when"))));
        return { title, org, start, end: end || thisMonth, current: !end, months: monthIndex(end || thisMonth) - monthIndex(start) + 1, hash: "#experience" };
    });
    document.querySelectorAll(".skills div").forEach(el => add(el.querySelector("dd"), `Skills: ${clean(el.querySelector("dt"))}`, "#skills", clean(el.querySelector("dt"))));
    add(document.querySelector("#education .pair-body"), "Education", "#education", "education degree university college study studied graduate gpa cgpa school");
    const awards = document.querySelector("#achievements ul");
    add(awards, "Achievements", "#achievements", "certification certified certificate award achievement", [...awards.children].map(clean).join("; "));
    add(document.querySelector("#contactText"), "Contact", "#contact", "hire hiring available availability job role contact email reach location located live city relocate open");
    tables = { projects, roles };
}

/* ---------- Tool 1: search (BM25) ---------- */
function search(q) {
    if (ABOUT.test(q)) {
        const intro = passages.find(p => p.source === "Introduction");
        return { call: 'read("Introduction")', answer: list([[intro.text, intro.source, intro.hash]]) };
    }
    if (PEOPLE.test(q)) {
        const found = lookup("owned adoption, operator to CEO");
        return { call: found.call, answer: [para("This page doesn't mention managing people. The closest it gets:"), ...[found.answer].flat()] };
    }
    return lookup(q);
}
const ABOUT = /\b(who are you|who is shubham|what do you do|what does (he|she|they|shubham) do|about (yourself|you|shubham|him|her|them)|introduce|summary|background)\b/i;
const PEOPLE = /\b(led|lead|leading|manag\w*|mentor\w*)\b.*\b(teams?|people|reports|engineers?)\b|\bleadership\b/i;

function lookup(q) {
    const alias = topic(q);
    const query = [...new Set([...terms(q), ...(alias ? terms(alias) : [])])];
    if (!query.length) return { call: "search()", answer: para("Ask about a project, a role, a skill, or how to run the calciner.") };
    const N = passages.length, avg = passages.reduce((n, p) => n + p.index.length, 0) / N;
    const idf = Object.fromEntries(query.map(t => {
        const df = passages.filter(p => p.index.includes(t)).length;
        return [t, Math.log(1 + (N - df + 0.5) / (df + 0.5))];
    }));
    const weight = query.reduce((n, t) => n + idf[t], 0);
    const hits = passages.map(p => {
        let s = 0, matched = 0;
        for (const t of query) {
            const tf = p.index.filter(x => x === t).length;
            if (!tf) continue;
            matched += idf[t];
            s += idf[t] * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * p.index.length / avg));
        }
        // Having done it beats having listed it.
        if (p.hash === "#skills") s *= 0.5;
        return { ...p, s, cover: weight ? matched / weight : 0 };
    }).filter(p => p.cover >= 0.33 || (alias && terms(alias).every(t => p.index.includes(t)))).sort((a, b) => b.s - a.s);
    const top = hits.filter(p => p.s > hits[0].s * 0.4).slice(0, 3);
    return {
        call: `search("${query.join(" ")}") → ${hits.length} of ${N} passages`,
        answer: top.length
            ? list(top.map(p => [p.text, p.source, p.hash]))
            : para("Nothing on this page covers that, and I'd rather say so than guess. The best way to find out is to email me."),
    };
}

/* ---------- Tool 2: table. The SQL shown is generated from the same plan that is executed. ---------- */
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function run({ select, from, match, org, title, year, orderBy, limit }) {
    const where = [];
    let rows = tables[from];
    const keep = (sql, test) => { where.push(sql); rows = rows.filter(test); };
    if (match) {
        const re = new RegExp(`\\b${escapeRe(match)}`, "i");
        keep(`concat(title, area, tools, summary) RLIKE '(?i)\\\\b${match}'`, r => re.test(`${r.title} ${r.area} ${r.tools} ${r.summary}`));
    }
    if (org) keep(`org LIKE '${org}%'`, r => r.org.startsWith(org));
    if (title) keep(`title LIKE '%${title}%'`, r => r.title.includes(title));
    if (year) keep(`start <= '${year}-12' AND end >= '${year}-01'`, r => r.start <= `${year}-12` && r.end >= `${year}-01`);
    if (orderBy) rows = [...rows].sort((a, b) => a[orderBy] < b[orderBy] ? 1 : -1);
    if (limit) rows = rows.slice(0, limit);
    const sql = `SELECT ${select} FROM ${from}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}${orderBy ? ` ORDER BY ${orderBy} DESC` : ""}${limit ? ` LIMIT ${limit}` : ""}`;
    return { sql, rows };
}
const span = months => {
    const y = Math.floor(months / 12), m = months % 12;
    return [y && `${y} year${y > 1 ? "s" : ""}`, m && `${m} month${m > 1 ? "s" : ""}`].filter(Boolean).join(" and ");
};
const monthName = s => { const [y, m] = s.split("-"); return `${MONTHS[m - 1]} ${y}`; };
const dates = r => `${monthName(r.start)} to ${r.current ? "now" : monthName(r.end)}`;
const roleItem = r => [`${r.title}, ${r.org}`, dates(r), r.hash];
const tenure = rows => monthIndex(rows.map(r => r.end).sort().at(-1)) - monthIndex(rows.map(r => r.start).sort()[0]) + 1;
const ORGS = [[/aditya|birla|abmc|abg/i, "Aditya Birla"], [/fractal/i, "Fractal"], [/subhkam/i, "Subhkam"]];
const orgIn = q => ORGS.find(([re]) => re.test(q))?.[1];
const yearIn = q => q.match(/\b(?:in|during|since) (20[12]\d)\b/i)?.[1];
const TENURE = /\byears?\b.*\bexperience\b|\bexperience\b.*\byears?\b|\bhow (long|much)\b.*\b(experience|work(ed|ing))\b/i;

/* Asked directly about roles: each rule is a question, then the query that answers it. */
function roles(q) {
    const org = orgIn(q), year = yearIn(q);
    if (org) {
        const { sql, rows } = run({ select: "title, start, end", from: "roles", org });
        return { call: sql, answer: [para(`${span(tenure(rows))} at ${rows[0].org}${rows.some(r => r.current) ? " so far" : ""}.`), ...list(rows.map(r => [r.title, dates(r), r.hash]))] };
    }
    if (TENURE.test(q)) {
        const { sql, rows } = run({ select: "title, org, start, end", from: "roles", orderBy: "start" });
        const interned = rows.filter(r => /intern/i.test(r.title)), jobs = rows.filter(r => !interned.includes(r));
        return { call: sql, answer: [para(`${span(tenure(jobs))} at ${jobs[0].org}, plus ${interned.length} internships before that.`), ...list(rows.map(roleItem))] };
    }
    if (/\bintern(s|ed|ships?)?\b/i.test(q)) {
        const { sql, rows } = run({ select: "title, org, start, end", from: "roles", title: "Intern" });
        return { call: sql, answer: list(rows.map(roleItem)) };
    }
    const plan = year ? { year } : /longest/i.test(q) ? { orderBy: "months", limit: 1 } : /current/i.test(q) ? { orderBy: "start", limit: 1 } : {};
    const { sql, rows } = run({ select: "title, org, start, end", from: "roles", ...plan });
    return { call: sql, answer: rows.length ? list(rows.map(roleItem)) : para("No role on this page covers that year.") };
}

const COUNTING = new Set("many list all count number name names used using most total there what whats s built build shipped made done".split(" "));
function table(q) {
    if (orgIn(q) || yearIn(q) || TENURE.test(q) || /\b(roles?|jobs?|compan(y|ies)|employers?|current(ly)?|longest|intern(s|ed|ships?)?)\b/i.test(q)) return roles(q);
    if (/\b(best|biggest|strongest|proud\w*|impact\w*|important|favou?rite)\b/i.test(q)) {
        const { sql, rows } = run({ select: "title, result", from: "projects", limit: 3 });
        return { call: sql, answer: [para("This page leads with these."), ...list(rows.map(r => [r.title, r.result, r.hash]))] };
    }
    const match = topic(q) || words(q).filter(w => !STOP.has(w) && !COUNTING.has(w)).sort((a, b) => b.length - a.length)[0];
    const { sql, rows } = run({ select: "title, result", from: "projects", match });
    if (!rows.length) {
        // A tool can be real experience without being named in a project write-up.
        const elsewhere = passages.filter(p => /^#(experience|skills)$/.test(p.hash) && new RegExp(`\\b${escapeRe(match)}`, "i").test(p.text)).slice(0, 3);
        return { call: sql, answer: elsewhere.length
            ? [para("No project write-up names it, but it's elsewhere on this page:"), ...list(elsewhere.map(p => [p.text, p.source, p.hash]))]
            : para(`Nothing on this page mentions “${match}”. The best way to find out is to email me.`) };
    }
    const count = `${["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][rows.length] || rows.length} project${rows.length > 1 ? "s" : ""}`;
    return { call: sql, answer: [para(`${count}${match ? ` match${rows.length === 1 ? "es" : ""}` : " on this page"}.`), ...list(rows.map(r => [r.title, r.result, r.hash]))] };
}

/* ---------- Tool 3: the twin from the top of the page ---------- */
/* Trust a unit when there is one; otherwise a big number is a temperature and a small one a feed rate. */
function readings(q) {
    const found = {};
    for (const [, digits, unit = ""] of q.replace(/(\d),(\d)/g, "$1$2").matchAll(/(?<![\w.])(-?\d+(?:\.\d+)?)\s*(t\/h|tph|tonn\w*|°?\s*f\b|fahrenheit|°|deg\w*|celsius|c\b)?/gi)) {
        const n = +digits, isFeed = /^t/i.test(unit) || (!unit && n < 500);
        if (isFeed) found.feed ??= n;
        else found.hot ??= /f/i.test(unit) ? (n - 32) * 5 / 9 : n;
    }
    return found;
}
const goalIn = q => /\b(quality|spec|first.time.right|ftr)\b/i.test(q) ? "quality" : /energy|fuel|cheap|cost/i.test(q) ? "energy" : /production|output|throughput|tonn|fast/i.test(q) ? "production" : null;
function twin(q, memory) {
    const goal = goalIn(q);
    const { hot, feed } = readings(q);
    if (hot === undefined && feed === undefined) {
        const w = { production: 50, quality: 50, energy: 50 };
        if (goal) for (const key in w) w[key] = key === goal ? 100 : 15;
        const best = createSwarm().solve(w), r = simulate(best.t, best.f);
        setPriorities(w);
        return {
            call: `optimise(${Object.entries(w).map(([k, v]) => `${k}=${v}`).join(", ")})`,
            answer: [para(`Run at ${best.t.toFixed(0)} °C and ${best.f.toFixed(0)} t/h. That gives ${describe(r)}`), mapLink("I've set those priorities on the map.")],
            memory: { t: best.t, f: best.f },
        };
    }
    const asked = { t: hot ?? memory?.t ?? 1000, f: feed ?? memory?.f ?? 118 };
    const p = clampPoint(asked), r = simulate(p.t, p.f);
    const moved = p.t !== asked.t || p.f !== asked.f;
    setPoint(p);
    return {
        call: `simulate(temperature=${p.t.toFixed(0)}, feed=${p.f.toFixed(0)})`,
        answer: [
            ...(moved ? [para(`The toy model only covers ${RANGE.t.join(" to ")} °C and ${RANGE.f.join(" to ")} t/h, so I used the nearest point it knows.`)] : []),
            para(`At ${p.t.toFixed(0)} °C and ${p.f.toFixed(0)} t/h you'd get ${describe(r)}`), mapLink("I've moved your point there on the map."),
        ],
        memory: p,
        recalled: memory && (hot === undefined || feed === undefined) ? (hot === undefined ? `kept ${p.t.toFixed(0)} °C from before` : `kept ${p.f.toFixed(0)} t/h from before`) : null,
    };
}
const describe = r => `${r.output.toFixed(0)} t/h of product at ${r.energy.toFixed(2)} GJ/t, with ${(r.ftr * 100).toFixed(0)}% right first time. Surface area averages ${r.ssa.toFixed(1)} m²/g, ${r.ssa < SPEC.min ? "below" : r.ssa > SPEC.max ? "above" : "inside"} the ${SPEC.min} to ${SPEC.max} target. Toy numbers, not a real plant.`;

/* ---------- Supervisor ---------- */
const TOOLSET = { search: { name: "Search", run: search }, table: { name: "Table", run: table }, twin: { name: "Twin", run: twin } };
const SIGNALS = {
    search: [[/\b(have|did|do|are|can) (you|he|she|they)\b/i, 1], [/\b(experience|familiar|know|explain|describe|why|tell me)\b/i, 1.2],
        [/\b(where|email|contact|hire|available|based|study|studied|degree|certifi\w*|education|gpa|cgpa)\b/i, 2.5], [ABOUT, 3], [PEOPLE, 3]],
    table: [[/\b(how many|count|number of|list|which|longest|how long|all)\b/i, 1.8], [/\b(projects?|roles?|jobs?)\b/i, 1.4], [/\b(compan(y|ies)|employers?|intern(s|ed|ships?)?)\b/i, 2.6],
        [/\b(aditya|birla|fractal|subhkam)\b/i, 1.6], [/\b(current|currently)\b/i, 1.6], [/\b(in|during|since) 20[12]\d\b/i, 2.6], [TENURE, 3.5]],
    twin: [[/-?\d+\s*(°\s*[cf]?|deg\w*|celsius|fahrenheit|[cf]\b|t\/h|tph|tonn\w*)/i, 3.5], [/\b(temperature|feed( rate)?|calciner|hotter|cooler|operating point|surface area)\b/i, 2], [/\bat \d{3,4}\b/i, 1.5],
        [/\b(best|cheapest|optimal|maximi[sz]e|minimi[sz]e|optimi[sz]e)\b.*\b(energy|quality|production|output|fuel|throughput)\b/i, 3], [/\bwhat (if|happens)\b/i, 1.2]],
};
/* "And at 980?" only makes sense next to the question before it, and only if the same tool could answer it. */
const FOLLOWS = {
    search: () => true,
    table: q => orgIn(q) || yearIn(q) || topic(q),
    twin: q => goalIn(q) || Object.keys(readings(q)).length,
};
let last = null;

/* Adds up hand-set weights and keeps the words that triggered them. These are scores, not probabilities. */
export function classify(q, previous = last) {
    const scores = { search: 0, table: 0, twin: 0 }, cues = { search: [], table: [], twin: [] };
    for (const [tool, signals] of Object.entries(SIGNALS)) for (const [re, weight] of signals) {
        const hit = q.match(re)?.[0];
        if (!hit) continue;
        scores[tool] += weight;
        if (hit.length < 32 && !cues[tool].some(c => c.includes(hit))) cues[tool].push(hit);
    }
    const followUp = previous && /^\s*(and\b|or\b|((now|so|ok|and) )?(what|how) about\b)/i.test(q) && FOLLOWS[previous.tool](q);
    if (followUp) scores[previous.tool] += 2.5;
    const tool = Object.keys(scores).reduce((a, b) => scores[b] > scores[a] ? b : a);   // a tie, or no cue at all, goes to search
    return { tool, cues: cues[tool], followUp: Boolean(followUp && tool === previous.tool) };
}

export function ask(q) {
    const { tool, cues, followUp } = classify(q);
    const result = TOOLSET[tool].run(q, last?.memory);
    last = { tool, memory: result.memory ?? last?.memory };
    return { ...result, tool, cues, note: result.recalled || (followUp ? "read as a follow-up to your last question" : null) };
}

/* ---------- Rendering: text only ever goes in as text ---------- */
function make(tag, props = {}, ...children) {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children.filter(c => c != null));
    return el;
}
const para = text => make("p", {}, text);
function source(text, hash) {
    const a = make("a", { href: hash }, text);
    if (document.querySelector(`#details ${hash}`)) a.dataset.sheet = "";
    return a;
}
const list = items => [make("ul", {}, ...items.map(([text, from, hash]) => make("li", {}, text, make("span", { className: "from" }, source(from, hash)))))];
const mapLink = text => make("p", {}, make("a", { href: "#top" }, text));

function render(q, r) {
    const tools = make("div", { className: "tools-tried" }, ...Object.entries(TOOLSET).map(([key, { name }]) => make("span", { className: key === r.tool ? "won" : "" }, name)));
    const why = r.cues.length ? `because of ${r.cues.map(c => `“${c.trim()}”`).join(", ")}` : r.note ? "because of the question before" : "no clear cue, so it tried a plain search";
    const trace = make("dl", { className: "trace" },
        make("dt", {}, "Routed to"), make("dd", {}, tools, why),
        make("dt", {}, "Ran"), make("dd", {}, make("code", {}, r.call)),
        ...(r.note ? [make("dt", {}, "Memory"), make("dd", {}, r.note)] : []));
    return make("div", { className: "turn" }, make("h3", {}, q), trace, make("div", { className: "answer" }, ...[r.answer].flat()));
}

export function startAgent() {
    readPage();
    const form = document.getElementById("askForm"), input = document.getElementById("askInput"), log = document.getElementById("log");
    const submit = q => {
        log.prepend(render(q, ask(q)));
        while (log.children.length > 3) log.lastChild.remove();
        input.value = "";
    };
    form.addEventListener("submit", e => { e.preventDefault(); if (input.value.trim()) submit(input.value.trim()); else input.focus(); });
    document.getElementById("suggest").addEventListener("click", e => { if (e.target.tagName === "BUTTON") submit(e.target.textContent); });
}
