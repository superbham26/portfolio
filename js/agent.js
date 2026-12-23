/* A miniature supervisor agent: classify the question, route it to a tool, remember the last turn.
   Everything it knows is read from the page, so editing the page is all it takes to keep it current. */
import { RANGE, SPEC, clampPoint, createSwarm, simulate } from "./twin-model.js";
import { setPoint, setPriorities } from "./operating-map.js";

/* ---------- Words ---------- */
const STOP = new Set(("a an and any are as at be been but by can could did do does doing for from had has have he her him his how i in into is it its "
    + "know me much my of on or she so some tell than that the their them there they this to use used using was we were what when where which who whom why will with work "
    + "worked working would you your about ever experience experienced familiar good shubham jain skill skills project projects please show give explain describe based hello hi hey thanks thank").split(" "));
const stem = w => w.length < 4 ? w : w.replace(/(isations?|izations?|ising|izing|ised|ized|ises|izes|ise|ize)$/, "iz").replace(/ies$/, "y").replace(/(ings?|ers?|ed|es|s|e)$/, "").replace(/(.)\1$/, "$1");
const words = text => (text.toLowerCase().replace(/₹/g, " rupee ").replace(/(\d),(\d)/g, "$1$2").match(/[a-z0-9]+/g) || []);
const terms = text => words(text).filter(w => w.length > 1 && !STOP.has(w)).map(stem);

/* What people type, in the page's own vocabulary. */
const ALIASES = [
    [/\bcausal( inference| ml)?\b/i, "causal"], [/\b(genetic|evolutionary)( algorithms?)?\b/i, "ga"], [/\b(particle swarm|swarm|pso)\b/i, "pso"],
    [/\bretrieval([- ]augmented)?( generation)?\b/i, "rag"], [/\b(llms?|large language models?)\b/i, "llm"], [/\b(slms?|small language models?)\b/i, "slm"],
    [/\b(text|nl|natural language)[- ]?(to|2)[- ]?sql\b/i, "nl2sql"], [/\b(ai )?agents?\b|\bagentic\b/i, "agent"], [/\bforecast(s|ing)?\b/i, "forecast"],
    [/\b(insurance|claims?|fraud)\b/i, "claims"], [/\boptimi[sz](e|ation|ing)\b/i, "optimization"], [/\bdigital twins?\b/i, "digital twin"],
    [/\bwhere\b.*\b(based|live|located)\b|\blocation\b/i, "location"], [/\b(won|win|winner)\b/i, "winner"],
    [/\b(trading|quant|stocks?|equit(y|ies))\b/i, "trading"], [/\bknowledge graph\b/i, "knowledge graph"],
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
    const today = new Date(), thisMonth = `${today.getFullYear()}-${today.getMonth() + 1}`;
    const roles = [...document.querySelectorAll("[data-role]")].map(el => {
        const org = clean(el.closest(".org").querySelector("h3")), title = clean(el.querySelector("h4"));
        const [start, end] = [...el.querySelectorAll("time")].map(t => t.dateTime);
        el.querySelectorAll("li").forEach(li => add(li, `${title}, ${org}`, "#experience"));
        return { title, org, start, end: end || thisMonth, current: !end, months: monthIndex(end || thisMonth) - monthIndex(start) + 1, hash: "#experience" };
    });
    document.querySelectorAll(".skills div").forEach(el => add(el.querySelector("dd"), `Skills: ${clean(el.querySelector("dt"))}`, "#skills", clean(el.querySelector("dt"))));
    add(document.querySelector(".edu div"), "Education", "#education", "education degree university college study studied graduate gpa cgpa school");
    const awards = document.querySelector(".edu ul");
    add(awards, "Certifications and awards", "#education", "certification certified certificate award achievement", [...awards.children].map(clean).join("; "));
    add(document.querySelector("#contactText"), "Contact", "#contact", "hire hiring available availability job role contact email reach location located live city relocate open");
    tables = { projects, roles };
}

