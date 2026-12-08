// Service worker (MV3): abre/foca as páginas da extensão.
// O motor de reprodução NÃO roda aqui (service workers são encerrados quando ociosos);
// ele roda na aba do painel, com eleição de líder — ver src/engine/liveClient.ts.

async function openOrFocus(path: string) {
  const url = chrome.runtime.getURL(path);
  const base = url.split('#')[0];
  try {
    const ctx = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.TAB] });
    const found = ctx.find((c) => c.documentUrl?.split('#')[0] === base && c.tabId !== -1);
    if (found && found.tabId != null && found.tabId >= 0) {
      await chrome.tabs.update(found.tabId, { active: true, url });
      if (found.windowId != null && found.windowId >= 0) await chrome.windows.update(found.windowId, { focused: true });
      return;
    }
  } catch {
    /* getContexts indisponível: abre nova aba */
  }
  await chrome.tabs.create({ url });
}

chrome.runtime.onMessage.addListener((msg: { type?: string; path?: string }, _sender, sendResponse) => {
  if (msg?.type === 'open') {
    openOrFocus(msg.path ?? 'app.html').then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

chrome.runtime.onInstalled.addListener((d) => {
  if (d.reason === 'install') chrome.tabs.create({ url: chrome.runtime.getURL('app.html#/') });
});
