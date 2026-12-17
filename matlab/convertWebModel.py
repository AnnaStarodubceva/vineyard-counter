"""Create a float32 ONNX graph from the MATLAB YOLO v2 export."""
import argparse
import json
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper


def as_list(value):
    return value if isinstance(value, list) else [value]


def convert(source: Path, destination: Path):
    spec = json.loads((source / "model.json").read_text(encoding="utf-8"))
    weights = (source / "weights.bin").read_bytes()
    nodes, initializers = [], []
    available = {spec["inputName"]}
    node_specs = spec["layers"][:]
    while node_specs:
        ready = next(
            (layer for layer in node_specs if set(as_list(layer["inputs"])) <= available),
            None,
        )
        if ready is None:
            raise ValueError("The network contains missing connections.")
        name = ready["name"]
        inputs = as_list(ready["inputs"])[:]
        for index, tensor in enumerate(ready["tensors"]):
            shape = [int(dimension) for dimension in as_list(tensor["shape"])]
            values = np.frombuffer(
                weights, dtype="<f4", count=int(np.prod(shape)), offset=int(tensor["offset"])
            ).reshape(shape)
            param = f"{name}.{index}"
            initializers.append(numpy_helper.from_array(values, name=param))
            inputs.append(param)
        attrs = ready["attributes"].copy()
        for key in ("strides", "pads", "dilations", "kernel_shape"):
            if key in attrs:
                attrs[key] = [int(value) for value in attrs[key]]
        if "axis" in attrs:
            attrs["axis"] = int(attrs["axis"])
        nodes.append(helper.make_node(ready["op"], inputs, [name], name=name, **attrs))
        available.add(name)
        node_specs.remove(ready)

    graph = helper.make_graph(
        nodes, "vineyard-trunk-yolov2",
        [helper.make_tensor_value_info(spec["inputName"], TensorProto.FLOAT, list(map(int, spec["inputShape"])))],
        [helper.make_tensor_value_info(spec["outputName"], TensorProto.FLOAT, list(map(int, spec["outputShape"])))],
        initializers,
    )
    model = helper.make_model(graph, producer_name="vineyard-counter", opset_imports=[helper.make_opsetid("", 17)])
    model.ir_version = 9
    onnx.checker.check_model(model, full_check=True)
    destination.mkdir(parents=True, exist_ok=True)
    onnx.save(model, destination / "vine-trunk-yolov2.onnx")
    metadata = {key: spec[key] for key in ("inputName", "outputName", "inputShape", "anchors", "threshold")}
    (destination / "model.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    convert(args.source, args.destination)
