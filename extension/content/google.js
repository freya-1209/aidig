// Inject a "Dig with AIDIG" button on Google search result pages for the current query
(function () {
  const query = new URLSearchParams(location.search).get("q");
  if (!query) return;

  const anchor =
    document.getElementById("result-stats")?.parentElement ||
    document.querySelector("#appbar") ||
    document.querySelector("#searchform");
  if (!anchor || document.getElementById("aidig-analyze-btn")) return;

  const btn = document.createElement("button");
  btn.id = "aidig-analyze-btn";
  btn.type = "button";
  btn.textContent = `⛏️ Dig "${query.length > 30 ? query.slice(0, 30) + "…" : query}" with AIDIG`;
  btn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "analyze", keyword: query });
  });

  anchor.appendChild(btn);
})();
