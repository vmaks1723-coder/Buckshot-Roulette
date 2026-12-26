# LAST CHARGE — 3D

A browser-based, procedural 3D game built with Three.js and an Express static server. The game uses a fictional energy emitter and abstract charge tokens; it does not model a real firearm.

## Run locally

Requirements: Node.js 18 or newer.

```bash
npm install
npm start
```

Open <http://localhost:3000>.

## Deploy to Railway

1. Create a new Railway project and deploy this folder from a GitHub repository.
2. Railway detects the Node.js project from `package.json`.
3. Set the service start command to `npm start` if Railway does not detect it automatically.
4. No environment variables are required. The server binds to `0.0.0.0` and uses Railway's `PORT` value.
5. The `/health` endpoint returns a small JSON health check.

Three.js is loaded in the browser from jsDelivr CDN, so it is intentionally not an npm dependency.

## Controls

- Click **Начать сеанс**.
- Click the glowing energy emitter on the table to choose a target.
- Click a 3D tool on the table to use it.
- Toggle sound with the bottom-right control.

## Project structure

```text
.
├── package.json
├── server.js
├── README.md
└── public
    ├── index.html
    └── game.js
```
