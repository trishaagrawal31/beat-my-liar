"""Turn the trained networks into JSON files that the browser can read.

    python -m training.export
"""

import json
from pathlib import Path

from .network import load_network

ROOT = Path(__file__).resolve().parent.parent

# The "value" layer is left out: it only helps during training, never when playing.
LAYERS = ("layer1", "layer2", "policy", "doubt")


def shorten(numbers):
    """Keep 6 significant digits: about as exact as the network needs, in half the space."""
    return [float(f"{number:.6g}") for number in numbers]


def network_to_dict(net, name):
    """Each layer's weights are one long list, row by row: all of output 0's, then output 1's..."""
    layers = {}
    for layer_name in LAYERS:
        layer = getattr(net, layer_name)
        layers[layer_name] = {
            "outputs": layer.out_features,
            "inputs": layer.in_features,
            "weights": shorten(layer.weight.flatten().tolist()),
            "biases": shorten(layer.bias.tolist()),
        }
    return {"name": name, "layers": layers}


def main():
    folder = ROOT / "web" / "models"
    folder.mkdir(parents=True, exist_ok=True)
    for name in ("small", "full"):
        net = load_network(ROOT / "models" / f"{name}.pt")
        path = folder / f"{name}.json"
        text = json.dumps(network_to_dict(net, name), separators=(",", ":"))
        path.write_text(text + "\n", encoding="utf-8", newline="\n")
        print(f"{path.relative_to(ROOT).as_posix()}: {path.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
