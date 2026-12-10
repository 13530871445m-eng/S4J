"""检查 S4J 算法的 Python 依赖是否就绪。"""
import importlib.util
import sys

REQUIRED = {
    'pgmpy': 'P5-P8, T5 (真贝叶斯网络 + 反事实)',
    'statsmodels': 'T8 (Holt-Winters / ARIMA)',
    'sentence_transformers': 'T4 (语义相似 Sentence-BERT)',
    'torch_geometric': 'GNN (existing)',
    'pyswarm': 'GNN-PSO (existing)',
    'pypdf': 'PDF事故报告文本提取',
    'pdfplumber': 'PDF事故报告文本提取 fallback',
}


def main():
    missing = [(m, usage) for m, usage in REQUIRED.items()
               if importlib.util.find_spec(m) is None]
    if missing:
        print(f"[WARN] 缺少 {len(missing)} 个依赖:")
        for m, usage in missing:
            print(f"  - {m}: {usage}")
        print("\n功能将自动降级为 JS 启发式 fallback。")
        return 0
    print("[OK] 所有 Python 依赖就绪")
    return 0


if __name__ == '__main__':
    sys.exit(main())
