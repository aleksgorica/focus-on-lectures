const DEFAULTS = {
  enabled: false,
  unlockPhrase: 'I choose to focus',
  unlockBackground: 'dawn',
  allowedHost: '',
  focusTabId: null,
  bypassTabId: null,
  bypassUntil: 0,
  pendingTabId: null,
  pendingUrl: '',
  unlocking: false,
  unlockWindowId: null
};

chrome.runtime.onInstalled.addListener(async () => {
  const current = await chrome.storage.local.get();
  const next = { ...DEFAULTS, ...current };
  await chrome.storage.local.set(next);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then((result) => sendResponse(result))
    .catch((error) => {
      console.error(error);
      sendResponse({ ok: false, error: error.message || 'Unknown error' });
    });
  return true;
});

async function handleMessage(message, sender) {
  if (!message || !message.type) {
    return { ok: false, error: 'Missing message type' };
  }

  if (message.type === 'get-state') {
    const state = await chrome.storage.local.get(DEFAULTS);
    return { ok: true, state };
  }

  if (message.type === 'start-study') {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeUrl = activeTab?.url || '';
    const allowedHost = getHost(activeUrl);

    if (!allowedHost) {
      return {
        ok: false,
        error: 'Open the study website first, then start study mode from that tab.'
      };
    }

    const updates = {
      enabled: true,
      focusTabId: activeTab?.id ?? null,
      allowedHost,
      bypassTabId: null,
      bypassUntil: 0,
      pendingTabId: null,
      pendingUrl: '',
      unlocking: false,
      unlockWindowId: null
    };

    if (typeof message.unlockPhrase === 'string' && message.unlockPhrase.trim()) {
      updates.unlockPhrase = message.unlockPhrase.trim();
    }
    if (typeof message.unlockBackground === 'string') {
      updates.unlockBackground = normalizeUnlockBackground(message.unlockBackground);
    }

    await chrome.storage.local.set(updates);
    return { ok: true, allowedHost };
  }

  if (message.type === 'stop-study') {
    const state = await chrome.storage.local.get(DEFAULTS);
    await resetStudyState(state.unlockWindowId);
    return { ok: true };
  }

  if (message.type === 'request-unlock') {
    const state = await chrome.storage.local.get(DEFAULTS);
    const expected = (state.unlockPhrase || '').trim();
    const provided = String(message.value || '').trim();

    if (!expected || provided !== expected) {
      return { ok: false, error: 'Phrase does not match.' };
    }

    if (!state.pendingTabId) {
      await chrome.storage.local.set({ unlocking: false, unlockWindowId: null });
      return { ok: false, error: 'No blocked tab is waiting.' };
    }

    const tabId = state.pendingTabId;
    const pendingUrl = String(state.pendingUrl || '');

    await chrome.storage.local.set({
      bypassTabId: tabId,
      bypassUntil: Date.now() + 60 * 1000,
      pendingTabId: null,
      pendingUrl: '',
      unlocking: false,
      unlockWindowId: null
    });

    try {
      if (pendingUrl) {
        await chrome.tabs.update(tabId, { url: pendingUrl, active: true });
      } else {
        await chrome.tabs.update(tabId, { active: true });
      }
    } catch (err) {
      await chrome.storage.local.set({ bypassTabId: null, bypassUntil: 0 });
      return { ok: false, error: 'That tab is no longer available.' };
    }

    return { ok: true };
  }

  return { ok: false, error: 'Unknown message type' };
}

function normalizeUnlockBackground(value) {
  const allowed = new Set(['dawn', 'mountain', 'ocean']);
  if (allowed.has(value)) return value;
  return DEFAULTS.unlockBackground;
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const state = await chrome.storage.local.get(DEFAULTS);

  if (!state.enabled) return;

  if (state.bypassTabId === tabId && Date.now() < Number(state.bypassUntil || 0)) {
    return;
  }

  if (Date.now() >= Number(state.bypassUntil || 0) && state.bypassTabId !== null) {
    await chrome.storage.local.set({ bypassTabId: null, bypassUntil: 0 });
  }

  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch (err) {
    return;
  }

  const url = tab.url || '';
  if (isAlwaysAllowedUrl(url)) {
    return;
  }

  if (tabId === state.focusTabId && isAllowedUrl(url, state.allowedHost)) {
    return;
  }

  if (isAllowedUrl(url, state.allowedHost)) {
    return;
  }

  await lockBlockedTab(tabId, url, state.focusTabId);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.url === undefined) return;

  const state = await chrome.storage.local.get(DEFAULTS);
  if (!state.enabled) return;
  if (tabId === state.bypassTabId && Date.now() < Number(state.bypassUntil || 0)) return;

  const url = changeInfo.url || tab.url || '';
  if (isAlwaysAllowedUrl(url)) return;
  if (isAllowedUrl(url, state.allowedHost)) return;

  const [activeTab] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
  if (!activeTab || activeTab.id !== tabId) return;

  await lockBlockedTab(tabId, url, state.focusTabId);
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await chrome.storage.local.get(DEFAULTS);
  const updates = {};

  if (tabId === state.focusTabId) {
    await resetStudyState(state.unlockWindowId);
    return;
  }

  if (tabId === state.pendingTabId) {
    updates.pendingTabId = null;
    updates.pendingUrl = '';
    updates.unlocking = false;
  }

  if (tabId === state.bypassTabId) {
    updates.bypassTabId = null;
    updates.bypassUntil = 0;
  }

  if (Object.keys(updates).length) {
    await chrome.storage.local.set(updates);
  }
});

function isAllowedUrl(urlString, allowedHost) {
  if (!urlString || !allowedHost || !/^https?:/i.test(urlString)) return false;

  try {
    const url = new URL(urlString);
    const host = url.hostname.toLowerCase();
    return host === allowedHost || host.endsWith(`.${allowedHost}`);
  } catch (err) {
    return false;
  }
}

function isAlwaysAllowedUrl(urlString) {
  return typeof urlString === 'string' && urlString.startsWith(`chrome-extension://${chrome.runtime.id}/`);
}

function getHost(urlString) {
  if (!urlString || !/^https?:/i.test(urlString)) return '';

  try {
    return new URL(urlString).hostname.toLowerCase();
  } catch (err) {
    return '';
  }
}

async function bounceBackToFocus(focusTabId) {
  if (!focusTabId) return;

  try {
    await chrome.tabs.update(focusTabId, { active: true });
  } catch (err) {
    // If the focus tab disappeared, the onRemoved listener will stop study mode.
  }
}

async function lockBlockedTab(tabId, blockedUrl, focusTabId) {
  await chrome.storage.local.set({
    pendingTabId: tabId,
    pendingUrl: blockedUrl,
    unlocking: true,
    unlockWindowId: null
  });

  await bounceBackToFocus(focusTabId);

  const unlockUrl = chrome.runtime.getURL('unlock.html');

  try {
    await chrome.tabs.update(tabId, { url: unlockUrl });
  } catch (err) {
    console.error('Could not redirect blocked tab to unlock page', err);
    await chrome.storage.local.set({ pendingTabId: null, pendingUrl: '', unlocking: false });
  }
}

async function resetStudyState(unlockWindowId) {
  await chrome.storage.local.set({
    enabled: false,
    allowedHost: '',
    focusTabId: null,
    bypassTabId: null,
    bypassUntil: 0,
    pendingTabId: null,
    pendingUrl: '',
    unlocking: false,
    unlockWindowId: null
  });

  if (unlockWindowId !== null) {
    try {
      await chrome.windows.remove(unlockWindowId);
    } catch (err) {
      // Ignore if already closed.
    }
  }
}
