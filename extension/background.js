importScripts("shared.js");

const MENU_ID = "aidig-analyze-selection";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: MENU_ID,
    title: 'Dig "%s" with AIDIG',
    contexts: ["selection"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== MENU_ID || !info.selectionText) return;
  await openAnalyze(info.selectionText);
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "analyze" && msg.keyword) {
    openAnalyze(msg.keyword).then(() => sendResponse({ ok: true }));
    return true; // async response
  }
});

async function openAnalyze(keyword) {
  await AIDIG.pushHistory(keyword);
  await chrome.tabs.create({ url: AIDIG.analyzePageUrl(keyword) });
}
