"""Reproduce the Solo v1 browser weights from its pinned ONNX export."""
import argparse
import hashlib
from pathlib import Path

import onnx
from onnx import numpy_helper

ONNX_SHA256 = "a64a4b2f8fdf4bfed20128c52ba52c4250b5c0ca7ad4430a5b2f792f11062dc6"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("onnx", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    model = args.onnx.read_bytes()
    if hashlib.sha256(model).hexdigest() != ONNX_SHA256:
        raise ValueError("Expected the pinned Solo v1 ONNX model")

    tensors = {
        tensor.name: numpy_helper.to_array(tensor)
        for tensor in onnx.load_model_from_string(model).graph.initializer
    }
    # Dense layers are serialized output first, with each bias vector after its weights.
    layers = [
        tensors["encoder.0.weight"], tensors["encoder.0.bias"],
        tensors["encoder.2.weight"], tensors["encoder.2.bias"],
        tensors["onnx::MatMul_58"].T, tensors["actor.0.bias"],
        tensors["onnx::MatMul_59"].T, tensors["actor.2.bias"],
    ]
    args.output.write_bytes(b"".join(layer.astype("<f4").tobytes() for layer in layers))


if __name__ == "__main__":
    main()
