"""Optional GRU for local experiments. The web service runs without TensorFlow."""

from collections import Counter
import json
from pathlib import Path

if __package__:
    from .language import words
else:
    from language import words

MODEL_DIR = Path(__file__).with_name("models")
CONTEXT = 4


def network(size):
    import tensorflow as tf

    return tf.keras.Sequential([
        tf.keras.layers.Input(shape=(CONTEXT,), dtype="int32"),
        tf.keras.layers.Embedding(size, 48),
        tf.keras.layers.GRU(64),
        tf.keras.layers.Dense(size),
    ])


def train(tokens, epochs, folder=MODEL_DIR):
    """Learn next-word targets from short contexts and save vocabulary with weights."""
    import numpy as np
    import tensorflow as tf

    tf.keras.utils.set_random_seed(17)
    vocabulary = [""] + [word for word, _ in Counter(tokens).most_common(4096)]
    ids = {word: i for i, word in enumerate(vocabulary)}
    encoded = np.array([ids.get(word, 0) for word in tokens], dtype=np.int32)
    windows = np.lib.stride_tricks.sliding_window_view(encoded, CONTEXT + 1)
    examples = windows[windows[:, -1] != 0]  # 0 is padding or an unknown word
    if not len(examples):
        raise ValueError("The corpus is too small to train.")
    model = network(len(vocabulary))
    model.compile(
        optimizer="adam",
        loss=tf.keras.losses.SparseCategoricalCrossentropy(from_logits=True),
    )
    rng = np.random.default_rng(17)
    for _ in range(epochs):
        rng.shuffle(examples)
        for start in range(0, len(examples), 128):
            batch = examples[start:start + 128]
            model.train_on_batch(batch[:, :-1], batch[:, -1])
    folder.mkdir(exist_ok=True, parents=True)
    model.save_weights(folder / "next.weights.h5")
    (folder / "vocabulary.json").write_text(json.dumps(vocabulary), encoding="utf-8")


class MyModel:
    def __init__(self, folder=MODEL_DIR):
        self.vocabulary = json.loads((folder / "vocabulary.json").read_text(encoding="utf-8"))
        self.ids = {word: i for i, word in enumerate(self.vocabulary)}
        self.model = network(len(self.vocabulary))
        self.model.load_weights(folder / "next.weights.h5")

    def suggest(self, text):
        import numpy as np

        context = [self.ids.get(word, 0) for word in words(text)[-CONTEXT:]]
        if not any(context):
            raise ValueError("Use a word from the training corpus.")
        inputs = np.array([[0] * (CONTEXT - len(context)) + context], dtype=np.int32)
        logits = self.model(inputs, training=False).numpy()[0]
        ranked = np.argsort(-logits[1:])[:3] + 1
        return [self.vocabulary[i] for i in ranked]
