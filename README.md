# Frameforge — Local OBS Overlay Studio

Frameforge is a local-first React/TypeScript studio for assembling broadcast overlays from transparent graphics and editable text. Projects and imported image assets are stored in the browser's IndexedDB; each overlay renders at `/overlay/<slug>` on a lightweight, transparent renderer entry point. A small Express/WebSocket process serves production files and synchronizes controls and assets with Browser Sources.

## Requirements

- Ubuntu/Linux desktop
- Node.js 20.19+ or 22.12+ and npm
- OBS Studio with the Browser Source feature

## Install and run locally

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173`. Vite serves the studio and proxies WebSocket/API traffic to the local realtime service on port `8787`. Both services bind to loopback by default; they are not exposed directly to the LAN. Projects and assets are kept in the current browser profile and are available offline after the app has loaded.

## Production build

```bash
npm install
npm run build
npm start
```

The production server serves `dist/` and the WebSocket endpoint on `http://127.0.0.1:4173`. `PORT` can override the port. `npm run preview` is intended for checking the static Vite build; use `npm start` for the combined production HTTP/WebSocket server.

## OBS Browser Sources

1. Open **OBS integration** in Frameforge and copy the URL for the overlay you want.
2. In OBS, add a **Browser Source** and paste the URL. On the same machine, use `http://127.0.0.1:4173/overlay/<slug>` in production or `http://127.0.0.1:5173/overlay/<slug>` in development.
3. Set the Browser Source width and height to the values shown in the studio. The source has a transparent background and no studio navigation or scrollbars.
4. Open **Live controls** to publish the latest project state and operate visibility, entrance/exit animations, editable text layers, and the countdown timer. Put `{{timer}}` in a text layer to display the countdown.

Each source subscribes by overlay slug, so a separate OBS browser profile does not need the studio's IndexedDB. The control panel publishes image data to the local realtime service, which persists the latest snapshot under `.studio-runtime/` for renderer refresh/reconnect recovery.

## Remote access with ngrok

Use the production server, not Vite's development server. Set a long random control token before starting it:

```bash
STUDIO_CONTROL_TOKEN="$(openssl rand -hex 32)" npm start
```

In a second terminal, start an HTTPS tunnel to the loopback production port:

```bash
ngrok http http://127.0.0.1:4173
```

Use the ngrok HTTPS origin in the OBS integration page to copy public overlay URLs. The control page prompts for `STUDIO_CONTROL_TOKEN`, and the WebSocket server rejects publish commands without it. Keep the token secret, use ngrok's own access controls where available, and stop the tunnel when finished. Overlay URLs are viewable by anyone who receives them; do not put private content in a public overlay. Do not tunnel the Vite development server or expose port `8787` directly.

## Projects, assets, and backups

- Import transparent PNG, SVG, JPEG, or WebP assets from **Assets** or the editor. Rename assets and move them into named folders from the asset card actions.
- Compose text and image layers, move them on the canvas, reorder, lock, hide, duplicate, delete, and edit position, dimensions, opacity, rotation, text styling, and animation settings.
- The editor autosaves to IndexedDB. **Backup** downloads a JSON workspace backup containing overlays and embedded asset data; **Import** merges a backup into the current workspace.
- Backups can be large because image bytes are embedded. Keep a separate copy of important exports.
- Clearing browser site data removes the local IndexedDB workspace. Restore it with **Import**.

## Architecture

- `src/App.tsx`: studio navigation, dashboard, editor, asset library, live controls, OBS guide.
- `src/Renderer.tsx` and `renderer.html`: independent transparent Browser Source entry point; no studio dashboard bundle is loaded by OBS.
- `src/store.ts` and `src/db.ts`: Zustand state and IndexedDB persistence for projects/assets.
- `server.ts`: loopback Express host, authenticated optional control publishing, WebSocket subscriptions, and persisted renderer snapshots.
- `src/realtime.ts`: reconnecting browser WebSocket client. Renderer subscriptions are keyed by URL slug.

## Useful commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Local studio and realtime server |
| `npm run build` | Type-check and create production studio/renderer bundles |
| `npm start` | Serve the production build and WebSocket endpoint |
| `npm run preview` | Preview the Vite output (without the combined WebSocket host) |
