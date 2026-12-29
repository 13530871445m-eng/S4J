"""Convert the local BGE FP32 ONNX graph to a pre-optimized FP16 runtime model."""
from __future__ import annotations

import hashlib
import json
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.environ.get("S4J_EMBED_MODEL_DIR", os.path.join(ROOT, "server", "models", "bge-small-zh-v1.5-onnx"))


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def convert_fp16(fp32_path, fp16_path):
    import onnx
    from onnxruntime.transformers.float16 import convert_float_to_float16

    model = onnx.load(fp32_path)
    converted = convert_float_to_float16(model, keep_io_types=True)
    onnx.save(converted, fp16_path)


def optimize_fp16(source_path, target_path):
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.optimized_model_filepath = target_path
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_EXTENDED
    ort.InferenceSession(source_path, sess_options=options, providers=["CPUExecutionProvider"])


def update_manifest(fp16_path):
    manifest_path = os.path.join(OUT_DIR, "model_manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as handle:
        manifest = json.load(handle)
    manifest.setdefault("files", {})
    manifest["files"]["fp16"] = {"path": "model_fp16.onnx", "sha256": sha256_file(fp16_path)}
    manifest["precisionDefault"] = "fp16"
    manifest["sha256"] = manifest["files"]["fp16"]["sha256"]
    with open(manifest_path, "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    return manifest


def main():
    fp32_path = os.path.join(OUT_DIR, "model_fp32.onnx")
    fp16_path = os.path.join(OUT_DIR, "model_fp16.onnx")
    raw_path = os.path.join(OUT_DIR, "model_fp16.raw.onnx")
    if not os.path.isfile(fp32_path):
        print(json.dumps({"status": "missing", "message": "model_fp32.onnx is required"}))
        return 1
    convert_fp16(fp32_path, raw_path)
    optimize_fp16(raw_path, fp16_path)
    if os.path.isfile(raw_path):
        os.remove(raw_path)
    manifest = update_manifest(fp16_path)
    print(json.dumps({
        "status": "ok",
        "fp16Bytes": os.path.getsize(fp16_path),
        "sha256": manifest["files"]["fp16"]["sha256"],
        "precisionDefault": manifest["precisionDefault"]
    }, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
