import { startMap } from "./operating-map.js";
import { startAgent } from "./agent.js";

const $ = id => document.getElementById(id);
const root = document.documentElement;

$("year").textContent = new Date().getFullYear();
startMap();
startAgent();

/* ---------- Theme: follow the system unless the visitor picks one ---------- */
const toggle = $("themeToggle"), prefersDark = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (root.dataset.theme || (prefersDark.matches ? "dark" : "light")) === "dark";
const syncToggle = () => toggle.setAttribute("aria-label", isDark() ? "Switch to light mode" : "Switch to dark mode");
syncToggle();
prefersDark.addEventListener("change", syncToggle);
toggle.addEventListener("click", () => {
    root.dataset.theme = isDark() ? "light" : "dark";
    try { localStorage.setItem("theme", root.dataset.theme); } catch { /* storage blocked: lasts for this visit */ }
    syncToggle();
});

$("menu").addEventListener("click", e => { if (e.target.closest("a") && $("menu").matches(":popover-open")) $("menu").hidePopover(); });

/* ---------- Project sheet: every project has its own URL, and Back closes it ---------- */
const sheet = $("sheet"), projects = [...document.querySelectorAll("#details article")];
let opener = null, pushed = false;
const fromHash = () => projects.find(p => `#${p.id}` === location.hash);

function show(project) {
    $("sheetBody").innerHTML = project.innerHTML;
    const heading = $("sheetBody").querySelector("h2");
    heading.id = "sheetTitle";
    heading.tabIndex = -1;
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    // A tick later, because following a #link moves focus after this runs.
    setTimeout(() => heading.focus());
    const i = projects.indexOf(project);
    for (const [button, step] of [[$("sheetPrev"), -1], [$("sheetNext"), 1]]) {
        const other = projects[(i + step + projects.length) % projects.length];
        button.textContent = (step < 0 ? "Previous: " : "Next: ") + other.querySelector("h2").textContent;
        button.onclick = () => { history.replaceState(null, "", `#${other.id}`); show(other); };
    }
}

document.addEventListener("click", e => {
    const link = e.target.closest("a[data-sheet]");
    if (!link || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    opener = link;
    history.pushState(null, "", link.hash);
    pushed = true;
    show(fromHash());
});
$("sheetClose").addEventListener("click", () => sheet.close());
sheet.addEventListener("click", e => {
    if (e.target === sheet) return sheet.close();
    const link = e.target.closest(".try a");
    if (!link) return;
    // Leaving for a demo on the page: go there instead of back to the tile.
    e.preventDefault();
    opener = null; pushed = false;
    history.replaceState(null, "", link.hash);
    sheet.close();
    document.querySelector(link.hash).scrollIntoView();
    if (link.hash === "#ask") $("askInput").focus({ preventScroll: true });
});
sheet.addEventListener("close", () => {
    if (fromHash()) {
        if (pushed) history.back();
        else history.replaceState(null, "", location.pathname + location.search);
    }
    pushed = false;
    opener?.focus({ preventScroll: true });
    opener = null;
});
addEventListener("popstate", () => {
    const project = fromHash();
    if (project) show(project);
    else if (sheet.open) { pushed = false; sheet.close(); }
});
if (fromHash()) {
    if (document.readyState === "complete") show(fromHash());
    else addEventListener("load", () => show(fromHash()), { once: true });
}

/* ---------- Digital twin tile: a cloud of simulated runs and the few nobody can beat ---------- */
const art = $("frontArt");
let seed = 7;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const runs = Array.from({ length: 130 }, () => {
    const a = random() * Math.PI / 2, r = 0.25 + 0.75 * Math.sqrt(random());
    return { x: 24 + 350 * r * Math.sin(a) ** 0.8, y: 204 - 186 * r * Math.cos(a) ** 0.8 };
});
const front = runs.filter(p => !runs.some(q => q !== p && q.x >= p.x && q.y <= p.y)).sort((a, b) => a.x - b.x)
    .filter((p, i, all) => !i || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) > 9);
art.innerHTML = runs.map(p => `<circle class="dot" cx="${p.x}" cy="${p.y}" r="3.5"/>`).join("")
    + `<path class="hot-line" d="M${front.map(p => `${p.x} ${p.y}`).join("L")}"/>`
    + front.map(p => `<circle class="hot-dot" cx="${p.x}" cy="${p.y}" r="5.5"/>`).join("");

/* ---------- Contact ---------- */
$("copyEmail").addEventListener("click", async e => {
    const button = e.currentTarget, address = $("email").href.replace("mailto:", "");
    try { await navigator.clipboard.writeText(address); button.textContent = "Copied"; }
    catch { button.textContent = address; return; }
    setTimeout(() => { button.textContent = "Copy address"; }, 1800);
});
