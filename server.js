const express    = require("express");
const http       = require("http");
const session    = require("express-session");
const SqliteSessionStore = require("./session-store");
const { WebSocketServer } = require("ws");
const pty        = require("node-pty");
const db         = require("./database")
const util       = require("./util")

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const PORT      = process.env.PORT           || util.warnDefault(3000, "PORT");
const BASE_URL  = process.env.BASE_URL       || util.warnDefault(`http://localhost:${PORT}`, "BASE_URL");
const GT_SERVER = process.env.GT_SERVER      || util.warnDefault("localhost", "GT_SERVER");
const GT_PORT   = process.env.GT_PORT        || util.warnDefault("8888", "GT_PORT");
const GT_BINARY = process.env.GT_BINARY      || util.warnDefault("gt-client", "GT_BINARY");
const SECRET    = process.env.SESSION_SECRET
  || (() => { throw new Error("SESSION_SECRET environment variable is not set"); })();

// ---------------------------------------------------------------------------
// Logging
// ---------------------------------------------------------------------------

// Convenience wrapper for HTTP request handlers
function reqLogger(req, username) {
  return util.makeLogger({
    addr: req.socket.remoteAddress,
    port: req.socket.remotePort,
    page: req.originalUrl,
    username,
  });
}

// ---------------------------------------------------------------------------
// Session middleware (shared between Express and WebSocket)
// ---------------------------------------------------------------------------
const sessionMiddleware = session({
  store: new SqliteSessionStore(db.db),
  secret: SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: true },
});

// ---------------------------------------------------------------------------
// Express app
// ---------------------------------------------------------------------------
const COMMON_HEAD = `<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />

<meta property="og:title"       content="GridTactics" />
<meta property="og:description" content="A strategy game by c47s." />
<meta property="og:type"        content="website" />
<meta property="og:url"         content="${BASE_URL}" />
<meta property="og:image"       content="${BASE_URL}/preview.png" />
<meta name="twitter:card"       content="summary_large_image" />

<link rel="icon" href="/favicon.ico" />
<link rel="stylesheet" href="/style.css" />`

const app    = express();
const server = http.createServer(app);

app.use(sessionMiddleware);
app.set("trust proxy", 1);
app.use(express.urlencoded({ extended: false }));

// Served publicly — no need to protect these static library files
app.use("/xterm",           express.static("node_modules/@xterm/xterm/lib"));
app.use("/xterm",           express.static("node_modules/@xterm/xterm/css"));
app.use("/xterm-addon-fit", express.static("node_modules/@xterm/addon-fit/lib"));

