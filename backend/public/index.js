import { capture, example, insertWord, limit, restore, stats } from './draft.mjs';

const byId = (id) => document.getElementById(id);
const editor = byId('textbox');
const result = byId('result');
const options = byId('options');
const lookup = byId('lookup');
const query = byId('query');
const prompts = {
  suggest: 'Kelimeler aranıyor…',
  summary: 'Özet hazırlanıyor…',
  paraphrase: 'Vikisöz’de aranıyor…',
};
let pending = null;
let previous = null;
let fileName = '';
let suggestion = null;
let activeRequest = null;

function announce(text = '', error = false) {
  byId('notice').textContent = text;
  byId('notice').classList.toggle('error', error);
}

function show(heading, text = '', failed = false) {
  byId('help').hidden = true;
  result.classList.toggle('error', failed);
  result.hidden = false;
  byId('heading').textContent = heading;
  byId('output').textContent = text;
  byId('copy-summary').hidden = true;
  options.replaceChildren();
}

function clearResult() {
  pending?.abort();
  pending = null;
  suggestion = null;
  activeRequest = null;
  result.hidden = true;
  byId('help').hidden = false;
  options.replaceChildren();
  byId('output').textContent = '';
}

function update() {
  clearResult();
  announce();
  const { words, length } = stats(editor.value);
  byId('undo').hidden = !previous;
  byId('sample').hidden = !!length;
  byId('copy').disabled = byId('download').disabled = !length;
  byId('word-count').textContent = words.toLocaleString('tr') + ' kelime';
  byId('count').textContent = length.toLocaleString('tr') + ' / 10.000';
  byId('count').classList.toggle('error', length > limit);
  if (length > limit) announce('Metni kısaltın veya özet için bir bölüm seçin.', true);
  updateSelection();
}

function updateSelection() {
  const { selectionStart: start, selectionEnd: end } = editor;
  byId('summary').querySelector('span').textContent =
    start === end ? 'Özet çıkar' : 'Seçimi özetle';
  if (
    activeRequest === 'suggest' &&
    suggestion &&
    (suggestion.start !== start || suggestion.end !== end)
  )
    clearResult();
}

function setDraft(text, name = '') {
  previous = null;
  fileName = name;
  byId('filename').textContent = name || 'Taslak';
  restore(editor, { text, start: text.length, end: text.length });
  if (name) editor.scrollTop = 0;
  update();
}

function insert(word, draft) {
  if (editor.value !== draft.text) return;
  const next = insertWord(draft, word);
  if (!next) {
    show('Kelime eklenemedi', 'Metin 10.000 karakteri aşamaz.', true);
    return;
  }
  previous = draft;
  restore(editor, next);
  update();
  announce('Kelime eklendi.');
}

function render(data, action, keyboard, draft) {
  if (action === 'suggest') {
    if (!Array.isArray(data.suggestions)) throw Error();
    const words = [
      ...new Set(data.suggestions.filter((w) => typeof w === 'string' && w.trim())),
    ].slice(0, 3);
    if (!words.length) {
      show('Öneri bulunamadı', 'Farklı bir cümleyle deneyin.');
      return;
    }
    const context = draft.prefix.trim().split(/\s+/u).slice(-3).join(' ');
    show(
      'Sıradaki kelime',
      context.length < 60
        ? '“…' + context + '” ifadesinden sonra'
        : 'İmlecin bulunduğu yere ekleyin.',
    );
    for (const word of words) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = word;
      button.onclick = () => insert(word, draft);
      options.append(button);
    }
    if (keyboard) options.firstElementChild.focus();
  } else if (action === 'summary') {
    if (typeof data.summary !== 'string' || !data.summary.trim()) throw Error();
    show(draft.selected ? 'Seçimin özeti' : 'Özet', data.summary);
    byId('copy-summary').hidden = false;
  } else {
    if (typeof data.paraphrase !== 'string' || !data.paraphrase.trim()) throw Error();
    show('Vikisöz’de eşleşen sayfa', 'Kaynağı doğrulamak için sayfayı inceleyin.');
    const link = document.createElement('a');
    link.href =
      'https://tr.wikiquote.org/wiki/' + encodeURIComponent(data.paraphrase.replaceAll(' ', '_'));
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    link.textContent = data.paraphrase + ' ↗';
    options.append(link);
  }
  if (matchMedia('(max-width: 780px)').matches) result.scrollIntoView({ block: 'nearest' });
}

