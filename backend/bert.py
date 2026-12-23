"""Optional BERT fill-mask experiment. No downloads unless invoked explicitly."""

import argparse


def fill_mask(text):
    import torch
    from transformers import AutoModelForMaskedLM, AutoTokenizer

    name = "google-bert/bert-base-multilingual-cased"
    tok = AutoTokenizer.from_pretrained(name)
    inputs = tok(text, return_tensors="pt")
    positions = (inputs["input_ids"][0] == tok.mask_token_id).nonzero(as_tuple=True)[0]
    if len(positions) != 1 or inputs["input_ids"].shape[1] > 512:
        raise ValueError("Use one [MASK] and at most 512 tokens including special tokens.")
    model = AutoModelForMaskedLM.from_pretrained(name).eval()
    with torch.inference_mode():
        logits = model(**inputs).logits[0, positions.item()]
        candidates = logits.topk(3).indices.tolist()
    return tok.convert_ids_to_tokens(candidates)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phrase", help='Example: "Benim en [MASK] sevdiğim şey."')
    args = parser.parse_args()
    if args.phrase.count("[MASK]") != 1:
        parser.error("Include exactly one [MASK] in the phrase.")
    try:
        print(", ".join(fill_mask(args.phrase)))
    except ImportError:
        parser.error("This optional experiment requires torch and transformers.")
    except (OSError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
