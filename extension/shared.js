// Shared helpers: analysis page URL, history, favorites
const MAX_HISTORY = 20;

function analyzePageUrl(keyword) {
  return chrome.runtime.getURL("app/app.html") + "?kw=" + encodeURIComponent(keyword.trim());
}

async function pushHistory(keyword) {
  const kw = keyword.trim();
  if (!kw) return;
  const { history = [] } = await chrome.storage.local.get("history");
  const next = [kw, ...history.filter((h) => h !== kw)].slice(0, MAX_HISTORY);
  await chrome.storage.local.set({ history: next });
}

async function getHistory() {
  const { history = [] } = await chrome.storage.local.get("history");
  return history;
}

async function getFavorites() {
  const { favorites = [] } = await chrome.storage.local.get("favorites");
  return favorites;
}

async function isFavorite(keyword) {
  return (await getFavorites()).some((f) => f.keyword === keyword);
}

// Returns the new favorite state after toggling
async function toggleFavorite(keyword, score) {
  const favorites = await getFavorites();
  const idx = favorites.findIndex((f) => f.keyword === keyword);
  if (idx >= 0) {
    favorites.splice(idx, 1);
  } else {
    favorites.unshift({ keyword, score, date: new Date().toISOString().slice(0, 10) });
  }
  await chrome.storage.local.set({ favorites });
  return idx < 0;
}

if (typeof self !== "undefined") {
  self.AIDIG = { analyzePageUrl, pushHistory, getHistory, getFavorites, isFavorite, toggleFavorite };
}
