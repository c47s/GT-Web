#!/usr/bin/env node
// Usage:
//   node manage.js add <username> <password>
//   node manage.js delete <username>
//   node manage.js list
//   node manage.js invite --max-uses <n> --ttl <duration>   (e.g. 7d, 24h, 90m)
//   node manage.js invites

const db     = require("./database");
const util   = require("./util")

const PORT     = process.env.PORT     || util.warnDefault(3000, "PORT");
const BASE_URL = process.env.BASE_URL || util.warnDefault(`http://localhost:${PORT}`, "BASE_URL");

const log = util.makeLogger({});

// Parse a TTL string like "7d", "24h", "90m" into milliseconds
function parseTTL(ttl) {
  const match = ttl.match(/^(\d+)(d|h|m)$/);
  if (!match) {
    log.error(`Invalid TTL '${ttl}'. Use a number followed by d, h, or m (e.g. 7d, 24h, 90m).`);
    process.exit(1);
  }
  const n = parseInt(match[1]);
  const unit = { d: 864e5, h: 36e5, m: 6e4 }[match[2]]; // ms per day/hour/minute
  return n * unit;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) {
      args[argv[i].slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

const [,, command, ...rest] = process.argv;

async function main() {
  switch (command) {
    case "add": {
      const [username, password] = rest;
      if (!username || !password) {
        log.error("Usage: node manage.js add <username> <password>");
        process.exit(1);
      }
      db.setUser(username, password)
      log.log(`User '${username}' saved.`);
      break;
    }

    case "delete": {
      const [username] = rest;
      if (!username) {
        log.error("Usage: node manage.js delete <username>");
        process.exit(1);
      }
      const result = db.delUser(username);
      if (result.changes === 0) log.log(`User '${username}' not found.`);
      else log.log(`User '${username}' deleted.`);
      break;
    }

    case "list": {
      const rows = db.getUsers();
      if (rows.length === 0) log.log("No users.");
      else rows.forEach(r => log.log(r.username));
      break;
    }

    case "invite": {
      const args = parseArgs(rest);
      if (!args.ttl || !args["max-uses"]) {
        log.error("Usage: node manage.js invite --max-uses <n> --ttl <duration>");
        process.exit(1);
      }
      const maxUses  = parseInt(args["max-uses"]);
      const expiresAt = Date.now() + parseTTL(args.ttl);
      const token = db.generateInvite(maxUses, expiresAt)
      log.log(`${BASE_URL}/register?invite=${token}`);
      break;
    }

    case "invites": {
      const rows = db.getInvites();
      if (rows.length === 0) { log.log("No invites."); break; }
      const now = Date.now();
      for (const r of rows) {
        const expired = r.expires_at < now;
        const expiry  = new Date(r.expires_at).toISOString();
        log.log(`${r.token}  uses: ${r.uses}/${r.max_uses}  expires: ${expiry}${expired ? "  [EXPIRED]" : ""}`);
      }
      break;
    }

    default:
      log.error("Usage: node manage.js [add | delete | list | invite | invites] ...");
      process.exit(1);
  }
}

main().catch(err => { log.error(err.message); process.exit(1); });
