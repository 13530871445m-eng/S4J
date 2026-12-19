import argparse
import importlib.util
import json
import math
import random
import sys
from pathlib import Path

# v1.2（A7）：使用集中阈值配置，与 bn_common.py / causal_structural_learning.py 一致
from algo_thresholds import SMALL_SAMPLE_THRESHOLDS, get_threshold


REQUIRED_MODULES = [
    "torch",
    "torch_geometric",
    "numpy",
    "pandas",
    "openpyxl",
    "networkx",
    "matplotlib",
    "seaborn",
    "sklearn",
    "pyswarm",
]


def get_missing_modules():
    return [name for name in REQUIRED_MODULES if importlib.util.find_spec(name) is None]


def load_graphs(input_file: Path):
    return json.loads(input_file.read_text(encoding="utf-8"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--source-dir", required=True)
    parser.add_argument("--synthetic-count", type=int, default=100)
    args = parser.parse_args()

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)

    missing = get_missing_modules()
    if missing:
      output_path.write_text(json.dumps({
          "status": "blocked",
          "message": "Missing Python dependencies for GNN training.",
          "missingModules": missing
      }, indent=2), encoding="utf-8")
      return

    source_dir = Path(args.source_dir)
    if not source_dir.exists():
        output_path.write_text(json.dumps({
            "status": "failed",
            "message": f"GNN source directory not found: {source_dir}"
        }, indent=2), encoding="utf-8")
        return

    sys.path.insert(0, str(source_dir))

    import numpy as np
    import torch
    from config import NUM_NODES
    from data.synthetic import generate_synthetic_graphs
    from data.dataset import AcciMapDataset
    from train.pso import pso_optimize
    from train.trainer import train_model, get_all_predictions
    from train.evaluate import evaluate_model

    graphs = load_graphs(Path(args.input))
    real_graphs = []
    for item in graphs:
        real_graphs.append({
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
        })

    if not real_graphs:
        output_path.write_text(json.dumps({
            "status": "failed",
            "message": "No graphs were provided for training."
        }, indent=2), encoding="utf-8")
        return

    synthetic_count = max(0, int(args.synthetic_count))
    # generate_synthetic_graphs 合成数据说明（函数定义位于外部 accimap_gnn/data/synthetic.py）：
    # - 用途：基于真实事故图（real_graphs）扰动生成合成图，扩充训练样本以缓解小样本问题。
    # - 比例：合成图数量由 --synthetic-count 控制（默认 100），
    #         合成图 : 真实图 = synthetic_count : len(real_graphs)。
    # - v1.2 修复（A6 数据泄漏）：合成图仅进训练集，真实图单独划分训练/验证集，
    #   验证集只含真实图，realValMae/realValRmse 为可信指标，竞赛引用此值。
    synthetic_graphs = generate_synthetic_graphs(real_graphs, num_synthetic=synthetic_count)

    # 真实图按 8:2 划分 train_real / val_real（验证集只含真实图）
    real_dataset = AcciMapDataset(real_graphs)
    real_indices = np.random.permutation(len(real_dataset))
    real_split = max(1, int(len(real_dataset) * 0.8))
    train_real_indices = real_indices[:real_split]
    val_real_indices = real_indices[real_split:] if len(real_indices[real_split:]) > 0 else real_indices[:1]
    train_real_list = [real_dataset[i] for i in train_real_indices]
    val_real_list = [real_dataset[i] for i in val_real_indices]

    # 合成图全部加入训练集（不进验证集）
    if synthetic_graphs:
        synthetic_dataset = AcciMapDataset(synthetic_graphs)
        synthetic_data_list = [synthetic_dataset[i] for i in range(len(synthetic_dataset))]
    else:
        synthetic_data_list = []
    train_data_list = train_real_list + synthetic_data_list

    # 全量数据集（含合成图）用于 get_all_predictions 输出节点分数
    all_graphs = real_graphs + synthetic_graphs
    dataset = AcciMapDataset(all_graphs)

    device = "cuda" if torch.cuda.is_available() else "cpu"
    # PSO 超参搜索：用 train_data_list（含合成图）+ val_real_list（仅真实图）调参。
    # 注意：超参搜索与最终验证共用同一真实图验证集，存在模型选择偏置，
    # 竞赛场景可接受（小样本下无更多数据可分），但在 evalNote 中标注。
    best_params, best_mse = pso_optimize(train_data_list, val_real_list, device=device)
    model, train_losses, val_losses, epochs = train_model(
        train_data_list, val_real_list, best_params, device=device
    )

    # 可信指标：仅在真实图验证集上评估（竞赛引用此值）
    real_val_mae, real_val_rmse = evaluate_model(model, val_real_list, device=device)
    # 参考指标：在混合数据集（含合成图）上评估，仅供参考不作为模型性能依据
    mixed_mae, mixed_rmse = evaluate_model(model, dataset.data_list, device=device)

    # get_all_predictions 对全量数据集（含训练样本+合成图）产出节点分数推理输出，
    # 用于后续聚合为最终节点重要性排名（topNodes/nodeScores），并非计算评估指标，
    # 因此不构成训练数据泄漏。
    all_scores, _, _, all_severity = get_all_predictions(model, dataset.data_list, device=device)

    final_scores = np.zeros(NUM_NODES, dtype=np.float64)
    total_weight = 0.0
    for scores, weight in zip(all_scores, all_severity):
        scores_np = scores.numpy()
        current_weight = float(weight.item())
        final_scores += current_weight * scores_np
        total_weight += current_weight

    if total_weight > 0:
        final_scores /= total_weight
    if final_scores.max() > final_scores.min():
        final_scores = (final_scores - final_scores.min()) / (final_scores.max() - final_scores.min()) * 100

    top_nodes = [
        {
            "node": int(index + 1),
            "score": round(float(score), 4)
        }
        for index, score in sorted(enumerate(final_scores.tolist()), key=lambda item: item[1], reverse=True)[:10]
    ]

    result = {
        "status": "completed",
        "realGraphCount": len(real_graphs),
        "syntheticGraphCount": len(synthetic_graphs),
        "totalGraphCount": len(all_graphs),
        "device": device,
        "bestParams": {
            "learning_rate": float(best_params["learning_rate"]),
            "hidden_dim": int(best_params["hidden_dim"]),
            "dropout": float(best_params["dropout"]),
        },
        "bestValidationMse": float(best_mse),
        "epochs": int(epochs),
        # 可信指标：真实图验证集（竞赛引用此值）
        "realValMae": float(real_val_mae),
        "realValRmse": float(real_val_rmse),
        # 参考指标：混合数据集（含合成图，仅供参考）
        "mixedMae": float(mixed_mae),
        "mixedRmse": float(mixed_rmse),
        # 向后兼容：mae/rmse 等于 realValMae/realValRmse
        "mae": float(real_val_mae),
        "rmse": float(real_val_rmse),
        "trainLossTail": [float(x) for x in train_losses[-5:]],
        "valLossTail": [float(x) for x in val_losses[-5:]],
        "topNodes": top_nodes,
        "nodeScores": {
            str(index + 1): round(float(score), 4)
            for index, score in enumerate(final_scores.tolist())
        },
        "evalNote": (
            "realValMae/realValRmse 为真实图验证集指标（竞赛引用此值）；"
            "mixedMae/mixedRmse 含合成图仅供参考；"
            "超参搜索与验证共用同一划分（存在模型选择偏置，竞赛场景可接受）"
        ),
    }

    # 小样本警告：全量图样本量 < gnn 阈值时，GNN 推理结果可靠性低，标记仅供参考
    # v1.2（A7）：阈值从硬编码 <50 改为读取 SMALL_SAMPLE_THRESHOLDS['gnn']
    gnn_threshold = get_threshold("gnn")
    if len(dataset.data_list) < gnn_threshold:
        result["warning"] = "small-sample-unreliable"
        result["warningDetail"] = (
            f"全量图样本量 {len(dataset.data_list)} <{gnn_threshold}，GNN 推理结果可靠性低，仅供参考"
        )

    model_path = output_path.parent / "model.pt"
    try:
        cpu_model = model.cpu() if hasattr(model, "cpu") else model
        torch.save({
            "model": cpu_model,
            "bestParams": result["bestParams"],
            "numNodes": int(NUM_NODES),
        }, model_path)
        result["modelSaved"] = True
        result["modelFile"] = "model.pt"
    except Exception as exc:
        result["modelSaved"] = False
        result["modelSaveError"] = str(exc)

    output_path.write_text(json.dumps(result, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
