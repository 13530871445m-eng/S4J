"""
Offline semantic embedding worker.

Default model: BAAI/bge-small-zh-v1.5 ONNX. INT8 is used only when the
ablation lock passes; otherwise the runtime prefers pre-optimized FP16,
which matches FP32 retrieval quality while staying inside the 150 MB RSS
gate. FP32 remains available through S4J_EMBED_PRECISION=fp32.
Does not import torch.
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
PRECISION = os.environ.get("S4J_EMBED_PRECISION", "fp16").strip().lower() or "fp16"
SERVER_DIR = os.path.abspath(os.path.dirname(__file__))
DEFAULT_MODEL_DIR = os.path.join(SERVER_DIR, "models", "bge-small-zh-v1.5-onnx")
MODEL_DIR = os.environ.get("S4J_EMBED_MODEL_DIR", DEFAULT_MODEL_DIR)
PRECISION_FILES = {
    "fp16": "model_fp16.onnx",
    "fp32": "model_fp32.onnx",
    "int8": "model_int8.onnx",
}
FALLBACK_ORDER = ("fp16", "fp32", "int8")

_session = None
_tokenizer = None
_manifest = None
_loaded_precision = None


def check_deps():
    missing = [name for name in REQUIRED if importlib.util.find_spec(name) is None]
    tokenizer_path = os.path.join(MODEL_DIR, "tokenizer.json")
    model_present = any(os.path.isfile(os.path.join(MODEL_DIR, name)) for name in PRECISION_FILES.values())
    if not os.path.isdir(MODEL_DIR) or not os.path.isfile(tokenizer_path) or not model_present:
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


def _requested_precision():
    return PRECISION if PRECISION in PRECISION_FILES else "fp16"


def _model_file():
    requested = _requested_precision()
    search = (requested,) + tuple(item for item in FALLBACK_ORDER if item != requested)
    for precision in search:
        candidate = os.path.join(MODEL_DIR, PRECISION_FILES[precision])
        if os.path.isfile(candidate):
            return candidate, precision
    raise FileNotFoundError("未找到本地 ONNX 模型文件。")


def load_model():
    global _session, _tokenizer, _loaded_precision
    if _session is not None and _tokenizer is not None:
        return _session, _tokenizer
    import onnxruntime as ort
    from tokenizers import Tokenizer

    model_path, precision = _model_file()
    tokenizer_path = os.path.join(MODEL_DIR, "tokenizer.json")
    _tokenizer = Tokenizer.from_file(tokenizer_path)
    session_options = ort.SessionOptions()
    # Keep the CPU arena from remaining resident after the 521-accident encode.
    session_options.enable_cpu_mem_arena = False
    if precision == "fp16":
        # The shipped FP16 graph is already optimized offline. Reloading it with
        # runtime optimizations recreates the FP32-class RSS spike.
        session_options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
    _session = ort.InferenceSession(model_path, sess_options=session_options, providers=["CPUExecutionProvider"])
    _loaded_precision = precision
    return _session, _tokenizer


def _l2_normalize(vector):
    norm = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / norm for value in vector]


def _encode_batch(texts, session, tokenizer):
    encoded = [tokenizer.encode(str(text or "")) for text in texts]
    id_lists = [list(item.ids)[:512] for item in encoded]
    max_len = max((len(item) for item in id_lists), default=1)
    input_ids = []
    attention_mask = []
    token_type_ids = []
    for ids in id_lists:
        pad = max_len - len(ids)
        input_ids.append(ids + [0] * pad)
        attention_mask.append([1] * len(ids) + [0] * pad)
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


def encode_texts(texts, batch_size=None):
    if batch_size is None:
        batch_size = int(os.environ.get("S4J_EMBED_BATCH") or 7)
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
    files = manifest.get("files") or {}
    precision_hash = (files.get(precision) or {}).get("sha256")
    model_meta = {
        "model": manifest.get("modelId") or MODEL_ID,
        "precision": precision,
        "dim": int(manifest.get("dim") or 512),
        "manifestHash8": str(precision_hash or manifest.get("sha256") or _sha256_file(model_path))[:8]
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
