# LAST CHARGE — 3D

A procedural 3D tabletop arcade game built with Three.js, Express and Socket.IO. The models are original geometry made for this project; original Buckshot Roulette game files, models and textures are not included. The tabletop long-gun-shaped prop is decorative and non-functional.

## Run locally

Requirements: Node.js 18 or newer.

```bash
npm install
npm start
```

Open <http://localhost:3000>.

## Game modes

### Solo

Enter a participant name in the contract screen and start a three-stage match against the Dealer AI.

### Online table

1. Every participant enters a name on the contract screen.
2. One player creates a room and shares the six-character code.
3. Other players enter the same code. There is no fixed two-player seat limit; the lobby accepts additional participants.
4. When at least two people are connected, the room host starts the match.
5. Multiplayer uses one shared table and has no Dealer. Players take turns, choose another participant or themselves, and the server validates every action.

The server stores room state in memory. A disconnected player has 60 seconds to reconnect. Run one Railway replica for this version; horizontal scaling requires shared room storage and a Socket.IO adapter. A server restart clears active rooms.

## Deploy to Railway

1. Push the project folder to a GitHub repository.
2. Create a Railway project and deploy that repository as a Node.js service.
3. Railway uses the `start` script (`npm start`) and the service's `PORT` environment variable automatically.
4. The app binds to `0.0.0.0` and exposes `/health` for health checks.
5. No database or extra environment variables are required.

Three.js is loaded in the browser from jsDelivr CDN. Socket.IO's browser client is served by Express from `/socket.io/socket.io.js`.

## Controls

- Click the tabletop prop to choose a target.
- Click a 3D item to use it: magnifying glass, cigarettes, beer, hacksaw or handcuffs.
- Use the buttons to switch targets or inspect the charge queue.
- Toggle sound in the bottom controls.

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
