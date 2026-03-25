const term = new Terminal({ cursorBlink: true });
const fit  = new FitAddon.FitAddon();
term.loadAddon(fit);
term.open(document.getElementById("terminal"));
fit.fit();

const proto = location.protocol === "https:" ? "wss:" : "ws:";
const ws    = new WebSocket(`${proto}//${location.host}`);

ws.onopen    = () => { ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows })); term.focus(); };
ws.onmessage = (e) => term.write(e.data);
ws.onclose   = () => term.write("\r\n\r\n[disconnected]"); // \r\n instead of \n — terminals require carriage return

term.onData((data) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "input", data })));
// Guard readyState here too — resize can fire after disconnect
window.addEventListener("resize", () => { fit.fit(); ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows })); });
