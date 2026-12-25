import argparse
import importlib.util
import json
import random
import sys
from pathlib import Path

# v1.2（A7）：使用集中阈值配置，与 bn_common.py / causal_structural_learning.py 一致
from algo_thresholds import SMALL_SAMPLE_THRESHOLDS, get_threshold

DEFAULT_SEED = 20260714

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


def seed_everything(seed: int = DEFAULT_SEED, np_module=None, torch_module=None):
    """固定 Python / NumPy / PyTorch 随机种子以保证划分与训练可复现。"""
    seed = int(seed)
    random.seed(seed)
    if np_module is not None:
        np_module.random.seed(seed)
    if torch_module is not None:
        torch_module.manual_seed(seed)
        if hasattr(torch_module, "cuda") and torch_module.cuda.is_available():
            torch_module.cuda.manual_seed_all(seed)
    return seed


def split_real_graphs_and_augment(
    real_graphs,
    synthetic_count: int,
    generate_fn,
    seed: int = DEFAULT_SEED,
    train_ratio: float = 0.8,
):
    """
    先以固定随机种子按 8:2 划分 train_real / val_real，
    再仅在 train_real 上调用合成图生成函数，彻底消除验证集泄漏。
    """
    real_list = list(real_graphs or [])
    n = len(real_list)
    if n == 0:
        raise ValueError("real_graphs must not be empty")

    seed = int(seed)
    rng = random.Random(seed)
    indices = list(range(n))
    rng.shuffle(indices)

    if n == 1:
        train_real_indices = [0]
        val_real_indices = [0]
        split_overlap = True
    else:
        split_point = max(1, min(n - 1, int(n * float(train_ratio))))
        train_real_indices = indices[:split_point]
        val_real_indices = indices[split_point:]
        split_overlap = False

    train_real_graphs = [real_list[i] for i in train_real_indices]
    val_real_graphs = [real_list[i] for i in val_real_indices]

    synthetic_count = max(0, int(synthetic_count))
    if synthetic_count > 0 and train_real_graphs:
        synthetic_graphs = list(generate_fn(train_real_graphs, num_synthetic=synthetic_count))
    else:
        synthetic_graphs = []

    train_graphs = train_real_graphs + synthetic_graphs
    all_graphs = train_real_graphs + val_real_graphs + synthetic_graphs
    return {
        "seed": seed,
        "train_real_indices": train_real_indices,
        "val_real_indices": val_real_indices,
        "train_real_graphs": train_real_graphs,
        "val_real_graphs": val_real_graphs,
        "synthetic_graphs": synthetic_graphs,
        "train_graphs": train_graphs,
        "all_graphs": all_graphs,
        "split_overlap": split_overlap,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--source-dir", required=True)
    parser.add_argument("--synthetic-count", type=int, default=100)
    parser.add_argument("--seed", type=int, default=DEFAULT_SEED)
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

    seed = seed_everything(args.seed, np_module=np, torch_module=torch)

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
    # P0 防泄漏修复：先以固定随机种子按 8:2 划分 train_real / val_real，
    # 仅在 train_real 上调用 generate_synthetic_graphs，杜绝验证集图扰动副本进入训练集。
    split_bundle = split_real_graphs_and_augment(
        real_graphs,
        synthetic_count=synthetic_count,
        generate_fn=generate_synthetic_graphs,
        seed=seed,
        train_ratio=0.8,
    )
    train_real_graphs = split_bundle["train_real_graphs"]
    val_real_graphs = split_bundle["val_real_graphs"]
    synthetic_graphs = split_bundle["synthetic_graphs"]
    all_graphs = split_bundle["all_graphs"]

    train_real_dataset = AcciMapDataset(train_real_graphs)
    val_real_dataset = AcciMapDataset(val_real_graphs)
    train_real_list = [train_real_dataset[i] for i in range(len(train_real_dataset))]
    val_real_list = [val_real_dataset[i] for i in range(len(val_real_dataset))]

    if synthetic_graphs:
        synthetic_dataset = AcciMapDataset(synthetic_graphs)
        synthetic_data_list = [synthetic_dataset[i] for i in range(len(synthetic_dataset))]
    else:
        synthetic_data_list = []
    train_data_list = train_real_list + synthetic_data_list

    # 全量数据集（含合成图）仅用于 get_all_predictions 输出节点重要性推理排名，不参与验证指标计算
    dataset = AcciMapDataset(all_graphs)

    device = "cuda" if torch.cuda.is_available() else "cpu"
    best_params, best_mse = pso_optimize(train_data_list, val_real_list, device=device)
    model, train_losses, val_losses, epochs = train_model(
        train_data_list, val_real_list, best_params, device=device
    )

    # 可信指标：仅在未参与合成图生成的真实图验证集 val_real 上评估
    real_val_mae, real_val_rmse = evaluate_model(model, val_real_list, device=device)
    # 参考指标：混合数据集（含训练与合成图，仅供参考）
    mixed_mae, mixed_rmse = evaluate_model(model, dataset.data_list, device=device)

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

    limitations = [
        "GNN 模块为可选研究对照插件（optional-research-plugin），结果仅供研究探索，不代表生产或冻结验证结论。",
        "合成图仅基于 train_real 划分生成，已隔离 val_real 防止数据泄漏。",
        "超参搜索（PSO）与最终评估共用同一 val_real 划分，小样本条件下存在模型选择偏置。",
    ]
    if split_bundle["split_overlap"]:
        limitations.append("真实图样本仅 1 条，train_real 与 val_real 重叠，验证指标无统计意义。")

    gnn_threshold = get_threshold("gnn")
    result = {
        "status": "completed",
        "releaseStatus": "optional-research-plugin",
        "seed": seed,
        "realGraphCount": len(real_graphs),
        "trainRealGraphCount": len(train_real_graphs),
        "valRealGraphCount": len(val_real_graphs),
        "syntheticGraphCount": len(synthetic_graphs),
        "syntheticSourceSplit": "train_real_only",
        "splitOverlap": bool(split_bundle["split_overlap"]),
        "totalGraphCount": len(all_graphs),
        "device": device,
        "bestParams": {
            "learning_rate": float(best_params["learning_rate"]),
            "hidden_dim": int(best_params["hidden_dim"]),
            "dropout": float(best_params["dropout"]),
        },
        "bestValidationMse": float(best_mse),
        "epochs": int(epochs),
        "realValMae": float(real_val_mae),
        "realValRmse": float(real_val_rmse),
        "mixedMae": float(mixed_mae),
        "mixedRmse": float(mixed_rmse),
        "mae": float(real_val_mae),
        "rmse": float(real_val_rmse),
        "trainLossTail": [float(x) for x in train_losses[-5:]],
        "valLossTail": [float(x) for x in val_losses[-5:]],
        "topNodes": top_nodes,
        "nodeScores": {
            str(index + 1): round(float(score), 4)
            for index, score in enumerate(final_scores.tolist())
        },
        "limitations": limitations,
        "evalNote": (
            "已固定随机种子先按 8:2 划分 train_real/val_real 且仅在 train_real 上生成合成图；"
            "realValMae/realValRmse 为严格隔离的真实图验证集指标；"
            "mixedMae/mixedRmse 含合成图仅供参考；"
            "超参搜索与验证共用同一划分（存在小样本模型选择偏置，属可选研究对照态）。"
        ),
    }

    if len(real_graphs) < gnn_threshold:
        result["warning"] = "small-sample-unreliable"
        result["warningDetail"] = (
            f"真实图样本量 {len(real_graphs)} <{gnn_threshold}，GNN 推理结果存在小样本偏置，仅供参考"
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
