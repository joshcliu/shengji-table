"""Local, single-token forced choice among legal move labels. No remote calls."""
import json
import sys
from importlib.metadata import version
from pathlib import Path

import mlx.core as mx
from mlx_lm import load

snapshot = Path(sys.argv[1]).resolve(strict=True)
model, tokenizer = load(str(snapshot))
mx.eval(model.parameters())
labels = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
ids = [tokenizer.encode(label, add_special_tokens=False) for label in labels]
if any(len(seq) != 1 for seq in ids):
    raise ValueError("This experiment requires one token per move label.")
print(json.dumps({"snapshot": snapshot.name, "mlx": version("mlx"),
                  "mlx_lm": version("mlx-lm"), "transformers": version("transformers")}), flush=True)
for line in sys.stdin:
    item = json.loads(line)
    prompt = tokenizer.apply_chat_template(
        [{"role": "user", "content": item["prompt"]}], tokenize=True, add_generation_prompt=True
    )
    logits = model(mx.array([prompt]))[0, -1]
    choices = mx.array([seq[0] for seq in ids[:item["count"]]])
    index = int(mx.argmax(logits[choices]).item())
    print(json.dumps({"index": index, "inputTokens": len(prompt)}), flush=True)
