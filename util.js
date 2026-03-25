// Returns a { log, warn, error } object whose messages are all prefixed with
// the connection's remote address, port, and username (if known).
function makeLogger({ addr, port, page, username }) {
    const prefix = (addr ? addr : "")
                 + (port ? `:${port}` : "")
                 + (page ? ` ${page}` : "")
                 + (username ? ` (${username})` : "")
    const timestamp = () => new Date().toISOString()
    return {
        log:   (...args) => console.log  ("        [I]", timestamp(), prefix, ...args),
        warn:  (...args) => console.warn ("    [W]", timestamp(), prefix, ...args),
        error: (...args) => console.error("[E]", timestamp(), prefix, ...args),
    };
}

function makeExprLogger(logFunc) {
    return (value, ...args) => {
        logFunc(value, ...args);
        return value;
    }
}

module.exports = {
    makeLogger,
    warnDefault: makeExprLogger((value, name) =>
        makeLogger({}).warn(`Using default ${name} = ${value}`)
    ),
};
