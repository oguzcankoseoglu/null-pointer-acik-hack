"""Small, deterministic Turkish language tools. No user text is persisted."""

from collections import Counter, defaultdict
from functools import lru_cache
import math
from pathlib import Path
import re
import unicodedata

CORPUS = Path(__file__).with_name("res") / "train.txt"
_TURKISH_CASE = str.maketrans({"I": "ı", "İ": "i", "’": "'"})
_WORD = re.compile(r"[^\W\d_]+(?:'[^\W\d_]+)?")
_BOUNDARY = re.compile(r"(?<=[.!?…])\s+|[\r\n]+")
_COMMON = frozenset(
    "ve veya bir bu şu da de ile için gibi o en mi mı mu mü ki ne ama daha çok "
    "the a an and or is are of to for in on with it".split()
)


def words(text):
    folded = unicodedata.normalize("NFC", text).translate(_TURKISH_CASE).lower()
    return _WORD.findall(folded)


def corpus_text(path=CORPUS):
    # The original UTF-8 corpus retains Turkish characters and punctuation.
    lines = Path(path).read_text(encoding="utf-8-sig").splitlines()
    return "\n".join(line for line in lines if "@" not in line and "://" not in line)


class NextWords:
    """Rank observed continuations by trigram, then bigram, then frequency."""

    def __init__(self, corpus):
        counts = defaultdict(Counter)
        for sentence in _BOUNDARY.split(corpus):
            tokens = words(sentence)
            for i, word in enumerate(tokens):
                for size in range(min(i, 2) + 1):
                    counts[tuple(tokens[i-size:i])][word] += 1
        if not counts:
            raise ValueError("The training corpus contains no words.")
        self.ranked = {
            prefix: tuple(word for word, _ in distribution.most_common(4))
            for prefix, distribution in counts.items()
        }

    def choices(self, context):
        result = []
        for prefix in (tuple(context[-2:]), tuple(context[-1:]), ()):
            for word in self.ranked.get(prefix, ()):
                if word not in result and word != context[-1]:
                    result.append(word)
                if len(result) == 3:
                    return result
        return result

    def predict(self, text):
        context = words(text)[-2:]
        if not context:
            raise ValueError("Enter at least one word.")
        suggestions = self.choices(context)
        continuation = []
        for _ in range(5):
            choices = self.choices(context)
            if not choices:
                break
            context.append(choices[0])
            continuation.append(choices[0])
        return {"prediction": " ".join(continuation), "suggestions": suggestions}


@lru_cache(maxsize=1)
def local_model():
    return NextWords(corpus_text())


def summarize(text):
    """Retain up to three salient, distinct sentences in their original order."""
    sentences = list(dict.fromkeys(s.strip() for s in _BOUNDARY.split(text) if s.strip()))
    if len(sentences) <= 1:
        return text.strip()
    terms = [set(words(sentence)) - _COMMON for sentence in sentences]
    frequency = Counter(term for group in terms for term in group)
    covered = set()
    selected = []

    def score(i):
        weight = sum(frequency[t] for t in terms[i] if t not in covered)
        return weight / math.sqrt(max(1, len(terms[i])))

    for _ in range(min(3, (len(sentences) + 2) // 3)):
        index = max(range(len(sentences)), key=score)
        if not score(index):
            break
        selected.append(index)
        covered.update(terms[index])
    return " ".join(sentences[i] for i in sorted(selected)) or sentences[0]