async function request(action, keyboard = false) {
  const isLookup = action === 'paraphrase';
  const draft = capture(editor);
  const text = isLookup
    ? query.value
    : action === 'suggest'
      ? draft.prefix
      : draft.selected || draft.text;
  clearResult();
  announce();
  if (!/\p{L}/u.test(text)) {
    show(
      action === 'suggest' && editor.value
        ? 'İmleci bir kelimenin sonuna getirin.'
        : 'En az bir kelime yazın.',
      '',
      true,
    );
    if (!isLookup) editor.focus();
    return;
  }
  if (Array.from(text).length > (isLookup ? 300 : limit)) {
    show(
      isLookup ? 'Arama ifadesi 300 karakteri aşamaz.' : 'Metin 10.000 karakteri aşamaz.',
      '',
      true,
    );
    return;
  }
  activeRequest = action;
  if (action === 'suggest') suggestion = draft;
  const controller = new AbortController();
  pending = controller;
  const timeout = setTimeout(() => controller.abort(), 15000);
  show(prompts[action]);
  try {
    const response = await fetch('/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      mode: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    const data = await response.json();
    if (pending !== controller) return;
    if (!response.ok || data.error) {
      const errors = {
        400: 'Geçerli bir metin girin.',
        413: 'Daha kısa bir metinle deneyin.',
        502: 'Vikisöz’e şu anda ulaşılamıyor.',
        503: 'Kelime önerileri şu anda kullanılamıyor.',
        504: 'Arama zaman aşımına uğradı.',
      };
      if (isLookup && response.status === 404)
        show('Vikisöz’de eşleşme bulunamadı.', 'Daha kısa bir ifadeyle tekrar deneyin.');
      else
        show(
          'İşlem tamamlanamadı.',
          errors[response.status] || 'Lütfen biraz sonra tekrar deneyin.',
          true,
        );
      return;
    }
    render(data, action, keyboard, draft);
  } catch {
    if (pending === controller)
      show('Yanıt alınamadı.', 'Sunucu bağlantısını kontrol edip tekrar deneyin.', true);
  } finally {
    clearTimeout(timeout);
    if (pending === controller) pending = null;
  }
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    announce('Kopyalandı.');
  } catch {
    announce('Kopyalanamadı. Metni seçip elle kopyalayın.', true);
  }
}
function download() {
  const blob = new Blob([editor.value], { type: 'text/plain;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = (fileName.replace(/\.txt$/iu, '') || 'taslak') + '.txt';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}

byId('open').onclick = () => byId('draft').click();
byId('draft').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!/\.txt$/iu.test(file.name) || file.size > 64 * 1024)
    return announce('En fazla 64 KB boyutunda bir .txt dosyası seçin.', true);
  try {
    const text = new TextDecoder('utf-8', { fatal: true })
      .decode(await file.arrayBuffer())
      .replace(/\r\n?/g, '\n');
    if (text.includes('\0')) throw Error();
    if (Array.from(text).length > limit) return announce('Dosya 10.000 karakterden uzun.', true);
    if (editor.value) {
      const dialog = byId('replace');
      dialog.returnValue = 'cancel';
      dialog.showModal();
      await new Promise((resolve) => dialog.addEventListener('close', resolve, { once: true }));
      if (dialog.returnValue !== 'replace') return;
    }
    setDraft(text, file.name);
  } catch {
    announce('UTF-8 biçiminde bir metin dosyası seçin.', true);
  }
};
byId('copy').onclick = () => copy(editor.value);
byId('copy-summary').onclick = () => copy(byId('output').textContent);
byId('download').onclick = download;
editor.oninput = () => {
  previous = null;
  update();
};
editor.addEventListener('select', updateSelection);
editor.addEventListener('selectionchange', updateSelection);
editor.addEventListener('keyup', updateSelection);
editor.addEventListener('click', updateSelection);
editor.onkeydown = (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    request('suggest', true);
  }
};
options.onkeydown = (event) => {
  if (event.key === 'Escape') {
    clearResult();
    editor.focus();
  }
};
byId('sample').onclick = () => {
  setDraft(example);
  request('suggest');
};
byId('undo').onclick = () => {
  if (!previous) return;
  restore(editor, previous);
  previous = null;
  update();
  announce('Son ekleme geri alındı.');
};
byId('suggest').onclick = (e) => request('suggest', e.detail === 0);
byId('summary').onclick = () => request('summary');
byId('quote').onclick = () => {
  // The dialog always shows the exact phrase the user will send.
  const selected = capture(editor).selected;
  query.value = selected.length <= 300 ? selected : '';
  lookup.showModal();
};
byId('cancel').onclick = () => lookup.close();
byId('search').onsubmit = (event) => {
  event.preventDefault();
  lookup.close();
  request('paraphrase');
};
if (/Mac|iPhone|iPad/.test(navigator.platform)) byId('modkey').textContent = '⌘';
update();