app.get("/", (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  ${COMMON_HEAD}
  <title>GridTactics</title>
</head>
<body class="landing">
  <main class="landing-content">
    <h1>GridTactics</h1>
    <p>A strategy game.</p>
    <a class="btn play-btn" href="/play">Play</a>
  </main>
</body>
</html>
`);
});

app.get("/login", (req, res) => {
  if (req.session.username) return res.redirect("/play");
  res.send(loginPage())
});

function loginPage(error = "") {
  const errorHtml = error === "invalid"
    ? '<p class="error">Invalid username or password.</p>'
    : error
    ? '<p class="error">Something went wrong. Try again, or tell c47s something broke...</p>'
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${COMMON_HEAD}
  <title>Login — GridTactics</title>
</head>
<body class="centered">
  <form class="panel" method="POST" action="/login">
    <h1>GridTactics</h1>
    <input type="text"     name="username" placeholder="Username" autofocus autocomplete="username"         required />
    <input type="password" name="password" placeholder="Password"          autocomplete="current-password" required />
    <button type="submit">Login</button>
    ${errorHtml}
  </form>
</body>
</html>`;
}

function invalidInvitePage(error) {
  const [error_header, error_message]
    = error === "required"  ? ["Invite required", "You need a valid invite link to create an account."]
    : error === "not-found" ? ["Invalid invite", "Are you sure that's a real invite link?"]
    : error === "expired"   ? ["Invalid invite", "This invite link has expired."]
    : error === "exhausted" ? ["Invalid invite", "This invite link has been used up."]
    : ["Invalid invite error", "The error itself is invalid...?"];

  return `<!DOCTYPE html>
  <html lang="en">
  <head>
  ${COMMON_HEAD}
  <title>Invite Error — GridTactics</title>
  </head>
  <body class="centered">
  <div class="panel invite-error">
  <h1>${error_header}</h1>
  <p>${error_message}</p>
  <p><a href="/login">Log in</a> if you already have an account.</p>
  </div>
  </body>
  </html>`
}

function registerPage(invite, error = "") {
  const errorHtml = error === "taken"
                  ? '<p class="error">That username is already taken.</p>'
                  : error === "missing-field"
                  ? '<p class="error">Please enter a username and password.</p>'
                  : error
                  ? '<p class="error">Something went wrong. Try again, or tell c47s something broke...</p>'
                  : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
  ${COMMON_HEAD}
  <title>Register — GridTactics</title>
</head>
<body class="centered">
  <form class="panel" method="POST" action="/register?invite=${invite}">
    <h1 class="green">Create account</h1>
    <input type="text"     name="username" placeholder="Username" autofocus autocomplete="username"     required />
    <input type="password" name="password" placeholder="Password"          autocomplete="new-password" required />
    <input type="hidden"   name="invite"   value="${invite}" />
    <button type="submit">Register</button>
    <p class="hint">Already have an account? <a href="/login">Log in</a></p>
    ${errorHtml}
  </form>
</body>
</html>`
}

app.get("/register", (req, res) => {
  const log = reqLogger(req);
  if (req.session.username) return res.redirect("/play");
  const invite = req.query.invite || "";
  if (!invite) {
    return res.send(invalidInvitePage("required"));
  }
  const inviteStatus = db.checkInvite(invite);
  if (inviteStatus !== "ok") return res.send(invalidInvitePage(inviteStatus));
  res.send(registerPage(invite));
});

app.post("/register", async (req, res) => {
  if (req.session.username) return res.redirect("/play");
  const { username, password, invite = "" } = req.body;
  const log = reqLogger(req, username);

  if (!username || !password) {
    return res.send(registerPage(invite, "missing-field"));
  }

  try {
    const result = await db.registerFromInvite(invite, username, password)
    if (result === "taken") return res.send(registerPage(invite, "taken"));
    if (result !== "ok")    return res.send(invalidInvitePage(result));

    log.log("Registered");
    req.session.regenerate((err) => {
      if (err) {
        log.error("Session regenerate error:", err.message);
        return res.send(registerPage(invite, "1"));
      }
      req.session.username = username;
      return res.redirect("/play");
    });
  } catch (err) {
    log.error("Registration error:", err.message);
    return res.send(registerPage(invite, "1"));
  }
});

app.post("/login", async (req, res) => {
  const { username, password } = req.body;
  const log = reqLogger(req, username);
  try {
    if (await db.checkPass(username, password)) {
      // regenerate() issues a new session ID before writing to it,
      // preventing session fixation attacks
      req.session.regenerate((err) => {
        if (err) {
          log.error("Session regenerate error:", err.message);
          return res.send(loginPage("internal"));
        }
        req.session.username = username;
        log.log("Logged in");
        res.redirect("/play");
      });
    } else {
      log.warn("Failed login attempt");
      res.send(loginPage("invalid"));
    }
  } catch (err) {
    log.error("Login error:", err.message);
    res.send(loginPage("internal"));
  }
});

app.use(express.static("public"));

app.get("/logout", (req, res) => {
  const log = reqLogger(req, req.session.username);
  log.log("Logged out");
  req.session.destroy(() => res.redirect("/login"));
});

app.use((req, res, next) => {
  if (!req.session.username) return res.redirect("/login");
  next();
});

app.get("/play", (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
  ${COMMON_HEAD}
  <title>Play — GridTactics</title>
  <link rel="stylesheet" href="/xterm/xterm.css" />
  <script src="/xterm/xterm.js"></script>
  <script src="/xterm-addon-fit/addon-fit.js"></script>
</head>
<body class="play centered">
  <div id="terminal"></div>
  <script src="/term.js"></script>
</body>
</html>
`)
});

// ---------------------------------------------------------------------------
// WebSocket server
// ---------------------------------------------------------------------------
// noServer mode lets us intercept the HTTP upgrade event manually,
// so we can run the session middleware and check auth before the
// WebSocket handshake completes
const wss = new WebSocketServer({ noServer: true });

const EXPECTED_ORIGIN = new URL(BASE_URL).origin;
server.on("upgrade", (req, socket, head) => {
  // Reject WS requests coming from other domains (Potential CSWSH)
  if (req.headers.origin !== EXPECTED_ORIGIN) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.destroy();
    return;
  }

  // WebSocket upgrade requests don't go through the Express middleware stack,
  // so we run the session middleware manually here
  sessionMiddleware(req, {}, () => {
    if (!req.session.username) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });
});

wss.on("connection", (ws, req) => {
  const { username } = req.session;
  const log = util.makeLogger({
    addr: req.socket.remoteAddress,
    port: req.socket.remotePort,
    username,
  });

  log.log("Connected");

  let proc;
  try {
    proc = pty.spawn(GT_BINARY, ["--server", `http://${GT_SERVER}:${GT_PORT}`, "--username", username], {
      name: "xterm-256color",
      cols: 80,
      rows: 24,
      env: process.env,
    });
  } catch (err) {
    log.error(`Failed to spawn ${GT_BINARY}:`, err.message);
    ws.close(1011, "Failed to start game client");
    return;
  }

  log.log(`Spawned ${GT_BINARY} (pid ${proc.pid})`);

  proc.onData((data) => ws.readyState === ws.OPEN && ws.send(data));
  proc.onExit(({ exitCode, signal }) => {
    log.log(`PID ${proc.pid} exited (code=${exitCode} signal=${signal})`);
    ws.close();
  });

  ws.on("message", (msg) => {
    try {
      const parsed = JSON.parse(msg);
      if (parsed.type === "input")  proc.write(parsed.data);
      if (parsed.type === "resize") proc.resize(parsed.cols, parsed.rows);
    } catch (err) {
      log.error("Failed to handle message:", err.message);
    }
  });

  ws.on("close", () => {
    log.log(`Disconnected (pid ${proc.pid})`);
    try { proc.kill(); } catch {}
  });

  ws.on("error", (err) => log.error("WebSocket error:", err.message));
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
server.listen(PORT, () => util.makeLogger({}).log(`Listening on http://0.0.0.0:${PORT}`));
