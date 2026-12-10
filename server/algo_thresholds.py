"""
S4J 算法小样本阈值中央配置（v1.2 A7 新增）

各算法对"小样本"的判定标准原本散落在各文件，导致 UI 上"结果仅供参考"
提示缺乏可比性。本模块集中定义，与 shared/config/algorithmConfig.js 的
SMALL_SAMPLE_THRESHOLDS 保持同步（Python 端镜像）。

阈值依据:
  - gnn: 50  (PyTorch Geometric 经验值，<50 节点图样本无法稳定训练)
  - bn:  200 (pgmpy HillClimbSearch+BicScore 在 <200 样本时结构不稳定)
  - scm: 200 (causal-learn PC/GES 在 <200 样本时统计功效弱)
  - trend: 8 (ARIMA 需要至少 8 点才能做 ADF 检验+网格定阶)
  - lopa: 30 (LOPA 频率估计需要至少 30 个事件样本)
"""

SMALL_SAMPLE_THRESHOLDS = {
    "gnn": 50,
    "bn": 200,
    "scm": 200,
    "trend": 8,
    "lopa": 30,
}


def is_small_sample(algo_key, sample_count):
    """判断给定算法的样本数是否落入小样本区间。"""
    threshold = SMALL_SAMPLE_THRESHOLDS.get(algo_key)
    if threshold is None:
        raise ValueError(f"Unknown algo_key: {algo_key}")
    return sample_count < threshold


def get_threshold(algo_key):
    """获取指定算法的小样本阈值。"""
    return SMALL_SAMPLE_THRESHOLDS.get(algo_key)
