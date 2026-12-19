import argparse
import json
import sys
from pathlib import Path


def write_result(path: Path, payload: dict):
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def cosine(left, right):
    dot = 0.0
    left_norm = 0.0
    right_norm = 0.0
    for a, b in zip(left, right):
        dot += a * b
        left_norm += a * a
        right_norm += b * b
    if left_norm <= 0 or right_norm <= 0:
        return 0.0
    return dot / ((left_norm ** 0.5) * (right_norm ** 0.5))


def graph_from_payload(item, np):
    return {
        "accident_id": item.get("accident_id", ""),
        "accident_name": item.get("accident_name", ""),
        "accident_date": item.get("accident_date", ""),
        "adj_matrix": np.array(item.get("adj_matrix", []), dtype=np.float32),
        "active_nodes": item.get("active_nodes", []),
        "node_mapping": item.get("node_mapping", {}),
        "edges": [tuple(edge) for edge in item.get("edges", [])],
        "severity": {
            "deaths": item.get("severity", {}).get("deaths", 0),
            "economic_loss": item.get("severity", {}).get("economic_loss", 0),
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--source-dir", required=True)
    parser.add_argument("--model", required=True)
    args = parser.parse_args()

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    source_dir = Path(args.source_dir)
    model_path = Path(args.model)

    if not source_dir.exists():
        write_result(output_path, {"status": "unavailable", "message": f"GNN source directory not found: {source_dir}"})
        return
    if not model_path.exists():
        write_result(output_path, {"status": "unavailable", "message": f"Trained GNN model not found: {model_path}"})
        return

    sys.path.insert(0, str(source_dir))
    try:
        import numpy as np
        import torch
        from data.dataset import AcciMapDataset
        from train.trainer import get_all_predictions
    except Exception as exc:
        write_result(output_path, {"status": "unavailable", "message": f"GNN inference runtime is incomplete: {exc}"})
        return

    payload = json.loads(Path(args.input).read_text(encoding="utf-8"))
    query = graph_from_payload(payload.get("queryGraph") or {}, np)
    graphs = [graph_from_payload(item, np) for item in payload.get("graphs") or []]
    if not query.get("accident_id"):
        write_result(output_path, {"status": "failed", "message": "Query graph is missing accident_id."})
        return

    device = "cuda" if torch.cuda.is_available() else "cpu"
    try:
        checkpoint = torch.load(model_path, map_location=device, weights_only=False)
        model = checkpoint["model"] if isinstance(checkpoint, dict) and "model" in checkpoint else checkpoint
        if hasattr(model, "to"):
            model = model.to(device)
        if hasattr(model, "eval"):
            model.eval()
    except Exception as exc:
        write_result(output_path, {"status": "failed", "message": f"Unable to load trained GNN model: {exc}"})
        return

    dataset = AcciMapDataset([query, *graphs])
    scores, _, _, _ = get_all_predictions(model, dataset.data_list, device=device)
    vectors = [score.detach().cpu().numpy().astype(float).tolist() for score in scores]
    query_vector = vectors[0]
    ranked = []
    for graph, vector in zip(graphs, vectors[1:]):
        if str(graph.get("accident_id")) == str(query.get("accident_id")):
            continue
        ranked.append({
            "id": graph.get("accident_id"),
            "name": graph.get("accident_name"),
            "score": round(float(cosine(query_vector, vector)), 6),
            "scoreKind": "gnn-node-score-cosine"
        })
    ranked.sort(key=lambda item: item["score"], reverse=True)
    limit = max(1, int(payload.get("limit") or 5))

    write_result(output_path, {
        "status": "ok",
        "method": "gnn-node-score-cosine",
        "device": device,
        "queryNodeScores": {
            str(index + 1): round(float(value), 6)
            for index, value in enumerate(query_vector)
        },
        "topMatches": ranked[:limit],
        "limitations": [
            "当前结果来自本机已保存的 GNN 模型对节点分数向量的余弦比较。",
            "该推理仍属研究状态，未完成冻结验证，不能当作已发布的现场模型。"
        ]
    })


if __name__ == "__main__":
    main()
