# Working on Auxa

- **Before any UI work, read `docs/DESIGN.md`.** It is the design language: genre, tokens, components, voice and the checklist every screen must pass.
- Use the tokens in `src/tokens.css` (sizes `--fs-*`, space `--s-*`, corners `--r-*`, `--accent`, `--warm`, `--ease`, `--t-*`). Do not add raw px sizes, corners, colors or easings.
- Score and keys stay paper-white in both themes.
- Copy: American spelling, no em dashes, warm and specific (see the voice table in `docs/DESIGN.md`).
- Check every UI change at 393 px wide and on desktop, in dark and light.
- Cards stacked on a page get their space from one rule (`.page > .card + .card` in `src/styles.css`). Don't give a card its own margin-top or margin-bottom; if cards sit inside another container, give that container a `gap`.
