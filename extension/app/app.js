// AIDIG core: fetch Reddit discussions → detect pain signals → compute opportunity score
// Chinese regexes are kept on purpose so posts from Chinese-speaking communities still get tagged.
const PAIN_PATTERNS = [
  { re: /how (do|can|to) (i|you|we)?/i, tag: "How-to" },
  { re: /is there (a|any|some)/i, tag: "Tool seeking" },
  { re: /looking for|any (tool|app|software|service) (for|that)/i, tag: "Tool seeking" },
  { re: /recommend|suggestion/i, tag: "Recommendation" },
  { re: /alternative to|instead of/i, tag: "Alternative" },
  { re: /frustrat|annoying|hate|struggling|painful|tired of/i, tag: "Strong pain" },
  { re: /can'?t (find|figure|get)|no way to/i, tag: "Strong pain" },
  { re: /wish (there|i|it)|if only/i, tag: "Wish" },
  { re: /willing to pay|would pay|worth paying|pricing/i, tag: "Pay intent" },
  { re: /best way to|best (tool|app|software) (for|to)/i, tag: "Best-of" },
  // Chinese community phrasings
  { re: /怎么(才能|办|做|解决)|如何|有什么办法/, tag: "How-to" },
  { re: /有没有(什么)?(工具|软件|app|应用|网站|插件)|求个?(工具|软件|app)/i, tag: "Tool seeking" },
  { re: /求推荐|推荐一?[个款]|有推荐/, tag: "Recommendation" },
  { re: /替代|平替|代替.{0,4}的(工具|软件|方案)/, tag: "Alternative" },
  { re: /太难用|难用|烦死|崩溃|受不了|气死|吐槽|痛点/, tag: "Strong pain" },
  { re: /找不到|搜不到|没有找到|一直没/, tag: "Strong pain" },
  { re: /希望有|要是有|如果有.{0,6}就好/, tag: "Wish" },
  { re: /愿意付费|付费也行|花钱|氪金|买断|订阅/, tag: "Pay intent" },
];

const DAY = 86400 * 1000;
const $ = (id) => document.getElementById(id);

const form = $("search-form");
const input = $("keyword");

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const kw = input.value.trim();
  if (!kw) return;
  const url = new URL(location.href);
  url.searchParams.set("kw", kw);
  history.replaceState(null, "", url);
  run(kw);
});

const initialKw = new URLSearchParams(location.search).get("kw");
if (initialKw) {
  input.value = initialKw;
  run(initialKw);
} else {
  setStatus("Enter a keyword to start digging — e.g. a complaint you spotted on Reddit.");
}

function setStatus(text, isError = false) {
  const el = $("status");
  el.textContent = text;
  el.className = "status" + (isError ? " error" : "");
}

async function run(keyword) {
  $("main").hidden = true;
  setStatus("Fetching Reddit discussions…");
  document.title = `${keyword} — AIDIG`;
  AIDIG.pushHistory(keyword);

  let posts;
  try {
    posts = await fetchRedditPosts(keyword);
  } catch (err) {
    setStatus(`Failed to fetch Reddit: ${err.message}. Likely rate-limited — wait a few seconds and retry.`, true);
    return;
  }
  posts = relevanceFilter(posts, keyword);

  if (posts.length === 0) {
    setStatus("No discussions found in the past year. Try a more conversational phrasing — people don't complain in industry jargon.", true);
    return;
  }

  const analysis = analyze(posts);
  render(keyword, posts, analysis);
  setStatus("");
  $("main").hidden = false;

  // Trends validation and favorite state load async; don't block Reddit results
  renderTrends(keyword);
  initFavButton(keyword, analysis.overall);
}

