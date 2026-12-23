# Shubham Jain, portfolio

The portfolio of a Forward Deployed Engineer who builds agentic AI and prescriptive ML for heavy manufacturing. The page describes that work and also runs two small versions of it.

**Live site:** https://superbham26.github.io/portfolio/

[![The headline "Builds systems people use every day" beside a contour map, with the best operating point glowing orange](assets/og-image.png)](https://superbham26.github.io/portfolio/)

## What's on the page

- **A working digital twin.** The hero is a toy alumina calciner. Set what matters (production, quality, energy) and a particle swarm searches for the best operating point. The three pull against each other: running faster makes more product, but less of it is right first time. The coefficients are invented, and there is no plant data in this repo.
- **A miniature supervisor agent.** It scores a question against keyword rules, routes it to one of three tools (BM25 search over the page, a small query engine over projects and roles, or the twin), remembers the last turn, and shows its working. It says so when the page has no answer. No language model and no network calls.
- **Nine projects**, each with its own link, such as [`#supervisor-agent`](https://superbham26.github.io/portfolio/#supervisor-agent), [`#digital-twin`](https://superbham26.github.io/portfolio/#digital-twin) and [`#fleet-health`](https://superbham26.github.io/portfolio/#fleet-health).
- **Experience, skills, education and achievements** in full on the page, with a résumé to download.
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
js/main.js            Theme, menu, project sheet and its links
tests/                Twin model tests, and questions the agent must answer
assets/fonts/         Archivo, subset and self-hosted (SIL Open Font License)
resume.pdf            Downloadable résumé
```

## Update the content

Everything is in `index.html`. The agent reads it when the page loads, so its answers follow the page.

- **Add a project:** add a link to the Work section, and an `<article>` with the matching `id` under `#details`. Copy an existing one: the agent needs its `data-area`, `data-result`, `.lead`, `.flow`, `.body` and `.tools-used`.
- **Add a role:** add an `<article data-role>` under Experience, with `<time datetime="YYYY-MM">` for its dates. Leave out the end date for a current role.
- **Replace the résumé:** overwrite `resume.pdf`. The site links to that filename, so keep it the same.

Then run the tests below. The agent's questions catch answers that a wording change has broken.

## Run locally

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Test

```sh
node --test
```

That covers the twin model: the swarm must match an exhaustive search, and every priority must move the result. It needs a recent version of Node and nothing to install.

For the agent, serve the site and open http://localhost:8000/tests/ask.html. It asks 37 questions and lists any wrong answers.

## Deployment

Hosted on GitHub Pages from the `main` branch root. Every push to `main` goes live within a few minutes.

## License

The code is available under the [MIT License](LICENSE). The Archivo font is under the [SIL Open Font License](assets/fonts/OFL.txt). The written content, résumé and images are © Shubham Jain, all rights reserved.
