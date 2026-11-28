# Project structure

- `index.html` — application shell / markup
- `css/shelfsense.css` — ShelfSense custom styles
- `js/theme-init.js` — early theme initialization
- `js/shelfsense.js` — application logic and UI behavior
- `assets/` — ShelfSense image assets
- `config.js` — non-secret runtime configuration
- `data/` — data notes/placeholders; live store data is Firestore-backed with a local cache
- `docs/` — project notes
- `legacy/` — untouched latest standalone single-file build for recovery/reference
- `tests/` — source smoke checks
- `vendor/` — third-party dependency notes
- `server.mjs` — local static server
