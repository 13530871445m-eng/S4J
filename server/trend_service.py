"""
时间序列趋势预测（v1.2 A8 修订）

策略变更:
  - 原: ARIMA(1,1,1) 阶数硬编码，3 点即做 ARIMA
  - 新: statsmodels AIC 网格搜索优先 + pmdarima try:import 兜底 + 样本<8 降级 SMA
        输出含 trend_method + arima_order + adf_pvalue

依赖:
  - statsmodels (必需): ExponentialSmoothing + ARIMA + adfuller
  - pandas (必需): PeriodIndex 序列
  - pmdarima (可选): auto_arima 自动定阶加速，失败时降级到 statsmodels 网格搜索

参考:
  - Hyndman & Athanasopoulos (2018) Forecasting: Principles and Practice — Holt-Winters
  - Box & Jenkins (1970) Time Series Analysis: Forecasting and Control — ARIMA 定阶方法论
  - Said & Dickey (1984) adfuller ADF 检验
"""
import json
import sys
import importlib.util
import itertools

REQUIRED = ["statsmodels", "pandas"]

# v1.2（A7）：使用集中阈值配置
from algo_thresholds import get_threshold


def check_deps():
    return [m for m in REQUIRED if importlib.util.find_spec(m) is None]


def simple_moving_average_forecast(counts, steps=3):
    """简单移动平均预测（样本 < trend 阈值时的降级方案）

    用最近 3 期（不足时用全部）的均值作为未来 steps 期的预测。
    """
    window = counts[-3:] if len(counts) >= 3 else counts[:]
    if not window:
        return [0.0] * steps
    avg = sum(window) / len(window)
    return [float(avg)] * steps


def fit_arima(s):
    """ARIMA 自动定阶：pmdarima 优先，降级到 statsmodels AIC 网格搜索

    返回 dict 含: method, order, forecast, aic, adf_pvalue
    """
    from statsmodels.tsa.arima.model import ARIMA
    from statsmodels.tsa.stattools import adfuller

    counts = [float(x) for x in s.tolist()]
    trend_threshold = get_threshold("trend")  # 默认 8

    # 样本量 < trend 阈值时降级为 SMA
    if len(counts) < trend_threshold:
        return {
            "method": "sma_fallback",
            "order": None,
            "forecast": simple_moving_average_forecast(counts, steps=3),
            "note": f"样本量 {len(counts)} <{trend_threshold}，降级为简单移动平均",
        }

    # ADF 平稳性检验
    try:
        adf_result = adfuller(counts, autolag="AIC")
        adf_pvalue = float(adf_result[1])
        is_stationary = adf_pvalue < 0.05
    except Exception:
        adf_pvalue = None
        is_stationary = False
    d = 0 if is_stationary else 1

    # 优先 pmdarima，降级到 statsmodels 网格搜索
    try:
        from pmdarima import auto_arima
        model = auto_arima(
            counts,
            seasonal=False,
            d=d,
            information_criterion="aic",
            error_action="ignore",
            suppress_warnings=True,
            stepwise=True,
        )
        order = model.order
        forecast = [float(x) for x in model.predict(n_periods=3).tolist()]
        aic = float(model.aic())
        method = "arima_auto"
    except ImportError:
        # pmdarima 不可用：statsmodels AIC 网格搜索
        best_aic = float("inf")
        best_order = (1, d, 1)
        best_model = None
        for p, q in itertools.product(range(4), range(4)):
            try:
                m = ARIMA(s, order=(p, d, q)).fit()
                if m.aic < best_aic:
                    best_aic = m.aic
                    best_order = (p, d, q)
                    best_model = m
            except Exception:
                continue
        order = best_order
        forecast = (
            [float(x) for x in best_model.forecast(steps=3).tolist()]
            if best_model
            else simple_moving_average_forecast(counts, steps=3)
        )
        aic = float(best_aic) if best_model else None
        method = "arima_grid_search" if best_model is not None else "sma_fallback"
    except Exception as e:
        # auto_arima 失败：降级到网格搜索
        best_aic = float("inf")
        best_order = (1, d, 1)
        best_model = None
        for p, q in itertools.product(range(4), range(4)):
            try:
                m = ARIMA(s, order=(p, d, q)).fit()
                if m.aic < best_aic:
                    best_aic = m.aic
                    best_order = (p, d, q)
                    best_model = m
            except Exception:
                continue
        order = best_order
        forecast = (
            [float(x) for x in best_model.forecast(steps=3).tolist()]
            if best_model
            else simple_moving_average_forecast(counts, steps=3)
        )
        aic = float(best_aic) if best_model else None
        method = "arima_grid_search" if best_model is not None else "sma_fallback"
        # 记录 auto_arima 异常原因
        # 不抛出，仅通过 method 区分

    return {
        "method": method,
        "order": list(order) if order else None,
        "forecast": forecast,
        "aic": aic,
        "adf_pvalue": adf_pvalue,
        "note": "ARIMA 网格搜索没有可用模型，预测已降级为移动平均。" if method == "sma_fallback" else None,
    }


def forecast_request(req):
    miss = check_deps()
    if miss:
        return {"status": "missing", "modules": miss}

    import pandas as pd
    from statsmodels.tsa.holtwinters import ExponentialSmoothing

    years = req.get("years", [])
    counts = req.get("counts", [])
    steps = int(req.get("steps", 3))
    trend_threshold = get_threshold("trend")
    if len(years) < trend_threshold or len(counts) < trend_threshold:
        return {
            "status": "degraded",
            "degraded": True,
            "input_count": len(counts),
            "trend_method": "sma_fallback",
            "note": f"样本量 {len(counts)} <{trend_threshold}，降级为简单移动平均",
            "sma": simple_moving_average_forecast(counts, steps=steps),
            "holt_winters": [],
            "arima": [],
        }

    series = pd.Series(counts, index=pd.PeriodIndex(years, freq="Y"))
    out = {"status": "ok", "input_count": len(counts)}
    try:
        hw_model = ExponentialSmoothing(series, trend="add", seasonal=None).fit(optimized=True)
        out["holt_winters"] = [float(x) for x in hw_model.forecast(steps=steps).tolist()]
        out["aic_holt"] = float(hw_model.aic)
    except Exception as error:
        out["holt_winters"] = []
        out["holt_error"] = str(error)

    try:
        arima_result = fit_arima(series)
        method = arima_result.get("method")
        forecast = arima_result["forecast"]
        if method == "sma_fallback":
            out["status"] = "degraded"
            out["degraded"] = True
            out["sma"] = forecast
            out["arima"] = []
        else:
            out["arima"] = forecast
        if arima_result.get("aic") is not None:
            out["aic_arima"] = arima_result["aic"]
        out["arima_order"] = arima_result["order"]
        out["trend_method"] = method
        if arima_result.get("adf_pvalue") is not None:
            out["adf_pvalue"] = arima_result["adf_pvalue"]
        if arima_result.get("note"):
            out["note"] = arima_result["note"]
    except Exception as error:
        out["arima"] = []
        out["arima_error"] = str(error)
        out["trend_method"] = "arima_failed"
        out["arima_order"] = None
        out["status"] = "degraded"
        out["degraded"] = True
    return out


def main():
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            result = forecast_request(json.loads(line))
        except Exception as error:
            result = {"status": "error", "message": str(error)}
        print(json.dumps(result, ensure_ascii=False))
        sys.stdout.flush()


if __name__ == "__main__":
    main()
