const form = document.getElementById("search-form");
const input = document.getElementById("keyword");
const historySection = document.getElementById("history-section");
const historyList = document.getElementById("history-list");

async function analyze(keyword) {
  await chrome.runtime.sendMessage({ type: "analyze", keyword });
  window.close();
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const kw = input.value.trim();
  if (kw) analyze(kw);
});

document.getElementById("clear-history").addEventListener("click", async () => {
  await chrome.storage.local.set({ history: [] });
  renderHistory([]);
});

function renderHistory(items) {
  historySection.hidden = items.length === 0;
  historyList.replaceChildren(
    ...items.map((kw) => {
      const li = document.createElement("li");
      li.textContent = kw;
      li.title = kw;
      li.addEventListener("click", () => analyze(kw));
      return li;
    })
  );
}

function renderFavorites(items) {
  const section = document.getElementById("fav-section");
  const list = document.getElementById("fav-list");
  section.hidden = items.length === 0;
  list.replaceChildren(
    ...items.map((f) => {
      const li = document.createElement("li");
      li.className = "fav-item";
      li.title = `${f.keyword} (saved ${f.date})`;

      const kw = document.createElement("span");
      kw.className = "fav-kw";
      kw.textContent = f.keyword;

      const badge = document.createElement("span");
      badge.className = "score-badge " + (f.score >= 65 ? "good" : f.score >= 40 ? "warn" : "bad");
      badge.textContent = f.score;

      li.append(kw, badge);
      li.addEventListener("click", () => analyze(f.keyword));
      return li;
    })
  );
}

AIDIG.getHistory().then(renderHistory);
AIDIG.getFavorites().then(renderFavorites);
