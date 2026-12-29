"""INT8 vs FP32 retrieval ablation for BGE ONNX."""
from __future__ import annotations

import json
import math
import os
import sys
import time

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SERVER = os.path.join(ROOT, "server")
sys.path.insert(0, SERVER)

from similarity_worker import encode_texts, load_model  # noqa: E402
import similarity_worker as worker  # noqa: E402


def accident_text(accident):
    parts = [
        accident.get("事故名称"),
        accident.get("事故类型"),
        accident.get("工艺设备"),
        accident.get("工艺操作"),
        accident.get("运营阶段"),
        accident.get("化工工艺"),
        accident.get("直接原因"),
        accident.get("间接原因"),
    ]
    return " ".join(str(item).replace("\n", " ").strip() for item in parts if str(item or "").strip())


def cosine(left, right):
    return sum(a * b for a, b in zip(left, right))


def rank(query_vec, corpus, exclude_index):
    scored = []
    for index, vector in enumerate(corpus):
        if index == exclude_index:
            continue
        scored.append((cosine(query_vec, vector), index))
    scored.sort(key=lambda item: item[0], reverse=True)
    return [index for _score, index in scored]


def ndcg_at_k(predicted, relevant, k=10):
    dcg = 0.0
    for rank_index, item in enumerate(predicted[:k], start=1):
        if item in relevant:
            dcg += 1.0 / math.log2(rank_index + 1)
    ideal = sum(1.0 / math.log2(rank_index + 1) for rank_index in range(1, min(k, len(relevant)) + 1))
    return 0.0 if ideal == 0 else dcg / ideal


def recall_at_k(predicted, relevant, k=10):
    if not relevant:
        return 0.0
    hit = sum(1 for item in predicted[:k] if item in relevant)
    return hit / min(k, len(relevant))


def mrr(predicted, relevant):
    for rank_index, item in enumerate(predicted, start=1):
        if item in relevant:
            return 1.0 / rank_index
    return 0.0


def spearman(xs, ys):
    n = len(xs)
    if n < 2:
        return 1.0

    def ranks(values):
        order = sorted(range(n), key=lambda index: values[index])
        out = [0.0] * n
        index = 0
        while index < n:
            end = index
            while end + 1 < n and values[order[end + 1]] == values[order[index]]:
                end += 1
            avg = (index + end) / 2.0 + 1.0
            for cursor in range(index, end + 1):
                out[order[cursor]] = avg
            index = end + 1
        return out

    rx = ranks(xs)
    ry = ranks(ys)
    mean_x = sum(rx) / n
    mean_y = sum(ry) / n
    num = sum((a - mean_x) * (b - mean_y) for a, b in zip(rx, ry))
    den_x = math.sqrt(sum((a - mean_x) ** 2 for a in rx))
    den_y = math.sqrt(sum((b - mean_y) ** 2 for b in ry))
    if den_x == 0 or den_y == 0:
        return 1.0
    return num / (den_x * den_y)


def encode_precision(precision, texts):
    worker._session = None
    worker._tokenizer = None
    worker.PRECISION = precision
    os.environ["S4J_EMBED_PRECISION"] = precision
    load_model()
    started = time.perf_counter()
    vectors = encode_texts(texts)
    elapsed = time.perf_counter() - started
    return vectors, elapsed


