"""
Sentence-BERT 语义相似 (Reimers & Gurevych, 2019 EMNLP)
模型: paraphrase-multilingual-MiniLM-L12-v2 (多语言支持中文)
"""
import json
import sys
import importlib.util
import os

REQUIRED = ["sentence_transformers"]
MODEL_NAME = "paraphrase-multilingual-MiniLM-L12-v2"


def check_deps():
    return [m for m in REQUIRED if importlib.util.find_spec(m) is None]


if __name__ == '__main__':
    req = json.load(sys.stdin)
    miss = check_deps()
    if miss:
        print(json.dumps({"status": "missing", "modules": miss}))
        sys.exit(0)

    try:
        def load_model():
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

        from sentence_transformers import SentenceTransformer, util
        model = load_model()
        texts_a = req.get('texts_a', req.get('rowsA', []))
        texts_b = req.get('texts_b', req.get('rowsB', []))
        if not texts_a or not texts_b:
            print(json.dumps({"status": "ok", "matrix": []}))
            sys.exit(0)
        emb_a = model.encode(texts_a, convert_to_tensor=True, show_progress_bar=False)
        emb_b = model.encode(texts_b, convert_to_tensor=True, show_progress_bar=False)
        sims = util.cos_sim(emb_a, emb_b).cpu().numpy()
        print(json.dumps({"status": "ok", "matrix": sims.tolist()}))
    except Exception as e:
        print(json.dumps({"status": "error", "message": str(e)}))
