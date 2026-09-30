const Database = require("better-sqlite3");
const bcrypt = require("bcrypt");
const crypto = require("crypto");
const util   = require("./util");

const DB_PATH     = process.env.DB_PATH  || util.warnDefault("data.db", "DB_PATH");

const SALT_ROUNDS = 12;
const INSERT_USER_QUERY = "INSERT INTO users (username, password_hash) VALUES (?, ?)";

const db = new Database(DB_PATH);
db.exec(`
CREATE TABLE IF NOT EXISTS users (
    username TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS invites (
    token      TEXT PRIMARY KEY,
    max_uses   INTEGER NOT NULL,
    uses       INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL
);
`);



function generateToken() {
    return crypto.randomBytes(6).toString("base64url");
}

function generateInvite(maxUses, expiresAt, token = generateToken()) {
    db.prepare("INSERT INTO invites (token, max_uses, expires_at) VALUES (?, ?, ?)").run(token, maxUses, expiresAt);
    return token
}

function delInvite(token) {
    return db.prepare("DELETE FROM invites WHERE token = ?").run(token);
}

function getInvites() {
    return db.prepare("SELECT * FROM invites ORDER BY expires_at").all();
}

function checkInvite(invite) {
    // Security note: these result strings may be sent as URL params and thus seen by the user.
    const row = db.prepare("SELECT * FROM invites WHERE token = ?").get(invite);
    if (!row)                        return "not-found";
    if (row.expires_at < Date.now()) return "expired";
    if (row.uses >= row.max_uses)    return "exhausted";
    return "ok";
}



async function hashPass(password) {
    return await bcrypt.hash(password, SALT_ROUNDS);
}

const SKULL = bcrypt.hashSync("skull", SALT_ROUNDS); // Thwart timing attacks
async function checkPass(username, password) {
    const row = db.prepare("SELECT password_hash FROM users WHERE username = ?").get(username);
    return await bcrypt.compare(password, row?.password_hash ?? SKULL) && !!row;
}

async function insertUser(username, password, resetPassword) {
    const hash = await hashPass(password);
    // ON CONFLICT means this can also serve as a password reset for existing users
    const ON_CONFLICT_SET_PASS = "ON CONFLICT(username) DO UPDATE SET password_hash = excluded.password_hash"

    db.prepare(`
    ${INSERT_USER_QUERY}
    ${resetPassword ? ON_CONFLICT_SET_PASS : ""}
    `).run(username, hash);
}

function delUser(username) {
    return db.prepare("DELETE FROM users WHERE username = ?").run(username);
}

function getUsers() {
    return db.prepare("SELECT username FROM users ORDER BY username").all();
}

async function registerFromInvite(invite, username, password) {
    // Hash before the transaction — better-sqlite3 transactions are synchronous
    // and don't support async callbacks, so bcrypt must run outside.
    const hash = await hashPass(password);

    // Validate invite and create user atomically
    return db.transaction(() => {
        const inviteStatus = checkInvite(invite);
        if (inviteStatus !== "ok") return inviteStatus
        const existing = db.prepare("SELECT 1 FROM users WHERE username = ?").get(username);
        if (existing) return "taken";
        db.prepare(INSERT_USER_QUERY).run(username, hash);
        db.prepare("UPDATE invites SET uses = uses + 1 WHERE token = ?").run(invite);
        return "ok";
    })();
}

module.exports = {
    db,
    generateInvite,
    delInvite,
    getInvites,
    checkInvite,
    checkPass,
    addUser: (uname, pwd) => insertUser(uname, pwd),
    setUser: (uname, pwd) => insertUser(uname, pwd, true),
    delUser,
    getUsers,
    registerFromInvite,
};
