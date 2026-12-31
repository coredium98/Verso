"""Makes lighter files of AuraFace.

python3 quantize.py <name> [max|share|half]    writes $S/models/auraface/<name>.onnx

max, share: 8-bit numbers everywhere. half: the numbers are only stored on 16 bits, and the
calculation stays the one of the normal file.

Only onnxruntime is needed. The few messages of the ONNX format that are used are described here."""

import json
import os
import sys

os.environ["ORT_DISABLE_TELEMETRY"] = "1"  # Before the import, or a message is sent.
import onnxruntime as ort
from google.protobuf import descriptor_pb2, descriptor_pool, message_factory

from faces import HOME, SMALLEST, gather, table
from models import *

FLOAT, UINT8, INT8, INT32, HALF = 1, 2, 3, 6, 10
FIELDS = {
    "Model": [("graph", 7, "Graph", 0), ("opset_import", 8, "Opset", 1)],
    "Opset": [("domain", 1, "s", 0), ("version", 2, "i", 0)],
    "Graph": [("node", 1, "Node", 1), ("initializer", 5, "Tensor", 1), ("output", 12, "Value", 1)],
    "Value": [("name", 1, "s", 0)],
    "Node": [
        ("input", 1, "s", 1),
        ("output", 2, "s", 1),
        ("name", 3, "s", 0),
        ("op_type", 4, "s", 0),
        ("attribute", 5, "Attribute", 1),
    ],
    "Attribute": [("name", 1, "s", 0), ("i", 3, "i", 0), ("type", 20, "i32", 0)],
    "Tensor": [
        ("dims", 1, "i", 1),
        ("data_type", 2, "i32", 0),
        ("name", 8, "s", 0),
        ("raw_data", 9, "b", 0),
    ],
}


def messages():
    F = descriptor_pb2.FieldDescriptorProto
    kinds = {"s": F.TYPE_STRING, "i": F.TYPE_INT64, "i32": F.TYPE_INT32, "b": F.TYPE_BYTES}
    # What is not described here is kept as it is: this is how the format works.
    file = descriptor_pb2.FileDescriptorProto(name="small.proto", package="small", syntax="proto2")
    for name, fields in FIELDS.items():
        m = file.message_type.add(name=name)
        for field, number, kind, many in fields:
            f = m.field.add(name=field, number=number, label=3 if many else 1)
            f.type = kinds.get(kind, F.TYPE_MESSAGE)
            if kind not in kinds:
                f.type_name = f".small.{kind}"
    pool = descriptor_pool.DescriptorPool()
    pool.Add(file)
    return {
        n: message_factory.GetMessageClass(pool.FindMessageTypeByName(f"small.{n}")) for n in FIELDS
    }


M = messages()


def tensor(name, x):
    kind = {"float32": FLOAT, "uint8": UINT8, "int8": INT8, "int32": INT32, "float16": HALF}[
        str(x.dtype)
    ]
    return M["Tensor"](dims=list(x.shape), data_type=kind, name=name, raw_data=x.tobytes())


def node(kind, inputs, output, axis=None):
    n = M["Node"](input=inputs, output=[output], name=output + "_node", op_type=kind)
    if axis is not None:
        n.attribute.add(name="axis", i=axis, type=2)
    return n


def fused(source, target):
    """Convolution and normalization become one step, as onnxruntime does when it loads a file."""
    o = ort.SessionOptions()
    o.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
    o.optimized_model_filepath = target
    ort.InferenceSession(source, o, providers=["CPUExecutionProvider"])


def spare_faces():
    """Faces of the photos that serve in no pair."""
    used = {k["path"] for k in gather("train")[0]}
    paths = json.load(open(HOME + "train.paths.json"))
    o = table(HOME + "train.open", 6 + 512)
    rows = [i for i, r in enumerate(o) if paths[int(r[0])] not in used and min(r[3:5]) >= SMALLEST]
    rows = np.random.default_rng(0).permutation(rows)[:160]
    read = lambda i: Image.open(f"{HOME}train.open.straight/{i:05d}.png").convert("RGB")
    x = np.stack([np.asarray(read(i), np.float32) for i in rows])
    return (x.transpose(0, 3, 1, 2) - 127.5) / 127.5


def ranges(path, names, faces, how):
    """Lowest and highest number that goes through each place."""
    m = M["Model"].FromString(open(path, "rb").read())
    known = {o.name for o in m.graph.output}
    m.graph.output.extend(M["Value"](name=n) for n in names if n not in known | {"data"})
    s = ort.InferenceSession(m.SerializeToString(), providers=["CPUExecutionProvider"])
    seen = {n: [] for n in names}
    for x in faces:
        values = {"data": x[None]} | dict(
            zip([o.name for o in s.get_outputs()], s.run(None, {"data": x[None]}))
        )
        for n in names:
            v = values[n]
            cut = (v.min(), v.max()) if how == "max" else np.percentile(v, [0.005, 99.995])
            seen[n].append(cut)
    pick = (np.min, np.max) if how == "max" else (np.median, np.median)
    return {
        n: (float(pick[0]([a for a, _ in v])), float(pick[1]([b for _, b in v])))
        for n, v in seen.items()
    }


