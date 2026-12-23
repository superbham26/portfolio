# Shubham Jain — Portfolio

Personal portfolio of a Forward Deployed Engineer building production agentic AI and prescriptive ML for heavy manufacturing.

**Live site:** https://superbham26.github.io/portfolio/

[![Portfolio preview](assets/og-image.png)](https://superbham26.github.io/portfolio/)

## What's on the page

- **A working digital twin.** The hero is a toy alumina calciner. Set what matters (production, quality, energy) and a particle swarm searches for the best operating point, live. The coefficients are invented; there is no plant data in this repo.
- **A miniature supervisor agent.** It scores a question against keyword rules, routes it to one of three tools (BM25 search over the page, a small query engine over projects and roles, or the twin), remembers the last turn, and shows its working. No language model and no network calls.
- **Eight projects**, each with its own link, such as [`#digital-twin`](https://superbham26.github.io/portfolio/#digital-twin).
- **One colour rule**, borrowed from control rooms: the screen stays grey, and orange is reserved for live values and results.

It follows the system's light or dark theme, respects reduced motion and increased contrast, works by keyboard, and prints cleanly. Everything except the two demos works without JavaScript.

## Tech

Plain HTML, CSS and JavaScript modules. No framework, no build step, no dependencies, no third-party requests.

```
index.html            All content, including project details
404.html              Not-found page
css/styles.css        Styles and theme tokens
js/init.js            Runs before first paint: theme and JS flag
js/twin-model.js      The toy calciner and the particle swarm, no DOM
js/operating-map.js   Draws the map and runs the console under it
js/agent.js           Routing rules, tools and memory for the Ask section
js/main.js            Theme, project sheet, contact
tests/                Twin model tests, and questions the agent must answer
assets/fonts/         Archivo, subset and self-hosted (SIL Open Font License)
resume.pdf            Downloadable résumé
```

The agent reads its knowledge from `index.html` when the page loads, so editing the page is all it takes to keep its answers current.

## Run locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Test

```sh
node --test
```

That covers the twin model. For the agent, serve the site and open http://localhost:8000/tests/ask.html.

## Deployment

Hosted on GitHub Pages from the `main` branch root. Every push to `main` goes live.

## License

The code is available under the [MIT License](LICENSE). The Archivo font is under the [SIL Open Font License](assets/fonts/OFL.txt). The written content, résumé and images are © Shubham Jain, all rights reserved.
