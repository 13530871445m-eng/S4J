"""Export BAAI/bge-small-zh-v1.5 to FP32 ONNX and dynamically quantized INT8."""
from __future__ import annotations

import hashlib
import json
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_DIR = os.environ.get("S4J_EMBED_MODEL_DIR", os.path.join(ROOT, "server", "models", "bge-small-zh-v1.5-onnx"))
MODEL_NAME = "BAAI/bge-small-zh-v1.5"


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    try:
        from transformers import AutoModel, AutoTokenizer
        import torch
    except Exception as error:
        print(json.dumps({"status": "missing", "message": f"export requires transformers/torch on the build machine: {error}"}))
        return 1

    tokenizer = AutoTokenizer.from_pretrained(MODEL_NAME, local_files_only=os.environ.get("HF_HUB_OFFLINE") == "1")
    model = AutoModel.from_pretrained(MODEL_NAME, local_files_only=os.environ.get("HF_HUB_OFFLINE") == "1")
    model.eval()

    class Encoder(torch.nn.Module):
        def __init__(self, encoder):
            super().__init__()
            self.encoder = encoder

        def forward(self, input_ids, attention_mask, token_type_ids):
            return self.encoder(
                input_ids=input_ids,
                attention_mask=attention_mask,
                token_type_ids=token_type_ids,
            ).last_hidden_state

    wrapped = Encoder(model)
    dummy = tokenizer(["硅烷气柜微漏"], return_tensors="pt", padding=True, truncation=True, max_length=32)
    fp32_path = os.path.join(OUT_DIR, "model_fp32.onnx")
    export_kwargs = dict(
        input_names=["input_ids", "attention_mask", "token_type_ids"],
        output_names=["last_hidden_state"],
        dynamic_axes={
            "input_ids": {0: "batch", 1: "sequence"},
            "attention_mask": {0: "batch", 1: "sequence"},
            "token_type_ids": {0: "batch", 1: "sequence"},
            "last_hidden_state": {0: "batch", 1: "sequence"},
        },
        opset_version=17,
    )
    args = (dummy["input_ids"], dummy["attention_mask"], dummy.get("token_type_ids", torch.zeros_like(dummy["input_ids"])))
    try:
        torch.onnx.export(wrapped, args, fp32_path, dynamo=False, **export_kwargs)
    except TypeError:
        torch.onnx.export(wrapped, args, fp32_path, **export_kwargs)
    tokenizer.save_pretrained(OUT_DIR)
    int8_path = os.path.join(OUT_DIR, "model_int8.onnx")
    try:
        from onnxruntime.quantization import QuantType, quantize_dynamic
        quantize_dynamic(fp32_path, int8_path, weight_type=QuantType.QInt8)
    except Exception as error:
        print(json.dumps({"status": "error", "message": f"INT8 quantization failed: {error}"}))
        return 1

    manifest = {
        "modelId": "bge-small-zh-v1.5",
        "source": MODEL_NAME,
        "dim": 512,
        "pooling": "cls",
        "precisionDefault": "fp16",
        "files": {
            "fp32": {"path": "model_fp32.onnx", "sha256": sha256_file(fp32_path)},
            "int8": {"path": "model_int8.onnx", "sha256": sha256_file(int8_path)},
            "tokenizer": {"path": "tokenizer.json", "sha256": sha256_file(os.path.join(OUT_DIR, "tokenizer.json"))},
        },
    }
    import importlib.util
    optimize_path = os.path.join(os.path.dirname(__file__), "optimize-bge-fp16.py")
    spec = importlib.util.spec_from_file_location("optimize_bge_fp16", optimize_path)
    optimize_mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(optimize_mod)
    fp16_raw = os.path.join(OUT_DIR, "model_fp16.raw.onnx")
    fp16_path = os.path.join(OUT_DIR, "model_fp16.onnx")
    optimize_mod.convert_fp16(fp32_path, fp16_raw)
    optimize_mod.optimize_fp16(fp16_raw, fp16_path)
    if os.path.isfile(fp16_raw):
        os.remove(fp16_raw)
    manifest["files"]["fp16"] = {"path": "model_fp16.onnx", "sha256": sha256_file(fp16_path)}
    manifest["sha256"] = manifest["files"]["fp16"]["sha256"]
    with open(os.path.join(OUT_DIR, "model_manifest.json"), "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    print(json.dumps({"status": "ok", "outDir": OUT_DIR, "dim": 512, "int8Bytes": os.path.getsize(int8_path)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
