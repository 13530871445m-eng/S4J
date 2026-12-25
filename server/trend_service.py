"""
时间序列趋势预测（v1.2 A8 + P0 预测步长/区间/非负截断纠偏）

策略变更:
  - 原: ARIMA(1,1,1) 阶数硬编码，且 fit_arima 忽略外部 steps 硬编码 3
  - 新: statsmodels AIC 网格搜索优先 + pmdarima try:import 兜底 + 样本<8 降级 SMA
        完整透传 steps，输出 80%/95% 预测区间，所有计数预测与区间边界执行非负截断 max(0.0, x)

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
import math
import sys
import warnings
import importlib.util
import itertools

REQUIRED = ["statsmodels", "pandas"]

Z_80 = 1.2815515655446004
Z_95 = 1.959963984540054

# v1.2（A7）：使用集中阈值配置
from algo_thresholds import get_threshold


def check_deps():
    return [m for m in REQUIRED if importlib.util.find_spec(m) is None]


def _clamp_non_negative(value):
    val = float(value)
    if not math.isfinite(val):
        return 0.0
    return max(0.0, val)


def _normalize_steps(steps):
    try:
        parsed = int(steps)
    except (TypeError, ValueError):
        parsed = 3
    return max(1, parsed)


def _sample_std(values):
    clean = [float(x) for x in values if math.isfinite(float(x))]
    if len(clean) < 2:
        return 0.0
    mean = sum(clean) / len(clean)
    variance = sum((x - mean) ** 2 for x in clean) / (len(clean) - 1)
    return math.sqrt(max(0.0, variance))


def _symmetric_intervals(point_forecast, sigma):
    ci_80 = []
    ci_95 = []
    for horizon, pred in enumerate(point_forecast, start=1):
        scale = sigma * math.sqrt(horizon)
        ci_80.append({
            "lower": _clamp_non_negative(pred - Z_80 * scale),
            "upper": _clamp_non_negative(pred + Z_80 * scale),
        })
        ci_95.append({
            "lower": _clamp_non_negative(pred - Z_95 * scale),
            "upper": _clamp_non_negative(pred + Z_95 * scale),
        })
    return {"80": ci_80, "95": ci_95}


def _extract_conf_int_pairs(conf_array):
    rows = conf_array.values.tolist() if hasattr(conf_array, "values") else list(conf_array)
    intervals = []
    for pair in rows:
        lo = _clamp_non_negative(pair[0])
        hi = _clamp_non_negative(pair[1])
        if hi < lo:
            lo, hi = hi, lo
        intervals.append({"lower": lo, "upper": hi})
    return intervals


def simple_moving_average_forecast(counts, steps=3):
    """简单移动平均预测（样本 < trend 阈值时的降级方案）

    用最近 3 期（不足时用全部）的均值作为未来 steps 期的非负预测。
    """
    steps = _normalize_steps(steps)
    window = counts[-3:] if len(counts) >= 3 else counts[:]
    if not window:
        return [0.0] * steps
    avg = _clamp_non_negative(sum(float(x) for x in window) / len(window))
    return [avg] * steps


def _grid_search_arima(s, counts, d, steps):
    from statsmodels.tsa.arima.model import ARIMA

    best_aic = float("inf")
    best_order = (1, d, 1)
    best_model = None
    for p, q in itertools.product(range(4), range(4)):
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                m = ARIMA(s, order=(p, d, q)).fit()
            if math.isfinite(float(m.aic)) and m.aic < best_aic:
                best_aic = float(m.aic)
                best_order = (p, d, q)
                best_model = m
        except Exception:
            continue

    if best_model is None:
        sma_fc = simple_moving_average_forecast(counts, steps=steps)
        return {
            "method": "sma_fallback",
            "order": None,
            "forecast": sma_fc,
            "confidence_intervals": _symmetric_intervals(sma_fc, _sample_std(counts)),
            "aic": None,
        }

    fc = best_model.get_forecast(steps=steps)
    forecast = [_clamp_non_negative(x) for x in fc.predicted_mean.tolist()]
    ci_80 = _extract_conf_int_pairs(fc.conf_int(alpha=0.20))
    ci_95 = _extract_conf_int_pairs(fc.conf_int(alpha=0.05))
    return {
        "method": "arima_grid_search",
        "order": list(best_order),
        "forecast": forecast,
        "confidence_intervals": {"80": ci_80, "95": ci_95},
        "aic": float(best_aic),
    }


def fit_arima(s, steps=3):
    """ARIMA 自动定阶：pmdarima 优先，降级到 statsmodels AIC 网格搜索

    返回 dict 含: method, order, forecast, confidence_intervals, aic, adf_pvalue, steps, note
    """
    from statsmodels.tsa.stattools import adfuller

    steps = _normalize_steps(steps)
    counts = [float(x) for x in s.tolist()]
    trend_threshold = get_threshold("trend")  # 默认 8

    # 样本量 < trend 阈值时降级为 SMA
    if len(counts) < trend_threshold:
        sma_fc = simple_moving_average_forecast(counts, steps=steps)
        return {
            "method": "sma_fallback",
            "order": None,
            "forecast": sma_fc,
            "confidence_intervals": _symmetric_intervals(sma_fc, _sample_std(counts)),
            "aic": None,
            "adf_pvalue": None,
            "steps": steps,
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
        order = list(model.order) if model.order else None
        raw_fc, raw_ci95 = model.predict(n_periods=steps, return_conf_int=True, alpha=0.05)
        _, raw_ci80 = model.predict(n_periods=steps, return_conf_int=True, alpha=0.20)
        forecast = [_clamp_non_negative(x) for x in raw_fc.tolist()]
        confidence_intervals = {
            "80": _extract_conf_int_pairs(raw_ci80),
            "95": _extract_conf_int_pairs(raw_ci95),
        }
        aic = float(model.aic())
        method = "arima_auto"
    except Exception:
        grid = _grid_search_arima(s, counts, d, steps)
        method = grid["method"]
        order = grid["order"]
        forecast = grid["forecast"]
        confidence_intervals = grid["confidence_intervals"]
        aic = grid["aic"]

    return {
        "method": method,
        "order": order,
        "forecast": forecast,
        "confidence_intervals": confidence_intervals,
        "aic": aic,
        "adf_pvalue": adf_pvalue,
        "steps": steps,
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
    steps = _normalize_steps(req.get("steps", 3))
    trend_threshold = get_threshold("trend")
    if len(years) < trend_threshold or len(counts) < trend_threshold:
        sma_fc = simple_moving_average_forecast(counts, steps=steps)
        sma_ci = _symmetric_intervals(sma_fc, _sample_std(counts))
        return {
            "status": "degraded",
            "degraded": True,
            "input_count": len(counts),
            "steps": steps,
            "trend_method": "sma_fallback",
            "note": f"样本量 {len(counts)} <{trend_threshold}，降级为简单移动平均",
            "sma": sma_fc,
            "holt_winters": [],
            "arima": [],
            "confidence_intervals": sma_ci,
        }

    series = pd.Series(counts, index=pd.PeriodIndex(years, freq="Y"))
    out = {"status": "ok", "input_count": len(counts), "steps": steps}
    try:
        hw_model = ExponentialSmoothing(series, trend="add", seasonal=None).fit(optimized=True)
        hw_forecast = [_clamp_non_negative(x) for x in hw_model.forecast(steps=steps).tolist()]
        hw_resid = hw_model.resid.tolist() if hasattr(hw_model, "resid") else []
        out["holt_winters"] = hw_forecast
        out["holt_confidence_intervals"] = _symmetric_intervals(hw_forecast, _sample_std(hw_resid))
        out["aic_holt"] = float(hw_model.aic)
    except Exception as error:
        out["holt_winters"] = []
        out["holt_error"] = str(error)

    try:
        arima_result = fit_arima(series, steps=steps)
        method = arima_result.get("method")
        forecast = arima_result["forecast"]
        arima_ci = arima_result.get("confidence_intervals")
        if method == "sma_fallback":
            out["status"] = "degraded"
            out["degraded"] = True
            out["sma"] = forecast
            out["arima"] = []
        else:
            out["arima"] = forecast
        if arima_ci is not None:
            out["arima_confidence_intervals"] = arima_ci
            out["confidence_intervals"] = arima_ci
        elif "holt_confidence_intervals" in out:
            out["confidence_intervals"] = out["holt_confidence_intervals"]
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
        if "holt_confidence_intervals" in out:
            out["confidence_intervals"] = out["holt_confidence_intervals"]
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
