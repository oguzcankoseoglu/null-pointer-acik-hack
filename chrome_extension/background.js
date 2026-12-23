const commands = {
  get_suggestion: 'suggest',
  get_summary: 'summary',
  get_paraphrase: 'paraphrase',
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const [id, { description }] of Object.entries(chrome.runtime.getManifest().commands)) {
      chrome.contextMenus.create({ id, title: description, contexts: ['selection', 'editable'] });
    }
  });
});

// Pass just the user's intent through the popup handoff. Never store the selection.
const pending = new Map();
async function openTool(command, tab, frameId = 0) {
  if (!Object.hasOwn(commands, command) || !tab?.active) return;
  const intent = { mode: commands[command], frameId, expires: Date.now() + 3000 };
  pending.set(tab.id, intent);
  try {
    await chrome.action.openPopup({ windowId: tab.windowId });
  } catch {
    // The active window can disappear before the popup opens.
    if (pending.get(tab.id) === intent) pending.delete(tab.id);
    return;
  }
  setTimeout(() => {
    if (pending.get(tab.id) === intent) pending.delete(tab.id);
  }, 3000);
}
chrome.commands.onCommand.addListener((command, tab) => openTool(command, tab));
chrome.contextMenus.onClicked.addListener((info, tab) =>
  openTool(info.menuItemId, tab, info.frameId),
);

// Injected once into the page's isolated world. No typing or selection listeners.
function readSelection() {
  let field = document.activeElement;
  while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement;
  if (!field || field.matches('iframe, frame, object, embed')) return {};
  const sensitive = /pass(?:word|wd|code)?|one-time-code|cc-|cvv|cvc|şifre|parola|pwd|\botp\b/i;
  const hints = ['autocomplete', 'name', 'id', 'aria-label', 'placeholder']
    .map((name) => field.getAttribute(name) || '')
    .join(' ');
  if (
    (field.tagName === 'INPUT' && !['text', 'search'].includes(field.type)) ||
    sensitive.test(hints) ||
    getComputedStyle(field).webkitTextSecurity !== 'none'
  )
    return { blocked: true };

  let text;
  if (field.matches('input, textarea')) {
    if (field.selectionStart === field.selectionEnd) return {};
    text = field.value.slice(field.selectionStart, field.selectionEnd);
  } else {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) return {};
    text = selection.toString();
  }
  if (text.length > 20000 || [...text].length > 10000) return { tooLong: true };
  return { text };
}

async function prepare() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return {};
  const intent = pending.get(tab.id);
  pending.delete(tab.id);
  const { mode, frameId = 0 } = intent?.expires > Date.now() ? intent : {};
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id, frameIds: [frameId] },
      func: readSelection,
    });
    return { mode, ...result };
  } catch {
    // Chrome internal pages and third-party frames are intentionally inaccessible.
    return { mode, unavailable: true };
  }
}

async function request({ mode, text, confirmed }) {
  const quote = mode === 'paraphrase';
  if (
    !Object.values(commands).includes(mode) ||
    (quote && confirmed !== true) ||
    typeof text !== 'string' ||
    !text.trim() ||
    [...text].length > (quote ? 300 : 10000)
  ) {
    return { error: 'Metni ve işlem seçimini kontrol edin.' };
  }
  const signal = AbortSignal.timeout(15000);
  try {
    const response = await fetch('http://127.0.0.1:5000/' + mode, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal,
    });
    const data = await response.json();
    if (!response.ok || data?.error) {
      const errors = {
        400: 'Geçerli bir metin girin.',
        413: 'Daha kısa bir metinle deneyin.',
        502: 'Vikisöz’e ulaşılamadı. Daha sonra tekrar deneyin.',
        503: 'Kelime önerileri şu anda kullanılamıyor.',
        504: 'Arama zaman aşımına uğradı.',
      };
      if (quote && response.status === 404) return { error: 'Vikisöz’de eşleşme bulunamadı.' };
      return { error: errors[response.status] || 'İşlem tamamlanamadı. Yeniden deneyin.' };
    }
    const output = data?.[mode === 'suggest' ? 'prediction' : mode];
    if (typeof output !== 'string') return { error: 'Sunucu yanıtı okunamadı.' };
    const words =
      mode === 'suggest' && Array.isArray(data.suggestions)
        ? data.suggestions.filter((word) => typeof word === 'string' && word.trim()).slice(0, 3)
        : [];
    return { output, words };
  } catch (error) {
    if (signal.aborted) return { error: 'İşlem zaman aşımına uğradı. Yeniden deneyin.' };
    if (error instanceof SyntaxError) return { error: 'Sunucu yanıtı okunamadı.' };
    return {
      error:
        'Yerel sunucuya ulaşılamadı. 127.0.0.1:5000 adresinde sunucuyu başlatıp yeniden deneyin.',
    };
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html'))
    return;
  if (!['prepare', 'run'].includes(message?.type)) return;
  const work = message.type === 'prepare' ? prepare() : request(message);
  work.then(respond, () => respond({ error: 'İşlem tamamlanamadı. Yeniden deneyin.' }));
  return true;
});
