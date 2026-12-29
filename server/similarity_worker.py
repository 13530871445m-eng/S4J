"""
Offline semantic embedding worker.

Default model: BAAI/bge-small-zh-v1.5 ONNX (INT8 or FP32).
Falls back to a missing-deps status when onnxruntime/tokenizers or the
local model directory is unavailable. Does not import torch.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import sys
import importlib.util

REQUIRED = ["onnxruntime", "tokenizers"]
MODEL_ID = os.environ.get("S4J_EMBED_MODEL_ID", "bge-small-zh-v1.5")
PRECISION = os.environ.get("S4J_EMBED_PRECISION", "fp32").strip().lower() or "fp32"
SERVER_DIR = os.path.abspath(os.path.dirname(__file__))
DEFAULT_MODEL_DIR = os.path.join(SERVER_DIR, "models", "bge-small-zh-v1.5-onnx")
MODEL_DIR = os.environ.get("S4J_EMBED_MODEL_DIR", DEFAULT_MODEL_DIR)

_session = None
_tokenizer = None
_manifest = None


def check_deps():
    missing = [name for name in REQUIRED if importlib.util.find_spec(name) is None]
    model_files = [
        os.path.join(MODEL_DIR, "tokenizer.json"),
        os.path.join(MODEL_DIR, "model_int8.onnx"),
        os.path.join(MODEL_DIR, "model_fp32.onnx"),
    ]
    if not os.path.isdir(MODEL_DIR) or not os.path.isfile(model_files[0]) or not (os.path.isfile(model_files[1]) or os.path.isfile(model_files[2])):
        missing.append("bge-onnx-model")
    return missing


def _sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_manifest():
    global _manifest
    if _manifest is not None:
        return _manifest
    manifest_path = os.path.join(MODEL_DIR, "model_manifest.json")
    if os.path.isfile(manifest_path):
        with open(manifest_path, "r", encoding="utf-8") as handle:
            _manifest = json.load(handle)
    else:
        _manifest = {"modelId": MODEL_ID, "dim": 512, "precision": PRECISION}
    return _manifest


def _model_file():
    manifest = load_manifest()
    precision = PRECISION if PRECISION in ("int8", "fp32") else "fp32"
    preferred = "model_int8.onnx" if precision == "int8" else "model_fp32.onnx"
    candidate = os.path.join(MODEL_DIR, preferred)
    if os.path.isfile(candidate):
        return candidate, precision
    fallback = os.path.join(MODEL_DIR, "model_fp32.onnx" if precision == "int8" else "model_int8.onnx")
    if os.path.isfile(fallback):
        return fallback, "fp32" if fallback.endswith("fp32.onnx") else "int8"
    raise FileNotFoundError("未找到本地 ONNX 模型文件。")


def load_model():
    global _session, _tokenizer
    if _session is not None and _tokenizer is not None:
        return _session, _tokenizer
    import onnxruntime as ort
    from tokenizers import Tokenizer

    model_path, _precision = _model_file()
    tokenizer_path = os.path.join(MODEL_DIR, "tokenizer.json")
    _tokenizer = Tokenizer.from_file(tokenizer_path)
    _session = ort.InferenceSession(model_path, providers=["CPUExecutionProvider"])
    return _session, _tokenizer


def _l2_normalize(vector):
    norm = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / norm for value in vector]


def _encode_batch(texts, session, tokenizer):
    encoded = [tokenizer.encode(str(text or "")) for text in texts]
    max_len = max((len(item.ids) for item in encoded), default=1)
    input_ids = []
    attention_mask = []
    token_type_ids = []
    for item in encoded:
        ids = list(item.ids)[:512]
        mask = [1] * len(ids)
        pad = max_len - len(ids)
        input_ids.append(ids + [0] * pad)
        attention_mask.append(mask + [0] * pad)
        token_type_ids.append([0] * max_len)
    feeds = {}
    input_names = {item.name for item in session.get_inputs()}
    if "input_ids" in input_names:
        feeds["input_ids"] = input_ids
    if "attention_mask" in input_names:
        feeds["attention_mask"] = attention_mask
    if "token_type_ids" in input_names:
        feeds["token_type_ids"] = token_type_ids
    outputs = session.run(None, feeds)
    hidden = outputs[0]
    embeddings = []
    for row in hidden:
        first = row[0]
        cls = first if hasattr(first, "__len__") else row
        embeddings.append(_l2_normalize([float(value) for value in cls]))
    return embeddings


def encode_texts(texts, batch_size=16):
    session, tokenizer = load_model()
    values = [str(text or "") for text in texts]
    embeddings = []
    for start in range(0, len(values), max(1, int(batch_size))):
        embeddings.extend(_encode_batch(values[start:start + batch_size], session, tokenizer))
    return embeddings


def handle(req):
    mode = req.get("mode", "similarity")
    manifest = load_manifest()
    model_path, precision = _model_file()
    model_meta = {
        "model": manifest.get("modelId") or MODEL_ID,
        "precision": precision,
        "dim": int(manifest.get("dim") or 512),
        "manifestHash8": str(manifest.get("sha256") or _sha256_file(model_path))[:8]
    }
    if mode == "health":
        return {"status": "ok", "ready": True, **model_meta, "modelDir": MODEL_DIR}
    if mode == "encode":
        texts = req.get("texts") or req.get("texts_a") or req.get("rowsA") or []
        if not texts:
            return {"status": "ok", "embeddings": [], **model_meta}
        return {"status": "ok", "embeddings": encode_texts(texts), **model_meta}

    texts_a = req.get("texts_a", req.get("rowsA", []))
    texts_b = req.get("texts_b", req.get("rowsB", []))
    if not texts_a or not texts_b:
        return {"status": "ok", "matrix": [], **model_meta}
    unique = []
    seen = {}
    for text in list(texts_a) + list(texts_b):
        key = str(text or "")
        if key not in seen:
            seen[key] = len(unique)
            unique.append(key)
    encoded = encode_texts(unique)
    lookup = {text: encoded[index] for text, index in seen.items()}
    matrix = []
    for left in texts_a:
        left_vec = lookup[str(left or "")]
        matrix.append([sum(x * y for x, y in zip(left_vec, lookup[str(right or "")])) for right in texts_b])
    return {"status": "ok", "matrix": matrix, **model_meta}


if __name__ == "__main__":
    miss = check_deps()
    if miss:
        print(json.dumps({"status": "missing", "modules": miss}))
        sys.exit(0)
    try:
        load_model()
    except Exception as error:
        print(json.dumps({"status": "error", "message": str(error)}))
        sys.exit(0)
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            result = handle(req)
            print(json.dumps(result, default=str))
            sys.stdout.flush()
        except Exception as error:
            print(json.dumps({"status": "error", "message": str(error)}))
            sys.stdout.flush()
