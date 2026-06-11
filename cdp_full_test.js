// Full self-test of the AIDIG extension via CDP:
// 1. analysis page end-to-end (reddit + trends + warm-up)
// 2. favorite toggle + storage
// 3. popup rendering (history + favorites) and dig flow → background opens a tab
// 4. screenshot of the analysis page
const PORT = process.argv[2] || "9224";
const EXT_ID = process.argv[3] || "mbnjgpdgdemfnmplplalahecgbkfmggc";
const KW = process.argv[4] || "ai resume builder";

const results = [];
const pass = (name, detail = "") => results.push(`PASS  ${name}${detail ? "  — " + detail : ""}`);
const fail = (name, detail = "") => results.push(`FAIL  ${name}${detail ? "  — " + detail : ""}`);

async function newTab(url) {
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
  return connect(t);
}

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m.result ?? m.error);
      pending.delete(m.id);
    }
  };
  await new Promise((r) => (ws.onopen = r));
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      pending.set(++id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evil = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || "eval error");
    return r?.result?.value;
  };
  return { ws, send, evil, targetId: target.id };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // ---------- 1. analysis page ----------
  const app = await newTab(`chrome-extension://${EXT_ID}/app/app.html?kw=${encodeURIComponent(KW)}`);
  await app.send("Page.enable");
  await sleep(22000); // allow warm-up retries

  const state = JSON.parse(
    await app.evil(`JSON.stringify({
      status: document.getElementById("status")?.textContent,
      mainHidden: document.getElementById("main")?.hidden,
      score: document.getElementById("score-value")?.textContent,
      volume: document.getElementById("m-volume")?.textContent,
      growth: document.getElementById("m-growth")?.textContent,
      pain: document.getElementById("m-pain")?.textContent,
      trendsChange: document.getElementById("trends-change")?.textContent,
      sparkline: !!document.querySelector("#trends-body svg"),
      posts: document.querySelectorAll("#post-list li").length,
      painTags: document.querySelectorAll(".pain-tag").length,
    })`)
  );

  if (!state.mainHidden && Number(state.score) > 0) pass("analysis page renders", `score=${state.score}, volume=${state.volume}, growth=${state.growth}, pain=${state.pain}`);
  else fail("analysis page renders", JSON.stringify(state));
  if (state.posts > 0) pass("post list", `${state.posts} posts, ${state.painTags} pain tags`);
  else fail("post list", "no posts");
  if (state.trendsChange) pass("trends auto-validation", `${state.trendsChange}, sparkline=${state.sparkline}`);
  else fail("trends auto-validation", state.sparkline ? "sparkline only" : "no data (rate-limited?)");

  // ---------- 2. favorite toggle ----------
  await app.evil(`document.getElementById("fav-btn").click()`);
  await sleep(800);
  const favs = await app.evil(`chrome.storage.local.get("favorites").then(r => JSON.stringify(r.favorites))`);
  const favArr = JSON.parse(favs || "[]");
  if (favArr.some((f) => f.keyword === KW && typeof f.score === "number")) pass("favorite saved", favs);
  else fail("favorite saved", favs);
  const btnText = await app.evil(`document.getElementById("fav-btn").textContent`);
  if (btnText.includes("Saved")) pass("favorite button state", btnText);
  else fail("favorite button state", btnText);

  // ---------- 3. popup ----------
  const popup = await newTab(`chrome-extension://${EXT_ID}/popup/popup.html`);
  await sleep(1500);
  const popupState = JSON.parse(
    await popup.evil(`JSON.stringify({
      favHidden: document.getElementById("fav-section").hidden,
      favItems: [...document.querySelectorAll(".fav-item .fav-kw")].map(e => e.textContent),
      badges: [...document.querySelectorAll(".score-badge")].map(e => e.textContent),
      histHidden: document.getElementById("history-section").hidden,
      histItems: [...document.querySelectorAll("#history-list li")].map(e => e.textContent).slice(0, 3),
    })`)
  );
  if (!popupState.favHidden && popupState.favItems.includes(KW)) pass("popup favorites", `${popupState.favItems.join(", ")} [${popupState.badges.join(",")}]`);
  else fail("popup favorites", JSON.stringify(popupState));
  if (!popupState.histHidden && popupState.histItems.length > 0) pass("popup history", popupState.histItems.join(", "));
  else fail("popup history", "empty");

  // popup dig flow → background should open a new tab
  const before = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter((t) => t.url.includes("app.html")).length;
  await popup.evil(`document.getElementById("keyword").value = "dog anxiety"; document.getElementById("search-form").dispatchEvent(new Event("submit"))`);
  await sleep(2500);
  const after = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter((t) => t.url.includes("app.html") && t.url.includes("dog%20anxiety")).length;
  if (after > 0) pass("popup → background → new analysis tab", "tab opened for 'dog anxiety'");
  else fail("popup → background → new analysis tab", `before=${before}, after=${after}`);

  // ---------- 4. screenshot ----------
  const shot = await app.send("Page.captureScreenshot", { format: "png" });
  if (shot?.data) {
    require("fs").writeFileSync("C:\\Users\\fl015\\aidig\\screenshot_app.png", Buffer.from(shot.data, "base64"));
    pass("screenshot saved", "screenshot_app.png");
  } else fail("screenshot", JSON.stringify(shot).slice(0, 100));

  console.log("\n===== TEST RESULTS =====");
  console.log(results.join("\n"));
  process.exit(results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
}

main().catch((e) => {
  console.error("HARNESS ERROR:", e);
  console.log(results.join("\n"));
  process.exit(1);
});
