"""Reproduce the pinned Solo browser weights from their ONNX exports."""
import argparse
import hashlib
from pathlib import Path

import onnx
from onnx import numpy_helper

PINNED_MODELS = {
    "v1": "a64a4b2f8fdf4bfed20128c52ba52c4250b5c0ca7ad4430a5b2f792f11062dc6",
    "v2": "13dfe811fe669d5d03094e0f2b998b107450f4c915cd2dacc1699706a5934eca",
    "v3-original": "45499a591de1c5115de9158c76db102a4ca3500871b5bd4aa323ea00ef0e94fe",
    "goal-ranker": "24f1eba75a8f19d07615ed84efe45a4d4664d5dfed1c8000255c79449760263a",
    "v3": "d54c0dc33b8407578aa217541e7723027f577fb5d5ae5a85ae6cb57a2b35bf4b",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("onnx", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--version", choices=PINNED_MODELS, default="v1")
    args = parser.parse_args()
    model = args.onnx.read_bytes()
    if hashlib.sha256(model).hexdigest() != PINNED_MODELS[args.version]:
        raise ValueError("Expected the pinned Solo ONNX model for this version")

    graph = onnx.load_model_from_string(model).graph
    tensors = {tensor.name: numpy_helper.to_array(tensor) for tensor in graph.initializer}
    matrix_inputs = {node.name: node.input[1] for node in graph.node if node.op_type == "MatMul"}
    # Dense layers are serialized output first, with each bias vector after its weights.
    layers = [
        tensors["encoder.0.weight"], tensors["encoder.0.bias"],
        tensors["encoder.2.weight"], tensors["encoder.2.bias"],
    ]
    if args.version == "goal-ranker":
        layers = []
        scorers = ("head",)
    else:
        scorers = ("actor", "trade_actor") if args.version != "v1" else ("actor",)
    for scorer in scorers:
        for index in (0, 2):
            layer = f"{scorer}.{index}"
            layers.extend((tensors[matrix_inputs[f"/{scorer}/{layer}/MatMul"]].T, tensors[f"{layer}.bias"]))
    args.output.write_bytes(b"".join(layer.astype("<f4").tobytes() for layer in layers))


if __name__ == "__main__":
    main()
