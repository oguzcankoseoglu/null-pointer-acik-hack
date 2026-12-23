"""Train an optional GRU, or rank three words from an existing local checkpoint."""

import argparse

if __package__:
    from .language import corpus_text, words
    from .MyModel import MyModel, train
else:
    from language import corpus_text, words
    from MyModel import MyModel, train


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--train", type=int, metavar="EPOCHS", help="replace local GRU weights")
    parser.add_argument("--limit", type=int, help="cap training tokens for a quick test")
    parser.add_argument("--prompt", help="rank three next words after this phrase")
    args = parser.parse_args()
    if args.train is None and not args.prompt:
        parser.error("Choose --train EPOCHS or --prompt TEXT.")
    if args.train is not None and args.train < 1:
        parser.error("Choose at least one epoch.")
    if args.limit is not None and (args.train is None or args.limit < 10):
        parser.error("--limit requires --train and at least 10 tokens.")
    try:
        if args.train:
            train(words(corpus_text())[:args.limit], args.train)
            print("Saved weights and vocabulary under backend/models.")
        if args.prompt:
            print(", ".join(MyModel().suggest(args.prompt)))
    except ImportError:
        parser.error("This optional experiment requires TensorFlow 2.18–2.20.")
    except FileNotFoundError:
        parser.error("Train a local model first with --train 1.")
    except ValueError as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
