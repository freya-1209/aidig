"""验证 Trends explore -> widgetdata 流程是否可行（与 extension/app/trends.js 同逻辑）"""
import json
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36"


def get(url, cookie=None):
    headers = {"User-Agent": UA}
    if cookie:
        headers["Cookie"] = cookie
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req) as r:
        text = r.read().decode("utf-8")
        return text, r.headers


def strip_prefix(text):
    return json.loads(text[text.index("{"):])


kw = "habit tracker"
req_json = json.dumps({"comparisonItem": [{"keyword": kw, "geo": "", "time": "today 12-m"}], "category": 0, "property": ""})

# 先访问主页拿 NID cookie（匿名场景；插件里 credentials:include 自动带用户的 Google cookie）
cookie = None
try:
    _, h = get("https://trends.google.com/?geo=US")
    sc = h.get_all("Set-Cookie") or []
    cookie = "; ".join(c.split(";")[0] for c in sc) or None
except Exception:
    pass

explore_url = "https://trends.google.com/trends/api/explore?" + urllib.parse.urlencode(
    {"hl": "en-US", "tz": "-480", "req": req_json}
)
try:
    text, headers = get(explore_url, cookie)
except urllib.error.HTTPError as e:
    if e.code == 429 and e.headers.get("Set-Cookie"):
        cookie = e.headers["Set-Cookie"].split(";")[0]
        text, headers = get(explore_url, cookie)
    else:
        raise
# 合并 explore 响应新下发的 cookie
new_sc = headers.get_all("Set-Cookie") or []
if new_sc:
    extra = "; ".join(c.split(";")[0] for c in new_sc)
    cookie = f"{cookie}; {extra}" if cookie else extra

explore = strip_prefix(text)
widget = next(w for w in explore["widgets"] if w["id"] == "TIMESERIES")
print("explore OK, token:", widget["token"][:20], "...")

wd_url = "https://trends.google.com/trends/api/widgetdata/multiline?" + urllib.parse.urlencode(
    {"hl": "en-US", "tz": "-480", "req": json.dumps(widget["request"]), "token": widget["token"]}
)
text, _ = get(wd_url, cookie)
data = strip_prefix(text)
pts = data["default"]["timelineData"]
vals = [p["value"][0] for p in pts]
recent, prev = vals[-8:], vals[-16:-8]
ra, pa = sum(recent) / 8, sum(prev) / 8
print(f"widgetdata OK: {len(pts)} 周数据，最近8周均值 {ra:.1f} vs 前8周 {pa:.1f}，变化 {((ra-pa)/pa*100):+.1f}%")
print("最近5周:", [(p["formattedTime"], p["value"][0]) for p in pts[-5:]])
