// Shared by the web editor and the unpacked extension, each of which runs independently.
export const limit = 10_000;
export const example = [
  'Sabahın ilk vapurunda benden başka iki yolcu vardı. Biri cam kenarında uyuyor, öteki elindeki gazeteyi rüzgârdan korumaya çalışıyordu.',
  'Vapur iskeleden ayrılınca gazeteyi katladı. Arasından bir fotoğraf düştü. Eğilip aldım.',
  'Fotoğrafın arkasına kurşun kalemle bir İstanbul haritası çizilmişti. Kıyıda, tam bizim evin yerinde, beyaz bir',
].join('\n\n');

export function stats(text) {
  const count = text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:[’'][\p{L}\p{M}]+)*/gu)?.length || 0;
  return { words: count, length: Array.from(text).length };
}

// Textarea range offsets are UTF-16 indices, unlike the API's character count.
// Keep the word under the caret intact, including Turkish suffixes such as İstanbul’da.
export function capture(editor) {
  const text = editor.value;
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  let at = end;
  for (const match of text.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu)) {
    if (match.index >= at) break;
    if (match.index + match[0].length > at) {
      at = match.index + match[0].length;
      break;
    }
  }
  return {
    text,
    start,
    end,
    at,
    selected: text.slice(start, end).trim(),
    prefix: text.slice(0, at),
  };
}

export function insertWord({ text, at }, word) {
  const before = text.slice(0, at);
  const after = text.slice(at);
  const left = before && !/[\s(“«]$/u.test(before) ? ' ' : '';
  const right = /^[\p{L}\p{M}\p{N}“«(]/u.test(after) ? ' ' : '';
  const content = before + left + word;
  const next = content + right + after;
  if (Array.from(next).length > limit) return null;
  return { text: next, start: content.length, end: content.length };
}

export function restore(editor, { text, start, end }) {
  const scroll = editor.scrollTop;
  editor.value = text;
  editor.focus();
  editor.setSelectionRange(start, end);
  if (end === text.length) editor.scrollTop = editor.scrollHeight;
  else editor.scrollTop = scroll;
}
