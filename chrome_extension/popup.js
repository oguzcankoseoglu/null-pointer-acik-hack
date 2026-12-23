import { capture, example, insertWord, limit, restore, stats } from './draft.mjs';

const byId = (id) => document.getElementById(id);
const source = byId('source');
const consent = byId('consent');
const words = byId('words');
const output = byId('output');
const query = byId('query');
let version = 0;
let previous = null;
let suggestion = null;
const quoteMode = () => !consent.hidden;

function announce(text = '', error = false) {
  const status = byId('status');
  status.textContent = text;
  status.hidden = !text;
  status.classList.toggle('error', error);
}

function clearResult() {
  version++;
  suggestion = null;
  announce();
  byId('result').hidden = true;
  words.replaceChildren();
  output.replaceChildren();
}

function checkQuery() {
  const length = Array.from(query.value).length;
  byId('remaining').textContent = length.toLocaleString('tr') + ' / 300';
  byId('remaining').classList.toggle('error', length > 300);
  byId('confirm').disabled = !/\p{L}/u.test(query.value) || length > 300;
}

function updateSelection() {
  const { selectionStart: start, selectionEnd: end } = source;
  byId('summary').textContent = start === end ? 'Özet çıkar' : 'Seçimi özetle';
  if (suggestion && (start !== suggestion.start || end !== suggestion.end)) clearResult();
}

function update() {
  clearResult();
  const { words: count, length } = stats(source.value);
  byId('word-count').textContent = 'Taslak · ' + count.toLocaleString('tr') + ' kelime';
  byId('count').textContent = length.toLocaleString('tr') + ' / 10.000';
  byId('count').classList.toggle('error', length > limit);
  byId('copyText').hidden = !length;
  byId('sample').hidden = !!length;
  byId('undo').hidden = previous === null;
  if (length > limit) announce('Metni kısaltın veya özet için bir bölüm seçin.', true);
  updateSelection();
}

function setQuoteMode(active) {
  clearResult();
  consent.hidden = !active;
  byId('quote').setAttribute('aria-expanded', String(active));
  if (active) {
    const draft = capture(source);
    // The full draft stays in the editor even when the query needs shortening.
    const suggested = draft.selected || draft.text.trim();
    query.value = Array.from(suggested).length <= 300 ? suggested : '';
    checkQuery();
    query.focus();
    query.select();
  } else query.value = '';
}

function setText(text) {
  previous = null;
  restore(source, { text, start: text.length, end: text.length });
  update();
}

function showResult(mode, reply, draft, keyboard) {
  const { output: text, words: choices } = reply;
  const suggest = mode === 'suggest';
  if (!text.trim() && !choices.length)
    return announce('Eşleşme bulunamadı. Başka bir metin deneyin.');
  byId('heading').textContent = {
    suggest: choices.length ? 'Sıradaki kelime' : 'Önerilen devam',
    summary: draft.selected ? 'Seçimin özeti' : 'Özet',
    paraphrase: 'Vikisöz’de eşleşen sayfa',
  }[mode];
  byId('copyResult').hidden = !text || (suggest && !!choices.length);
  if (mode === 'paraphrase') {
    const link = document.createElement('a');
    link.href = 'https://tr.wikiquote.org/wiki/' + encodeURIComponent(text.replaceAll(' ', '_'));
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = text;
    output.append(link);
  } else if (suggest && choices.length) {
    for (const word of new Set(choices)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = word;
      button.addEventListener('click', () => {
        if (source.value !== draft.text) return;
        const next = insertWord(draft, word);
        if (!next) return announce('10.000 karakter sınırı aşıldı.', true);
        previous = draft;
        restore(source, next);
        update();
      });
      words.append(button);
    }
  } else output.textContent = text;
  byId('result').hidden = false;
  if (keyboard) words.firstElementChild?.focus();
}

async function run(mode, keyboard = false) {
  const confirmed = mode === 'paraphrase';
  if (confirmed && (!quoteMode() || byId('confirm').disabled)) return;
  const draft = capture(source);
  const text = (
    confirmed ? query.value : mode === 'suggest' ? draft.prefix : draft.selected || draft.text
  ).trim();
  setQuoteMode(false);
  if (!/\p{L}/u.test(text)) {
    source.focus();
    return announce(
      mode === 'suggest' && source.value
        ? 'İmleci bir kelimenin sonuna getirin.'
        : 'Önce bir metin seçin veya yazın.',
      true,
    );
  }
  if (Array.from(text).length > (confirmed ? 300 : limit))
    return announce('Metin çok uzun. Daha kısa bir bölüm seçin.', true);
  if (mode === 'suggest') suggestion = draft;
  const current = version;
  announce(confirmed ? 'Vikisöz’de aranıyor…' : 'Hazırlanıyor…');
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'run', mode, text, confirmed });
    if (version !== current) return;
    if (reply.error) return announce(reply.error, true);
    announce();
    showResult(mode, reply, draft, keyboard);
  } catch {
    if (version === current) announce('Eklenti yanıt vermedi. Kapatıp yeniden açın.', true);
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

source.addEventListener('input', () => {
  previous = null;
  if (quoteMode()) setQuoteMode(false);
  update();
});
for (const event of ['select', 'selectionchange', 'keyup', 'click'])
  source.addEventListener(event, updateSelection);
source.addEventListener('keydown', (event) => {
  if (
    (event.ctrlKey || event.metaKey) &&
    event.key === 'Enter' &&
    !quoteMode() &&
    !event.isComposing
  ) {
    event.preventDefault();
    run('suggest', true);
  }
});
byId('sample').onclick = () => {
  setQuoteMode(false);
  setText(example);
  run('suggest');
};
byId('undo').onclick = () => {
  if (!previous) return;
  setQuoteMode(false);
  restore(source, previous);
  previous = null;
  update();
};
byId('copyText').onclick = () => copy(source.value);
byId('copyResult').onclick = () => copy(output.textContent);
byId('suggest').onclick = (e) => run('suggest', e.detail === 0);
byId('summary').onclick = () => run('summary');
byId('quote').onclick = () => setQuoteMode(!quoteMode());
byId('cancel').onclick = () => {
  setQuoteMode(false);
  source.focus();
};
query.oninput = checkQuery;
consent.onsubmit = (event) => {
  event.preventDefault();
  run('paraphrase');
};

async function prepare() {
  update();
  const current = version;
  try {
    const info = await chrome.runtime.sendMessage({ type: 'prepare' });
    if (version !== current) return;
    if (info.text) setText(info.text);
    if (info.mode === 'paraphrase') setQuoteMode(true);
    if (info.blocked) announce('Bu alandan metin okunmaz. Özel bilgilerinizi paylaşmayın.');
    else if (info.tooLong) announce('Seçiminiz çok uzun. En fazla 10.000 karakter seçin.', true);
    else if (info.error) announce(info.error, true);
    else if (info.mode && !quoteMode() && info.text?.trim()) run(info.mode);
    else if (info.unavailable) announce('Bu sayfada seçim okunamıyor. Metni buraya yapıştırın.');
  } catch {
    if (version === current) announce('Seçim okunamadı. Metni buraya yapıştırın.');
  }
}
prepare();
