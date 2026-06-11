# AIDIG — AI Demand Digger

Mine niche demand from real Reddit discussions, fully inside a Chrome extension — no backend required.

**How it works:** select a keyword anywhere (or type one in the popup) → AIDIG fetches the most relevant Reddit discussions from the past year, detects pain signals (tool seeking / strong pain / pay intent…), computes an **Opportunity Score** (growth 40% + pain 35% + volume 25%), and auto-validates search interest with 12 months of Google Trends data.

👉 The extension lives in [`extension/`](extension/) — see its [README](extension/README.md) for installation, scoring details, and publishing notes.

## Repo layout

| Path | What it is |
|------|------------|
| [`extension/`](extension/) | The Chrome extension (Manifest V3) |
| [`make_icons.py`](make_icons.py) | Generates the extension icons (Pillow) |
| [`test_trends.py`](test_trends.py) | Verifies the Google Trends internal API flow used by `extension/app/trends.js` |
| [`cdp_full_test.js`](cdp_full_test.js) | End-to-end self-test: drives a real browser via CDP, exercises analysis page / favorites / popup / background flows |
| [`cdp_test.js`](cdp_test.js), [`cdp_nav.js`](cdp_nav.js) | Smaller CDP debugging helpers |

## Running the end-to-end test

```powershell
# load the extension into a throwaway Edge profile with a CDP port
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" `
  --user-data-dir=.edge-test --load-extension=$PWD\extension `
  --remote-debugging-port=9224 --no-first-run about:blank

node cdp_full_test.js 9224 <extension-id> "some keyword"
```

All data sources are public endpoints (Reddit JSON search, Google Trends web API); both rate-limit anonymous traffic, and the extension warms up cookies and retries automatically.
