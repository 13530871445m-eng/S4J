"""
Sentence-BERT 语义相似 worker —— 循环读取 stdin JSON，输出 JSON 行

模型: 默认 paraphrase-multilingual-MiniLM-L12-v2
  - 可通过环境变量 SBERT_MODEL_NAME 切换
  - 选型对比见 docs/research/research_similarity.md（v1.2 A11）
  - 推荐替代: bge-large-zh-v1.5 / m3e-base / text2vec-base-chinese

参考:
  - Reimers & Gurevych (2019) Sentence-BERT. EMNLP-IJCNLP. DOI: 10.18653/v1/D19-1410
"""
import json
import sys
import importlib.util
import os
import threading

REQUIRED = ["sentence_transformers"]
MODEL_LOAD_TIMEOUT = int(os.environ.get("SBERT_LOAD_TIMEOUT", "120"))
# v1.2（A11）：模型名可配置，缺省使用多语言轻量模型
# 前端 algorithmConfig.js#similaritySemanticModel 应与此保持同步
MODEL_NAME = os.environ.get(
    "SBERT_MODEL_NAME", "paraphrase-multilingual-MiniLM-L12-v2"
)

_model = None


def check_deps():
    return [m for m in REQUIRED if importlib.util.find_spec(m) is None]


def load_model():
    global _model
    if _model is not None:
        return _model

    from sentence_transformers import SentenceTransformer

    def _create_model():
        local_error = None
        try:
            return SentenceTransformer(MODEL_NAME, local_files_only=True)
        except Exception as exc:
            local_error = exc

        mirror = os.environ.get("HF_ENDPOINT") or os.environ.get("HF_MIRROR")
        if mirror:
            os.environ["HF_ENDPOINT"] = mirror

        try:
            return SentenceTransformer(MODEL_NAME)
        except Exception as exc:
            if local_error is not None:
                raise RuntimeError(f"local cache unavailable: {local_error}; remote load failed: {exc}")
            raise

    result = [None, None]

    def _load():
        try:
            result[0] = _create_model()
        except Exception as e:
            result[1] = e

    t = threading.Thread(target=_load, daemon=True)
    t.start()
    t.join(timeout=MODEL_LOAD_TIMEOUT)

    if t.is_alive():
        raise TimeoutError(f"SentenceTransformer model load timed out after {MODEL_LOAD_TIMEOUT}s")
    if result[1] is not None:
        raise RuntimeError(f"model load failed: {result[1]}")

    _model = result[0]
    return _model


def handle(req):
    from sentence_transformers import util
    mode = req.get('mode', 'similarity')

    if mode == 'encode':
        # v1.3 (A12): only encode texts and return embeddings; caller caches them
        # and computes cosine against a cached corpus. Avoids re-encoding the whole
        # candidate corpus for every query accident.
        texts = req.get('texts') or req.get('texts_a') or req.get('rowsA') or []
        if not texts:
            return {"status": "ok", "embeddings": []}
        model = load_model()
        emb = model.encode(texts, convert_to_tensor=True, show_progress_bar=False)
        return {"status": "ok", "embeddings": emb.cpu().numpy().tolist()}

    texts_a = req.get('texts_a', req.get('rowsA', []))
    texts_b = req.get('texts_b', req.get('rowsB', []))
    if not texts_a or not texts_b:
        return {"status": "ok", "matrix": []}
    model = load_model()
    emb_a = model.encode(texts_a, convert_to_tensor=True, show_progress_bar=False)
    emb_b = model.encode(texts_b, convert_to_tensor=True, show_progress_bar=False)
    sims = util.cos_sim(emb_a, emb_b).cpu().numpy()
    return {"status": "ok", "matrix": sims.tolist()}


if __name__ == '__main__':
    miss = check_deps()
    if miss:
        print(json.dumps({"status": "missing", "modules": miss}))
        sys.exit(0)

    try:
        load_model()
    except Exception as e:
        print(json.dumps({"status": "error", "message": str(e)}))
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
        except Exception as e:
            print(json.dumps({"status": "error", "message": str(e)}))
            sys.stdout.flush()
