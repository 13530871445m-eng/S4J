import math
import random

if __package__:
    from .release_model import calculate_release
    from .room_concentration import simulate_two_zone
else:
    from release_model import calculate_release
    from room_concentration import simulate_two_zone


def _percentile(values, fraction):
    ordered = sorted(values)
    if not ordered:
        return None
    position = (len(ordered) - 1) * fraction
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return ordered[lower]
    weight = position - lower
    return ordered[lower] * (1.0 - weight) + ordered[upper] * weight


def _rank(values):
    order = sorted(range(len(values)), key=lambda index: values[index])
    result = [0.0] * len(values)
    for rank, index in enumerate(order):
        result[index] = float(rank + 1)
    return result


def _correlation(first, second):
    first_mean = sum(first) / len(first)
    second_mean = sum(second) / len(second)
    numerator = sum((a - first_mean) * (b - second_mean) for a, b in zip(first, second))
    first_norm = math.sqrt(sum((a - first_mean) ** 2 for a in first))
    second_norm = math.sqrt(sum((b - second_mean) ** 2 for b in second))
    return 0.0 if first_norm == 0.0 or second_norm == 0.0 else numerator / (first_norm * second_norm)


def _physical_outcome(payload, values):
    target = payload.get('target')
    if target not in ('release', 'concentration'):
        return None
    merged = dict(payload.get('baseline') or {})
    merged.update(values)
    if target == 'release':
        return float(calculate_release(merged)['massFlowKgS'])
    return float(simulate_two_zone(merged)['roomPpm'][-1])


def run_uncertainty(payload, iterations=1000, seed=20260714):
    iterations = int(iterations)
    if iterations <= 0:
        raise ValueError('iterations must be positive')
    baseline = payload.get('baseline') or {}
    ranges = payload.get('ranges') or {}
    distributions = payload.get('distributions') or {}
    if not ranges:
        raise ValueError('ranges are required')
    rng = random.Random(seed)
    sampled = {name: [] for name in ranges}
    outcomes = []
    for _ in range(iterations):
        values = {}
        for name, limits in ranges.items():
            if not isinstance(limits, (list, tuple)) or len(limits) != 2:
                raise ValueError(f'invalid range for {name}')
            low, high = float(limits[0]), float(limits[1])
            if low > high:
                low, high = high, low
            distribution = distributions.get(name, 'uniform')
            if distribution not in ('uniform', 'triangular'):
                raise ValueError(f'undeclared distribution for {name}: {distribution}')
            if distribution == 'triangular':
                mode = float(payload.get('modes', {}).get(name, (low + high) / 2.0))
                value = rng.triangular(low, high, mode)
            else:
                value = rng.uniform(low, high)
            sampled[name].append(value)
            values[name] = value
        physical = _physical_outcome(payload, values)
        if physical is not None:
            outcomes.append(physical)
            continue
        normalized = []
        for name, value in values.items():
            base = float(baseline.get(name, 1.0))
            normalized.append(value / base if base else value)
        outcomes.append(sum(normalized) / len(normalized))
    ranked_outcomes = _rank(outcomes)
    sensitivity = []
    for name, values in sampled.items():
        sensitivity.append({'parameter': name, 'spearmanRho': _correlation(_rank(values), ranked_outcomes), 'sampleCount': iterations})
    sensitivity.sort(key=lambda item: abs(item['spearmanRho']), reverse=True)
    target = payload.get('target')
    if target == 'release':
        outcome_model = 'release-mass-flow'
        limitations = ['蒙特卡洛调用稳态孔口模型，只扰动声明的输入分布。']
    elif target == 'concentration':
        outcome_model = 'room-ppm'
        limitations = ['蒙特卡洛调用两区混合模型，只扰动声明的输入分布。']
    else:
        outcome_model = 'input-width'
        limitations = ['未指定 release 或 concentration，排序只反映参数区间相对基线的宽度。']
    return {
        'status': 'complete',
        'iterations': iterations,
        'seed': seed,
        'outcomeModel': outcome_model,
        'p5': _percentile(outcomes, 0.05),
        'p50': _percentile(outcomes, 0.50),
        'p95': _percentile(outcomes, 0.95),
        'sensitivityRanking': sensitivity,
        'limitations': limitations
    }

