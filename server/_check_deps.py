"""检查 S4J 算法的 Python 依赖是否就绪。"""
import importlib.util
import sys

REQUIRED = {
    'pgmpy': '贝叶斯网络与截断因子化干预',
    'statsmodels': 'Holt-Winters / ARIMA',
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
