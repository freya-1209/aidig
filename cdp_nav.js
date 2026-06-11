// Navigate the test browser's tab to a URL via CDP (to warm cookies etc.)
const PORT = process.argv[2];
const URL_TO = process.argv[3];

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const msgId = ++id;
      const handler = (e) => {
        const m = JSON.parse(e.data);
        if (m.id === msgId) resolve(m.result);
      };
      ws.addEventListener("message", handler);
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  await send("Page.enable");
  await send("Page.navigate", { url: URL_TO });
  await new Promise((r) => setTimeout(r, 6000));
  const res = await send("Runtime.evaluate", {
    expression: "document.title + ' | ' + document.cookie.split(';').length + ' cookies'",
    returnByValue: true,
  });
  console.log("navigated:", res?.result?.value);
  ws.close();
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
