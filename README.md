# Madrid · A-Live Twin

Gemelo digital biomédico de Madrid, por BioBrains · EpistemAI.

Web: https://cblancovel.github.io/madrid-twin-web/

Cada hora, `.github/workflows/actualizar.yml` ejecuta `scripts/fetch-week.mjs` (Google News, Europe PMC y ClinicalTrials.gov; solo datos públicos), guarda `data/week.json` y publica la web en GitHub Pages.
