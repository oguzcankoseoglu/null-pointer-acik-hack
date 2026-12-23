'use strict';

const byId = (id) => document.getElementById(id);
const source = byId('source');
const consent = byId('consent');
const words = byId('words');
const output = byId('output');
let version = 0;
let previous = null;
const quoteMode = () => !consent.hidden;

function announce(text = '', error = false) {
  const status = byId('status');
  status.textContent = text;
  status.hidden = !text;
  status.classList.toggle('error', error);
}

function update() {
  version++;
  announce();
  byId('result').hidden = true;
  words.replaceChildren();
  output.replaceChildren();
  const length = Array.from(source.value).length;
  const max = quoteMode() ? 300 : 10000;
  byId('count').textContent = [length, max].map((n) => n.toLocaleString('tr')).join(' / ');
  byId('count').classList.toggle('error', length > max);
  byId('confirm').disabled = !source.value.trim() || length > max;
  byId('copyText').hidden = !length;
  byId('sample').hidden = !!length;
  byId('undo').hidden = previous === null;
  if (length > max) announce('Metni ' + max.toLocaleString('tr') + ' karaktere kısaltın.', true);
}

function setQuoteMode(active) {
  consent.hidden = !active;
  byId('quote').setAttribute('aria-expanded', String(active));
  update();
}

function setText(text, undo = null) {
  previous = undo;
  source.value = text;
  update();
  source.focus();
  source.setSelectionRange(text.length, text.length);
}

function showResult(mode, reply) {
  const { output: text, words: choices } = reply;
  const suggestion = mode === 'suggest';
  if (!text.trim() && !choices.length)
    return announce('Eşleşme bulunamadı. Başka bir metin deneyin.');
  byId('heading').textContent = {
    suggest: choices.length ? 'Eklemek için bir kelime seçin' : 'Önerilen devam',
    summary: 'Özet',
    paraphrase: 'Vikisöz’de eşleşen sayfa',
  }[mode];
  byId('copyResult').hidden = !text || (suggestion && !!choices.length);
  if (mode === 'paraphrase') {
    const link = document.createElement('a');
    link.href = 'https://tr.wikiquote.org/wiki/' + encodeURIComponent(text.replaceAll(' ', '_'));
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = text;
    output.append(link);
  } else if (suggestion && choices.length) {
    for (const word of new Set(choices)) {
      const button = document.createElement('button');
      button.textContent = word;
      button.addEventListener('click', () => {
        const next = source.value.trimEnd() + ' ' + word;
        if (Array.from(next).length > 10000)
          return announce('10.000 karakter sınırı aşıldı.', true);
        setText(next, source.value);
      });
      words.append(button);
    }
  } else {
    output.textContent = text;
  }
  byId('result').hidden = false;
}

async function run(mode) {
  const confirmed = mode === 'paraphrase';
  if (confirmed && !quoteMode()) return;
  setQuoteMode(false);
  const text = source.value.trim();
  if (!text) {
    source.focus();
    return announce('Önce bir metin seçin veya yazın.', true);
  }
  if (Array.from(text).length > (confirmed ? 300 : 10000)) return;
  const current = version;
  announce(confirmed ? 'Vikisöz’de aranıyor…' : 'Hazırlanıyor…');
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'run', mode, text, confirmed });
    if (version !== current) return;
    if (reply.error) return announce(reply.error, true);
    announce();
    showResult(mode, reply);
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
  update();
});
source.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !quoteMode()) {
    event.preventDefault();
    run('suggest');
  }
});
byId('sample').onclick = () =>
  setText(
    quoteMode()
      ? 'Mustafa Kemal Atatürk'
      : 'Bir sabah vapura bindiğimde deniz sakindi. Martılar suyun üstünde süzülüyordu. Kıyıda küçük bir',
  );
byId('undo').onclick = () => setText(previous);
byId('copyText').onclick = () => copy(source.value);
byId('copyResult').onclick = () => copy(output.textContent);
byId('suggest').onclick = () => run('suggest');
byId('summary').onclick = () => run('summary');
byId('quote').onclick = () => setQuoteMode(!quoteMode());
byId('cancel').onclick = () => setQuoteMode(false);
byId('confirm').onclick = () => run('paraphrase');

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