def main():
    snapshot_path = os.path.join(ROOT, "server", "workspace", "accidents.json")
    with open(snapshot_path, "r", encoding="utf-8") as handle:
        payload = json.load(handle)
    items = payload.get("items") or payload
    texts = [accident_text(item) or str(item.get("id")) for item in items]
    ids = [item.get("id") for item in items]
    fp32, fp32_s = encode_precision("fp32", texts)
    int8, int8_s = encode_precision("int8", texts)
    fp16, fp16_s = encode_precision("fp16", texts)

    ndcgs = []
    recalls = []
    mrrs = []
    overlaps = []
    cosine_fp32 = []
    cosine_int8 = []
    classic_ids = {517, 518, 519, 520, 521}
    classic_ok = True
    classic_detail = []

    for index, query in enumerate(fp32):
        fp_rank = rank(query, fp32, index)
        int_rank = rank(int8[index], int8, index)
        relevant = set(fp_rank[:10])
        ndcgs.append(ndcg_at_k(int_rank, relevant, 10))
        recalls.append(recall_at_k(int_rank, relevant, 10))
        mrrs.append(mrr(int_rank, set(fp_rank[:1])))
        overlaps.append(len(set(int_rank[:10]) & set(fp_rank[:10])) / 10.0)
        for other in range(index + 1, len(fp32)):
            cosine_fp32.append(cosine(fp32[index], fp32[other]))
            cosine_int8.append(cosine(int8[index], int8[other]))
        if ids[index] in classic_ids:
            fp_top5 = fp_rank[:5]
            int_top5 = int_rank[:5]
            overlap = len(set(fp_top5) & set(int_top5))
            classic_detail.append({"id": ids[index], "top5Overlap": overlap, "fp32Top1": ids[fp_top5[0]], "int8Top1": ids[int_top5[0]]})
            if overlap < 5 or fp_top5[0] != int_top5[0]:
                classic_ok = False

    summary = {
        "caseCount": len(texts),
        "fp32EncodeSeconds": round(fp32_s, 3),
        "int8EncodeSeconds": round(int8_s, 3),
        "deltaNdcgAt10": round(sum(ndcgs) / len(ndcgs) - 1.0, 6),
        "deltaRecallAt10": round(sum(recalls) / len(recalls) - 1.0, 6),
        "deltaMrr": round(sum(mrrs) / len(mrrs) - 1.0, 6),
        "spearman": round(spearman(cosine_fp32, cosine_int8), 6),
        "top10Overlap": round(sum(overlaps) / len(overlaps), 6),
        "classicTop5Unchanged": classic_ok,
        "classicDetail": classic_detail,
        "int8Lock": False,
    }
    summary["int8Lock"] = (
        summary["deltaNdcgAt10"] >= -0.010
        and summary["deltaRecallAt10"] >= -0.010
        and summary["deltaMrr"] >= -0.010
        and summary["spearman"] >= 0.990
        and summary["top10Overlap"] >= 0.90
        and summary["classicTop5Unchanged"]
        and summary["int8EncodeSeconds"] <= 3.0
    )
    fp16_ndcgs = []
    fp16_recalls = []
    fp16_mrrs = []
    fp16_overlaps = []
    cosine_fp16 = []
    fp16_classic_ok = True
    fp16_classic_detail = []
    cosine_fp32_for_fp16 = []
    for index, query in enumerate(fp32):
        fp_rank = rank(query, fp32, index)
        fp16_rank = rank(fp16[index], fp16, index)
        relevant = set(fp_rank[:10])
        fp16_ndcgs.append(ndcg_at_k(fp16_rank, relevant, 10))
        fp16_recalls.append(recall_at_k(fp16_rank, relevant, 10))
        fp16_mrrs.append(mrr(fp16_rank, set(fp_rank[:1])))
        fp16_overlaps.append(len(set(fp16_rank[:10]) & set(fp_rank[:10])) / 10.0)
        for other in range(index + 1, len(fp32)):
            cosine_fp32_for_fp16.append(cosine(fp32[index], fp32[other]))
            cosine_fp16.append(cosine(fp16[index], fp16[other]))
        if ids[index] in classic_ids:
            fp_top5 = fp_rank[:5]
            fp16_top5 = fp16_rank[:5]
            overlap = len(set(fp_top5) & set(fp16_top5))
            fp16_classic_detail.append({"id": ids[index], "top5Overlap": overlap, "fp32Top1": ids[fp_top5[0]], "fp16Top1": ids[fp16_top5[0]]})
            if overlap < 5 or fp_top5[0] != fp16_top5[0]:
                fp16_classic_ok = False

    summary["fp16EncodeSeconds"] = round(fp16_s, 3)
    summary["fp16DeltaNdcgAt10"] = round(sum(fp16_ndcgs) / len(fp16_ndcgs) - 1.0, 6)
    summary["fp16DeltaRecallAt10"] = round(sum(fp16_recalls) / len(fp16_recalls) - 1.0, 6)
    summary["fp16DeltaMrr"] = round(sum(fp16_mrrs) / len(fp16_mrrs) - 1.0, 6)
    summary["fp16Spearman"] = round(spearman(cosine_fp32_for_fp16, cosine_fp16), 6)
    summary["fp16Top10Overlap"] = round(sum(fp16_overlaps) / len(fp16_overlaps), 6)
    summary["fp16ClassicTop5Unchanged"] = fp16_classic_ok
    summary["fp16ClassicDetail"] = fp16_classic_detail
    summary["fp16Lock"] = (
        summary["fp16DeltaNdcgAt10"] >= -0.010
        and summary["fp16DeltaRecallAt10"] >= -0.010
        and summary["fp16DeltaMrr"] >= -0.010
        and summary["fp16Spearman"] >= 0.990
        and summary["fp16Top10Overlap"] >= 0.90
        and summary["fp16ClassicTop5Unchanged"]
        and summary["fp16EncodeSeconds"] <= 3.0
    )
    if summary["int8Lock"]:
        summary["recommendedPrecision"] = "int8"
    elif summary["fp16Lock"]:
        summary["recommendedPrecision"] = "fp16"
    else:
        summary["recommendedPrecision"] = "fp32"
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
