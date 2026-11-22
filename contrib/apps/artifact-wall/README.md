# Artifact Wall

A Kiro Crew app that shows every artifact in the library as a grid of thumbnails.

- Group by session (the session that saved it), folder, or day. Newest group first.
- HTML, widget and SVG artifacts render as scaled, fully sandboxed previews
  (`sandbox=""`: no scripts, no same-origin). Images load from the asset route.
  Markdown, text and JSON show the list snippet. Other kinds show a type icon.
- Previews load only while a tile is on screen, and HTML previews unload when it
  scrolls away. Groups over 12 items are collapsed behind "Show all".
- Filter by type, search by name, tag or session title.
- Clicking a tile opens the core artifact viewer at `/artifacts/<slug>`.

No backend. The page reads `GET /api/artifacts?snippet=1`, `GET /api/artifact-folders`,
`GET /api/artifacts/<slug>` (HTML and SVG content) and `GET /api/artifacts/<slug>/asset`
(images). It never writes.

## Build and install

```bash
cd ui
npm install        # or link an existing node_modules with react and vite
npm run build      # writes ui/dist/index.mjs
cp -r dist ../dist
kirocrew app install /path/to/artifact-wall
kirocrew app enable artifact-wall
```

The gateway picks the app up after a restart.

## Tests

`ui/src/group.test.ts` covers filtering, grouping and tile choice. Run with
`npx vitest run` from `ui/`.
