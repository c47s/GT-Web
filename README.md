# gt-web

A lightweight web server that lets you play GridTactics in a browser via the xterm.js terminal emulator.

---

## Requirements

- Node.js 18+
- `node-gyp` build tools (for `node-pty`) — usually satisfied by:
  ```
  # Debian / Ubuntu
  sudo apt install python3 make g++

  # macOS (Xcode CLI tools)
  xcode-select --install
  ```
- `gt-client` available on your `$PATH` (or configure `GT_BINARY` below)

---

## Setup

```bash
npm install
npm start
```

The server listens on **http://0.0.0.0:3000** by default.

---

## How it works

```
Browser (xterm.js)
      |
      |  WebSocket (JSON messages)
      |
  server.js (Express + ws)
      |
      |  node-pty PTY
      |
  gt-client --server ... --port ...
      |
      | GridTactics API
      |
  gt-server
```

---

## Production notes

- Put **nginx** (or similar) in front to handle TLS — WebSockets work fine over `wss://`.
- Consider rate-limiting new WebSocket connections to prevent spawn abuse.
- `gt-client` is spawned with the server process's environment. But that's okay. You trust `gt-client`, right?
