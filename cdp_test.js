// Drive the loaded extension via CDP: open the analysis page, capture console + result
const PORT = process.argv[2] || "9224";
const EXT_ID = process.argv[3] || "mbnjgpdgdemfnmplplalahecgbkfmggc";
const KW = process.argv[4] || "habit tracker";

const url = `chrome-extension://${EXT_ID}/app/app.html?kw=${encodeURIComponent(KW)}`;

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  let page = targets.find((t) => t.type === "page" && t.url === "about:blank");
  if (!page) {
    page = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
  }

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const consoleMsgs = [];

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolve, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });

  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id).resolve(msg.result ?? msg.error);
      pending.delete(msg.id);
    } else if (msg.method === "Runtime.consoleAPICalled") {
      consoleMsgs.push(`[console.${msg.params.type}] ` + msg.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
    } else if (msg.method === "Runtime.exceptionThrown") {
      consoleMsgs.push("[EXCEPTION] " + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text));
    } else if (msg.method === "Log.entryAdded") {
      consoleMsgs.push(`[log.${msg.params.entry.level}] ${msg.params.entry.text}`);
    }
  };

  await new Promise((r) => (ws.onopen = r));
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");
  await send("Page.navigate", { url });

  // wait for analysis to finish (reddit + trends fetches, incl. cookie warm-up retries)
  await new Promise((r) => setTimeout(r, 20000));

  const evaluate = async (expr) => {
    const res = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
    return res?.result?.value;
  };

  const state = await evaluate(`JSON.stringify({
    url: location.href,
    status: document.getElementById("status")?.textContent,
    mainHidden: document.getElementById("main")?.hidden,
    score: document.getElementById("score-value")?.textContent,
    volume: document.getElementById("m-volume")?.textContent,
    growth: document.getElementById("m-growth")?.textContent,
    pain: document.getElementById("m-pain")?.textContent,
    trendsChange: document.getElementById("trends-change")?.textContent,
    trendsBody: document.getElementById("trends-body")?.textContent?.slice(0, 120),
    postCount: document.getElementById("post-count")?.textContent,
    firstPost: document.querySelector(".post-title")?.textContent?.slice(0, 80),
  })`);

  console.log("=== PAGE STATE ===");
  console.log(state);
  console.log("=== CONSOLE ===");
  console.log(consoleMsgs.length ? consoleMsgs.join("\n") : "(no console messages)");
  ws.close();
  process.exit(0);
}

main().catch((e) => {
  console.error("FAILED:", e);
  process.exit(1);
});
