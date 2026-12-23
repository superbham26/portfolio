/* Runs in <head> before first paint: marks JS as available and applies a saved theme without a flash. */
if (location.protocol !== "file:") document.documentElement.classList.add("js");   // modules don't load from file://
try {
    const saved = localStorage.getItem("theme");
    if (saved) document.documentElement.dataset.theme = saved;
} catch { /* storage blocked: follow the system */ }
