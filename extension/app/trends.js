// Google Trends backchannel: same internal endpoints the Trends web app uses
// (explore → token → widgetdata). No official API — may rate-limit (429) or
// change format; callers must degrade gracefully.
const TZ = String(new Date().getTimezoneOffset());

function stripJsonPrefix(text) {
  // Trends responses carry an anti-XSSI prefix: )]}' or )]}',
  return JSON.parse(text.slice(text.indexOf("{")));
}

async function trendsGet(url) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return stripJsonPrefix(await res.text());
}

async function fetchTrendsSeries(keyword) {
  const req = JSON.stringify({
    comparisonItem: [{ keyword, geo: "", time: "today 12-m" }],
    category: 0,
    property: "",
  });
  const exploreUrl =
    "https://trends.google.com/trends/api/explore?" + new URLSearchParams({ hl: "en-US", tz: TZ, req });
  let explore;
  try {
    explore = await trendsGet(exploreUrl);
  } catch {
    // First anonymous hit often 429s but its response sets the NID cookie
    // (stored automatically by the browser); warm up and retry once.
    try {
      await fetch("https://trends.google.com/?geo=US", { credentials: "include" });
    } catch { /* best-effort */ }
    await new Promise((r) => setTimeout(r, 1500));
    explore = await trendsGet(exploreUrl);
  }
  const widget = (explore.widgets || []).find((w) => w.id === "TIMESERIES");
  if (!widget) throw new Error("no TIMESERIES widget in response");

  const data = await trendsGet(
    "https://trends.google.com/trends/api/widgetdata/multiline?" +
      new URLSearchParams({ hl: "en-US", tz: TZ, req: JSON.stringify(widget.request), token: widget.token })
  );
  const timeline = data?.default?.timelineData ?? [];
  const points = timeline
    .filter((t) => t.hasData?.[0] !== false)
    .map((t) => ({ time: Number(t.time) * 1000, value: t.value?.[0] ?? 0 }));
  if (points.length < 8) throw new Error("not enough data points");
  return points;
}

// Slope: average of the last 8 weeks vs the 8 weeks before that
function trendSlope(points) {
  const vals = points.map((p) => p.value);
  const recent = vals.slice(-8);
  const prev = vals.slice(-16, -8);
  const avg = (a) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const recentAvg = avg(recent);
  const prevAvg = avg(prev);
  const changePct = prevAvg > 0 ? ((recentAvg - prevAvg) / prevAvg) * 100 : recentAvg > 0 ? 100 : 0;
  return { recentAvg, prevAvg, changePct };
}

function sparklineSvg(points, width = 220, height = 44) {
  const vals = points.map((p) => p.value);
  const max = Math.max(...vals, 1);
  const step = width / (vals.length - 1);
  const coords = vals.map((v, i) => `${(i * step).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  poly.setAttribute("points", coords.join(" "));
  poly.setAttribute("fill", "none");
  poly.setAttribute("stroke", "currentColor");
  poly.setAttribute("stroke-width", "2");
  poly.setAttribute("stroke-linejoin", "round");
  svg.appendChild(poly);
  return svg;
}

if (typeof self !== "undefined") {
  self.AIDIG_TRENDS = { fetchTrendsSeries, trendSlope, sparklineSvg };
}