/* ---------- Tool 1: search (BM25) ---------- */
function search(q) {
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
function run({ select, from, match, org, orderBy, limit }) {
    const where = [];
    let rows = tables[from];
    if (match) {
        where.push(`concat(title, area, tools, summary) RLIKE '(?i)\\\\b${match}'`);
        rows = rows.filter(r => new RegExp(`\\b${escapeRe(match)}`, "i").test(`${r.title} ${r.area} ${r.tools} ${r.summary}`));
    }
    if (org) { where.push(`org LIKE '${org}%'`); rows = rows.filter(r => r.org.startsWith(org)); }
    if (orderBy) rows = [...rows].sort((a, b) => a[orderBy.key] < b[orderBy.key] ? 1 : -1).slice(0, limit);
    const sql = `SELECT ${select} FROM ${from}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}${orderBy ? ` ORDER BY ${orderBy.key} DESC LIMIT ${limit}` : ""}`;
    return { sql, rows };
}
const span = months => {
    const y = Math.floor(months / 12), m = months % 12;
    return [y && `${y} year${y > 1 ? "s" : ""}`, m && `${m} month${m > 1 ? "s" : ""}`].filter(Boolean).join(" and ");
};
const monthName = s => { const [y, m] = s.split("-"); return `${MONTHS[m - 1]} ${y}`; };
const dates = r => `${monthName(r.start)} to ${r.current ? "now" : monthName(r.end)}`;
const ORGS = [[/aditya|birla|abmc|abg/i, "Aditya Birla"], [/fractal/i, "Fractal"], [/subhkam/i, "Subhkam"]];

function table(q) {
    const org = ORGS.find(([re]) => re.test(q))?.[1];
    if (org || /\b(roles?|jobs?|compan(y|ies)|employers?|current(ly)?|longest|now|internships?|interned)\b/i.test(q)) {
        if (org) {
            const { sql, rows } = run({ select: "title, start, end", from: "roles", org });
            const first = rows.map(r => r.start).sort()[0], last = rows.map(r => r.end).sort().at(-1), current = rows.some(r => r.current);
            const months = monthIndex(last) - monthIndex(first) + 1;
            return { call: sql, answer: [para(`${span(months)} at ${rows[0].org}${current ? " so far" : ""}.`), ...list(rows.map(r => [r.title, dates(r), r.hash]))] };
        }
        if (/longest/i.test(q)) {
            const { sql, rows } = run({ select: "title, org, months", from: "roles", orderBy: { key: "months" }, limit: 1 });
            return { call: sql, answer: list(rows.map(r => [`${r.title}, ${span(r.months)}`, r.org, r.hash])) };
        }
        if (/current|\bnow\b/i.test(q)) {
            const { sql, rows } = run({ select: "title, org", from: "roles", orderBy: { key: "start" }, limit: 1 });
            return { call: sql, answer: list(rows.map(r => [`${r.title} at ${r.org}`, dates(r), r.hash])) };
        }
        const { sql, rows } = run({ select: "title, org, start, end", from: "roles" });
        return { call: sql, answer: list(rows.map(r => [`${r.title}, ${r.org}`, dates(r), r.hash])) };
    }
    const match = topic(q);
    const { sql, rows } = run({ select: /how many|count|number of/i.test(q) ? "count(*), title" : "title, result", from: "projects", match });
    if (!rows.length) return { call: sql, answer: para("No project on this page matches that.") };
    const count = rows.length === 1 ? "One project" : `${["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][rows.length] || rows.length} projects`;
    return { call: sql, answer: [para(`${count}${match ? " match" + (rows.length === 1 ? "es" : "") : " on this page"}.`), ...list(rows.map(r => [r.title, r.result, r.hash]))] };
}

/* ---------- Tool 3: the twin from the top of the page ---------- */
function twin(q, memory) {
    const goal = /\bquality|spec\b/i.test(q) ? "quality" : /energy|fuel|cheap|cost/i.test(q) ? "energy" : /production|output|throughput|tonn|fast/i.test(q) ? "production" : null;
    const numbers = (q.replace(/(\d),(\d)/g, "$1$2").match(/\d+(\.\d+)?/g) || []).map(Number);
    const hot = numbers.find(n => n >= 500), feed = numbers.find(n => n < 500);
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
const describe = r => `${r.output.toFixed(0)} t/h of product at ${r.energy.toFixed(2)} GJ/t, with a surface area of ${r.ssa.toFixed(1)} m²/g. That's ${r.inSpec ? "inside" : r.ssa < SPEC.min ? "below" : "above"} the ${SPEC.min} to ${SPEC.max} target. Toy numbers, not a real plant.`;

/* ---------- Supervisor ---------- */
const TOOLSET = { search: { name: "Search", run: search }, table: { name: "Table", run: table }, twin: { name: "Twin", run: twin } };
const SIGNALS = {
    search: [[/\b(have|has|did|do|does|are|is|can)\b.*\b(you|he|she|they|shubham)\b/i, 1], [/\b(experience|familiar|know|explain|describe|why|tell me)\b/i, 1.2], [/\b(where|email|contact|hire|available|based|study|studied|degree|certifi\w*|education|gpa|cgpa)\b/i, 2.5]],
    table: [[/\b(how many|count|number of|list|which|longest|how long|all)\b/i, 1.8], [/\b(projects?|roles?|jobs?|internships?)\b/i, 1.4], [/\b(compan(y|ies)|employers?)\b/i, 2.6], [/\b(aditya|birla|fractal|subhkam)\b/i, 1.6], [/\b(current|currently)\b/i, 1.6]],
    twin: [[/\d\s*(°|deg|celsius|c\b|t\/h|tph|tonn)/i, 3.5], [/\b(temperature|feed( rate)?|calciner|hotter|cooler|operating point|surface area)\b/i, 2], [/\b(best|cheapest|optimal|maximi[sz]e|minimi[sz]e)\b.*\b(run|energy|quality|production|output|fuel|throughput)\b/i, 3], [/\bwhat (if|happens)\b/i, 1.2]],
};
let last = null;

export function classify(q, previous = last) {
    const raw = { search: 0.9, table: 0, twin: 0 };
    for (const [tool, list] of Object.entries(SIGNALS)) for (const [re, w] of list) if (re.test(q)) raw[tool] += w;
    // "And at 1000?" only makes sense next to the question before it.
    const followUp = previous && /^\s*(and|what about|how about|or|now)\b/i.test(q);
    if (followUp) raw[previous.tool] += 2.5;
    const total = Object.values(raw).reduce((n, v) => n + Math.exp(v), 0);
    const votes = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Math.exp(v) / total]));
    const tool = Object.keys(votes).reduce((a, b) => votes[b] > votes[a] ? b : a);
    return { tool, votes, followUp: followUp && tool === previous.tool };
}

export function ask(q) {
    const { tool, votes, followUp } = classify(q);
    const result = TOOLSET[tool].run(q, last?.tool === "twin" || tool !== "twin" ? last?.memory : null);
    last = { tool, memory: result.memory ?? last?.memory };
    return { ...result, tool, votes, note: result.recalled || (followUp ? "read as a follow-up to your last question" : null) };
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
    const votes = make("div", { className: "votes" }, ...Object.entries(r.votes).map(([key, share]) => {
        const el = make("span", { className: key === r.tool ? "won" : "" }, `${TOOLSET[key].name} ${Math.round(share * 100)}%`);
        el.style.setProperty("--p", `${share * 100}%`);
        return el;
    }));
    const trace = make("dl", { className: "trace" },
        make("dt", {}, "Routed to"), make("dd", {}, votes),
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