async function fetchRedditPosts(keyword) {
  // sort=relevance: sort=new returns barely-related posts (any word matches);
  // relevance gives on-topic posts and their dates still feed the growth calc
  const params = new URLSearchParams({ q: keyword, sort: "relevance", t: "year", limit: "100", raw_json: "1" });
  // Reddit 403s anonymous requests that carry no cookies at all. Visiting the
  // homepage once sets anonymous session cookies, after which the public JSON
  // endpoints work — so on failure we warm up cookies and retry.
  const endpoints = [
    `https://www.reddit.com/search.json?${params}`,
    `https://old.reddit.com/search.json?${params}`,
    `https://api.reddit.com/search?${params}`,
  ];
  let lastErr;
  for (let pass = 0; pass < 2; pass++) {
    for (const url of endpoints) {
      try {
        const res = await fetch(url, { credentials: "include", headers: { Accept: "application/json" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        return (data?.data?.children ?? [])
          .map((c) => c.data)
          .filter((p) => p && p.title && !SPAM_SUBREDDIT.test(p.subreddit || ""));
      } catch (err) {
        lastErr = err;
      }
    }
    if (pass === 0) {
      // A plain fetch gets blocked by Reddit's anti-bot too; only a real tab
      // navigation establishes the anonymous session cookies. Open one in the
      // background, let it load, close it, then retry.
      setStatus("Reddit blocked the first try — opening reddit.com once to establish cookies, then retrying…");
      try {
        const tab = await chrome.tabs.create({ url: "https://www.reddit.com/", active: false });
        await new Promise((r) => setTimeout(r, 5000));
        await chrome.tabs.remove(tab.id);
      } catch { /* warm-up is best-effort */ }
    }
  }
  throw lastErr;
}

// Reddit search still matches loosely even with sort=relevance; require the
// post text to contain the query terms (all of them, relaxed to 60% if that
// leaves too few posts). Works for CJK too: no-whitespace queries become one term.
function relevanceFilter(posts, keyword) {
  const words = keyword.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  if (words.length === 0) return posts;
  const hits = (p) => {
    const text = `${p.title} ${p.selftext || ""}`.toLowerCase();
    return words.filter((w) => text.includes(w)).length;
  };
  let out = posts.filter((p) => hits(p) === words.length);
  if (out.length < 15 && words.length > 1) {
    const need = Math.ceil(words.length * 0.6);
    out = posts.filter((p) => hits(p) >= need);
  }
  return out.length > 0 ? out : posts;
}

function detectPain(post) {
  const text = `${post.title} ${post.selftext || ""}`.slice(0, 2000);
  const tags = new Set();
  for (const { re, tag } of PAIN_PATTERNS) if (re.test(text)) tags.add(tag);
  return [...tags];
}

// Promo/ad subreddits pollute the results; drop them before analysis
const SPAM_SUBREDDIT = /promot|advertis|referral|affiliatemarket|marketplace|shill|sales/i;

function analyze(posts) {
  const now = Date.now();
  let totalEngagement = 0, painPosts = 0, paidSignals = 0;

  for (const p of posts) {
    totalEngagement += (p.score || 0) + (p.num_comments || 0) * 2;
    p._painTags = detectPain(p);
    if (p._painTags.length > 0) painPosts++;
    if (p._painTags.includes("Pay intent")) paidSignals++;
  }

  // Each sub-score is 0–100, capped (thresholds are heuristics — tune freely)
  const volumeScore = Math.min(100, Math.round((posts.length / 60) * 60 + Math.min(40, totalEngagement / 50)));

  // Growth: the sample is the newest ≤100 posts, so for hot keywords it can be
  // saturated (all posts recent). In that case a 30d-vs-30d ratio is fake —
  // report discussion velocity (posts/day) instead.
  const oldest = Math.min(...posts.map((p) => p.created_utc * 1000));
  const spanDays = Math.max(1, (now - oldest) / DAY);
  let growth;
  // ≥90 posts (API cap is 100, some get spam-filtered) within <60 days means
  // the window is truncated and a 30d-vs-30d ratio would be fake
  if (posts.length >= 90 && spanDays < 60) {
    const perDay = posts.length / spanDays;
    growth = {
      score: Math.min(100, Math.round(perDay * 25)),
      label: `${perDay.toFixed(1)}/day`,
      hint: `sample saturated: the newest 100 posts span only ${Math.round(spanDays)} days — very active topic`,
    };
  } else {
    const recent30 = posts.filter((p) => now - p.created_utc * 1000 <= 30 * DAY).length;
    const prev30 = posts.filter((p) => {
      const age = now - p.created_utc * 1000;
      return age > 30 * DAY && age <= 60 * DAY;
    }).length;
    const ratio = recent30 / Math.max(1, prev30);
    growth = {
      score: Math.min(100, Math.round(ratio * 40 + Math.min(20, recent30 * 2))),
      label: `${ratio >= 9.9 ? "9.9+" : ratio.toFixed(1)}×`,
      hint: `${recent30} posts in the last 30 days vs ${prev30} in the previous 30`,
    };
  }

  const painRate = painPosts / posts.length;
  const painScore = Math.min(100, Math.round(painRate * 90 + paidSignals * 5));

  // Weights: growth 40%, pain 35%, volume 25% — early signals over absolute size
  const overall = Math.round(growth.score * 0.4 + painScore * 0.35 + volumeScore * 0.25);

  return { volumeScore, growth, painScore, overall, painPosts, paidSignals, totalEngagement };
}

function render(keyword, posts, a) {
  const scoreEl = $("score-value");
  scoreEl.textContent = a.overall;
  scoreEl.style.color = a.overall >= 65 ? "var(--good)" : a.overall >= 40 ? "var(--warn)" : "var(--bad)";

  setMetric("volume", a.volumeScore, `${posts.length} posts`,
    `${posts.length} discussions in the past year, ~${a.totalEngagement} total engagement`);
  setMetric("growth", a.growth.score, a.growth.label, a.growth.hint);
  setMetric("pain", a.painScore, `${a.painPosts} posts`,
    `${a.painPosts} posts contain pain signals${a.paidSignals ? `, ${a.paidSignals} of them show pay intent` : ""}`);

  $("trends-link").href =
    "https://trends.google.com/trends/explore?" + new URLSearchParams({ q: keyword, date: "today 12-m" });
  $("reddit-link").href = "https://www.reddit.com/search/?" + new URLSearchParams({ q: keyword });

  // Pain posts first, then by engagement; show at most 30
  const sorted = [...posts].sort(
    (x, y) => y._painTags.length - x._painTags.length || (y.score + y.num_comments) - (x.score + x.num_comments)
  );
  $("post-count").textContent = `(showing ${Math.min(30, sorted.length)} of ${posts.length})`;
  $("post-list").replaceChildren(
    ...sorted.slice(0, 30).map((p) => {
      const li = document.createElement("li");

      const a2 = document.createElement("a");
      a2.className = "post-title";
      a2.href = "https://www.reddit.com" + p.permalink;
      a2.target = "_blank";
      a2.rel = "noopener";
      a2.textContent = p.title;
      li.appendChild(a2);

      const meta = document.createElement("div");
      meta.className = "post-meta";
      const date = new Date(p.created_utc * 1000).toISOString().slice(0, 10);
      for (const text of [`r/${p.subreddit}`, `▲ ${p.score}`, `💬 ${p.num_comments}`, date]) {
        const s = document.createElement("span");
        s.textContent = text;
        meta.appendChild(s);
      }
      for (const tag of p._painTags) {
        const t = document.createElement("span");
        t.className = "pain-tag";
        t.textContent = tag;
        meta.appendChild(t);
      }
      li.appendChild(meta);
      return li;
    })
  );
}

function setMetric(name, score, num, hint) {
  $(`m-${name}`).textContent = num;
  $(`b-${name}`).style.width = score + "%";
  $(`h-${name}`).textContent = hint;
}

async function renderTrends(keyword) {
  const body = $("trends-body");
  const change = $("trends-change");
  change.textContent = "";
  change.className = "";
  body.replaceChildren(statusSpan("Fetching Trends data…"));

  try {
    const points = await getTrendsCached(keyword);
    const { changePct } = AIDIG_TRENDS.trendSlope(points);
    const up = changePct >= 0;
    change.textContent = `${up ? "↑" : "↓"} ${Math.abs(changePct).toFixed(1)}%`;
    change.className = up ? "up" : "down";

    const note = document.createElement("p");
    note.className = "note";
    note.textContent = `Avg search interest, last 8 weeks vs previous 8 — search intent is ${up ? "rising" : "declining"}`;
    body.replaceChildren(AIDIG_TRENDS.sparklineSvg(points), note);
  } catch (err) {
    const retry = document.createElement("button");
    retry.id = "trends-retry";
    retry.type = "button";
    retry.textContent = "Retry";
    retry.addEventListener("click", () => renderTrends(keyword));
    body.replaceChildren(
      statusSpan(`Auto-fetch failed (${err.message}) — possibly rate-limited by Trends. `),
      Object.assign(document.createElement("a"), {
        href: $("trends-link").href,
        target: "_blank",
        rel: "noopener",
        textContent: "Validate manually on Trends →",
      }),
      retry
    );
  }
}

// Trends rate-limits aggressively; cache series for 6h per keyword
async function getTrendsCached(keyword) {
  const key = "trends:" + keyword.trim().toLowerCase();
  const { [key]: cached } = await chrome.storage.local.get(key);
  if (cached && Date.now() - cached.at < 6 * 3600 * 1000) return cached.points;
  const points = await AIDIG_TRENDS.fetchTrendsSeries(keyword);
  chrome.storage.local.set({ [key]: { at: Date.now(), points } });
  return points;
}

function statusSpan(text) {
  const s = document.createElement("span");
  s.id = "trends-status";
  s.textContent = text;
  return s;
}

async function initFavButton(keyword, score) {
  const btn = $("fav-btn");
  const setState = (faved) => {
    btn.classList.toggle("faved", faved);
    btn.textContent = faved ? "★ Saved" : "☆ Save opportunity";
  };
  setState(await AIDIG.isFavorite(keyword));
  btn.onclick = async () => setState(await AIDIG.toggleFavorite(keyword, score));
}
