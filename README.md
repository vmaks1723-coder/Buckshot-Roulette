# LAST CHARGE — 3D

A procedural 3D arcade game built with Three.js, Express and Socket.IO. The tabletop device is a fictional energy emitter with abstract red/blue charge tokens; it is not a real-world weapon simulator.

## Run locally

Requirements: Node.js 18 or newer.

```bash
npm install
npm start
```

Open <http://localhost:3000>.

## Online multiplayer

1. Open the game and choose **Создать онлайн-комнату**.
2. Send the six-character room code to another player.
3. The second player enters the code and presses **Войти**.
4. When both players are shown as connected, the room creator presses **Начать матч**.
5. The server validates turns and tools and synchronizes energy, charge count, round, and match state for both players.

A short disconnect can be recovered automatically. The server keeps a disconnected player seat for up to 60 seconds; refreshing the page in the same browser session attempts to resume the room.

## Deploy to Railway

1. Push the project folder to a GitHub repository.
2. Create a Railway project and deploy that repository as a Node.js service.
3. Railway uses the `start` script (`npm start`) and the service's `PORT` environment variable automatically.
4. The app binds to `0.0.0.0` and exposes `/health` for health checks.
5. No database or extra environment variables are required.

**Important:** room state is stored in server memory. Run one Railway service replica for this version; horizontal scaling requires a shared Socket.IO adapter and shared room storage. A server restart clears active rooms.

Three.js is loaded in the browser from jsDelivr CDN. Socket.IO's browser client is served by the Express/Socket.IO server from `/socket.io/socket.io.js`.

## Controls

- Play solo against the Dealer or create/join a private online room.
- Click the glowing energy emitter on the table to choose a target.
- Click a 3D tool on the table to use it.
- Toggle sound with the bottom controls.

## Project structure

```text
.
├── package.json
├── server.js
├── railway.json
├── README.md
└── public
    ├── index.html
    └── game.js
```