def quantize(path, target, faces, how):
    m = M["Model"].FromString(open(path, "rb").read())
    g = m.graph
    # One scale for each filter needs version 13. The other steps used here are the same in both.
    next(o for o in m.opset_import if not o.domain).version = 13
    weights = {t.name: t for t in g.initializer}
    kinds = ("Conv", "Gemm")
    steps = [n for n in g.node if n.op_type in kinds]
    # The inputs of the convolutions, and what comes out of them and of the sums.
    places = {n.input[0] for n in steps} | {n.output[0] for n in g.node if n.op_type == "Add"}
    places |= {i for n in g.node if n.op_type == "Add" for i in n.input if i not in weights}
    places = sorted(places)
    seen = ranges(path, places, faces, how)
    new, scale = [], {}
    for p in places:
        low, high = min(seen[p][0], 0), max(seen[p][1], 0)
        s = max((high - low) / 255, 1e-8)
        zero = np.uint8(np.clip(round(-low / s), 0, 255))
        scale[p] = s
        g.initializer.extend([tensor(p + "_s", np.float32(s)), tensor(p + "_z", zero)])
        new.append(node("QuantizeLinear", [p, p + "_s", p + "_z"], p + "_q"))
        new.append(node("DequantizeLinear", [p + "_q", p + "_s", p + "_z"], p + "_d"))
    gone = set()
    for n in g.node:
        if n.op_type == "Add":
            for k, i in enumerate(n.input):
                n.input[k] = i + "_d" if i in scale else i
        if n.op_type not in kinds:
            continue
        w = weights[n.input[1]]
        x = np.frombuffer(w.raw_data, np.float32).reshape(w.dims)
        flip = n.op_type == "Gemm" and any(a.name == "transB" and a.i for a in n.attribute)
        axis = 0 if n.op_type == "Conv" or flip else 1
        most = np.abs(x).max(tuple(k for k in range(x.ndim) if k != axis))
        s = np.maximum(most / 127, 1e-12).astype(np.float32)
        shape = [-1 if k == axis else 1 for k in range(x.ndim)]
        q = np.clip(np.round(x / s.reshape(shape)), -127, 127).astype(np.int8)
        g.initializer.extend(
            [
                tensor(w.name + "_q", q),
                tensor(w.name + "_s", s),
                tensor(w.name + "_z", np.zeros(len(s), np.int8)),
            ]
        )
        new.append(
            node(
                "DequantizeLinear",
                [w.name + "_q", w.name + "_s", w.name + "_z"],
                w.name + "_d",
                axis,
            )
        )
        gone.add(w.name)
        if len(n.input) > 2 and n.op_type == "Conv":
            b = weights[n.input[2]]
            total = (s * scale[n.input[0]]).astype(np.float32)
            v = np.round(np.frombuffer(b.raw_data, np.float32) / total)
            v = np.clip(v, -(2**31) + 1, 2**31 - 1).astype(np.int32)
            g.initializer.extend(
                [
                    tensor(b.name + "_q", v),
                    tensor(b.name + "_s", total),
                    tensor(b.name + "_z", np.zeros(len(v), np.int32)),
                ]
            )
            new.append(
                node(
                    "DequantizeLinear",
                    [b.name + "_q", b.name + "_s", b.name + "_z"],
                    b.name + "_d",
                    0,
                )
            )
            gone.add(b.name)
            n.input[2] = b.name + "_d"
        n.input[0], n.input[1] = n.input[0] + "_d", w.name + "_d"
    # Each step goes after the ones that make its inputs.
    left = new + list(g.node)
    ready = {"data"} | {t.name for t in g.initializer}
    order = []
    while left:
        now = [n for n in left if all(i in ready or not i for i in n.input)]
        assert now, "a step waits for something that never comes"
        order += now
        ready |= {o for n in now for o in n.output}
        left = [n for n in left if not any(n is k for k in now)]
    still = {i for n in order for i in n.input}
    keep = [t for t in g.initializer if t.name in still and t.name not in gone]
    del g.node[:], g.initializer[:]
    g.node.extend(order)
    g.initializer.extend(keep)
    open(target, "wb").write(m.SerializeToString())


def store_on_half(path, target):
    m = M["Model"].FromString(open(path, "rb").read())
    g = m.graph
    casts, kept = [], []
    for t in g.initializer:
        if t.data_type != FLOAT or len(t.raw_data) < 1024:
            kept.append(t)
            continue
        x = np.frombuffer(t.raw_data, np.float32)
        assert np.abs(x).max() < 65000
        kept.append(tensor(t.name + "_half", x.astype(np.float16).reshape(t.dims)))
        n = M["Node"](
            input=[t.name + "_half"], output=[t.name], name=t.name + "_cast", op_type="Cast"
        )
        n.attribute.add(name="to", i=FLOAT, type=2)
        casts.append(n)
    order = casts + list(g.node)
    del g.node[:], g.initializer[:]
    g.node.extend(order)
    g.initializer.extend(kept)
    open(target, "wb").write(m.SerializeToString())


if __name__ == "__main__":
    name, how = sys.argv[1], (sys.argv[2:] or ["max"])[0]
    folder = MODELS + "auraface/"
    fused(folder + "glintr100.onnx", folder + "fused.onnx")
    m = M["Model"].FromString(open(folder + "fused.onnx", "rb").read())
    import collections

    print(
        collections.Counter(n.op_type for n in m.graph.node),
        [(o.domain, o.version) for o in m.opset_import],
    )
    if how == "half":
        store_on_half(folder + "glintr100.onnx", f"{folder}{name}.onnx")
    else:
        quantize(folder + "fused.onnx", f"{folder}{name}.onnx", spare_faces(), how)
    print(name, round(os.path.getsize(f"{folder}{name}.onnx") / 1e6), "MB")
