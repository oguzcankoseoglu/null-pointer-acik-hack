'use strict';

const byId = (id) => document.getElementById(id);
const editor = byId('textbox');
const result = byId('result');
const options = byId('options');
const lookup = byId('lookup');
const query = byId('query');
const limit = 10_000;
const prompts = {
  suggest: 'Kelimeler aranıyor…',
  summary: 'Özet hazırlanıyor…',
  paraphrase: 'Vikisöz’de aranıyor…',
};
let pending;
let previous = null;

function show(heading, text = '', failed = false) {
  result.classList.toggle('error', failed);
  result.hidden = false;
  byId('heading').textContent = heading;
  byId('output').textContent = text;
  options.replaceChildren();
}

function reset() {
  pending?.abort();
  pending = null;
  previous = null;
  result.hidden = true;
  options.replaceChildren();
  byId('undo').hidden = true;
  byId('sample').hidden = !!editor.value;
  byId('count').textContent = Array.from(editor.value).length.toLocaleString('tr') + ' / 10.000';
}

function setText(text) {
  editor.value = text;
  reset();
  editor.focus();
  editor.setSelectionRange(text.length, text.length);
  editor.scrollTop = editor.scrollHeight;
}

function appendWord(word) {
  const original = editor.value;
  const next = original + (/\s$/u.test(original) ? '' : ' ') + word;
  if (Array.from(next).length > limit) {
    show('Kelime eklenemedi', 'Metin 10.000 karakteri aşamaz.', true);
    return;
  }
  setText(next);
  previous = original;
  byId('undo').hidden = false;
}

function render(data, action, keyboard) {
  if (action === 'suggest') {
    // The prediction is a continuation. Only suggestions are alternative next words.
    if (!Array.isArray(data.suggestions)) throw Error();
    const words = [
      ...new Set(data.suggestions.filter((w) => typeof w === 'string' && w.trim())),
    ].slice(0, 3);
    if (!words.length) {
      show('Öneri bulunamadı', 'Farklı bir cümleyle deneyin.');
      return;
    }
    show('Metnin sonuna eklemek için bir kelime seçin.');
    for (const word of words) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = word;
      button.onclick = () => appendWord(word);
      options.append(button);
    }
    if (keyboard) options.firstElementChild.focus();
  } else if (action === 'summary') {
    if (typeof data.summary !== 'string' || !data.summary.trim()) throw Error();
    show('Özet', data.summary);
  } else {
    if (typeof data.paraphrase !== 'string' || !data.paraphrase.trim()) throw Error();
    show('Vikisöz’de eşleşen sayfa', 'Alıntının kaynağını doğrulamak için sayfayı inceleyin.');
    const link = document.createElement('a');
    link.href =
      'https://tr.wikiquote.org/wiki/' + encodeURIComponent(data.paraphrase.replaceAll(' ', '_'));
    link.rel = 'noopener noreferrer';
    link.target = '_blank';
    link.textContent = data.paraphrase + ' ↗';
    options.append(link);
  }
}

async function request(action, keyboard = false) {
  const isLookup = action === 'paraphrase';
  const text = isLookup ? query.value : editor.value;
  pending?.abort();
  pending = null;
  if (!/\p{L}/u.test(text)) {
    show('En az bir kelime yazın.', '', true);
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
      signal: controller.signal,
    });
    const data = await response.json();
    if (pending !== controller) return;
    if (!response.ok || data.error) {
      const errors = {
        400: 'Geçerli bir metin girin.',
        413: 'Daha kısa bir metinle deneyin.',
        503: 'Kelime önerileri şu anda kullanılamıyor.',
        504: 'Arama zaman aşımına uğradı.',
      };
      if (isLookup && response.status === 404) {
        show('Vikisöz’de eşleşme bulunamadı.', 'Daha kısa bir ifadeyle tekrar deneyin.');
      } else {
        show(
          'İşlem tamamlanamadı.',
          errors[response.status] || 'Lütfen biraz sonra tekrar deneyin.',
          true,
        );
      }
      return;
    }
    render(data, action, keyboard);
  } catch {
    if (pending === controller)
      show('Yanıt alınamadı.', 'Sunucu bağlantısını kontrol edip tekrar deneyin.', true);
  } finally {
    clearTimeout(timeout);
    if (pending === controller) pending = null;
  }
}

editor.oninput = reset;
editor.onkeydown = (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    request('suggest', true);
  }
};
byId('sample').onclick = () =>
  setText(
    'Sabah vapuruna yetişmek için iskeleye koştum. Martılar vapurun peşinden uçuyordu. Güvertede boş bir yer bulup oturdum. Tam o sırada yanımdaki adam bana bir',
  );
byId('undo').onclick = () => {
  if (previous !== null) setText(previous);
};
byId('suggest').onclick = (e) => request('suggest', e.detail === 0);
byId('summary').onclick = () => request('summary');
byId('quote').onclick = () => {
  // Never send the draft. The user can review an explicitly selected phrase.
  query.value = editor.value.slice(editor.selectionStart, editor.selectionEnd).trim().slice(0, 300);
  lookup.showModal();
};
byId('cancel').onclick = () => lookup.close();
byId('search').onsubmit = (event) => {
  event.preventDefault();
  lookup.close();
  request('paraphrase');
};
reset();
