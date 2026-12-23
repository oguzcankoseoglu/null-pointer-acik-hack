const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { capture, insertWord, restore, stats } = require('../draft.mjs');
const editor = (value, start = value.length, end = start) => ({
  value,
  selectionStart: start,
  selectionEnd: end,
});

test('both independently distributed editors use the same insertion rules', () => {
  assert.equal(
    fs.readFileSync(require.resolve('../draft.mjs'), 'utf8'),
    fs.readFileSync(require.resolve('../../backend/public/draft.mjs'), 'utf8'),
  );
});
test('a caret inside a Turkish word moves to its end, without clipping a suffix', () => {
  const text = 'İstanbul’da buluştuk.';
  const draft = capture(editor(text, 5));
  assert.equal(draft.prefix, 'İstanbul’da');
  const next = insertWord(draft, 'yine');
  assert.equal(next.text, 'İstanbul’da yine buluştuk.');
  assert.equal(next.start, 'İstanbul’da yine'.length);
  assert.equal(next.end, next.start);
});
test('preserve punctuation, whitespace and selected text when inserting', () => {
  assert.equal(insertWord(capture(editor('Bir gün.', 7)), 'daha').text, 'Bir gün daha.');
  assert.equal(insertWord(capture(editor('Bir  gün', 5)), 'güzel').text, 'Bir  güzel gün');
  const selected = capture(editor('Üç eski kitap', 3, 7));
  assert.equal(selected.selected, 'eski');
  assert.equal(insertWord(selected, 'Türkçe').text, 'Üç eski Türkçe kitap');
  assert.equal(insertWord(capture(editor('Merhaba\n')), 'dünya').text, 'Merhaba\ndünya');
});
test('statistics and limits count code points, even when UI offsets are UTF-16', () => {
  assert.deepEqual(stats('Gül, Ankara’da. 🎸'), { words: 2, length: 17 });
  assert.equal(insertWord(capture(editor('🎸'.repeat(9998))), 'o').text.length, 19998);
  assert.equal(insertWord(capture(editor('ö'.repeat(9999))), 'o'), null);
});
test('undo restores the exact text, selection and scroll offset', () => {
  const field = {
    value: 'metin değişti',
    scrollTop: 12,
    focus() {},
    setSelectionRange(a, b) {
      this.selection = [a, b];
    },
  };
  restore(field, capture(editor('ilk metin', 0, 3)));
  assert.equal(field.value, 'ilk metin');
  assert.deepEqual(field.selection, [0, 3]);
  assert.equal(field.scrollTop, 12);
});
