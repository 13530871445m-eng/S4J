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


def _lhs_samples(ranges, iterations, seed):
    try:
        from scipy.stats.qmc import LatinHypercube
    except ImportError as error:
        raise ValueError('sensitivity v2 requires scipy LatinHypercube') from error
    names = list(ranges)
    sampler = LatinHypercube(d=len(names), seed=int(seed))
    unit = sampler.random(n=int(iterations))
    rows = []
    for sample in unit:
        values = {}
        for index, name in enumerate(names):
            low, high = float(ranges[name][0]), float(ranges[name][1])
            if low > high:
                low, high = high, low
            values[name] = low + float(sample[index]) * (high - low)
        rows.append(values)
    return names, rows


def _evaluate_rows(payload, rows):
    outcomes = []
    for values in rows:
        physical = _physical_outcome(payload, values)
        if physical is not None:
            outcomes.append(physical)
            continue
        baseline = payload.get('baseline') or {}
        normalized = []
        for name, value in values.items():
            base = float(baseline.get(name, 1.0))
            normalized.append(value / base if base else value)
        outcomes.append(sum(normalized) / max(len(normalized), 1))
    return outcomes


def _sobol_indices(payload, names, ranges, iterations, seed):
    try:
        import numpy as np
        from scipy.stats.qmc import Sobol
    except ImportError as error:
        raise ValueError('sensitivity v2 requires numpy and scipy Sobol') from error
    dim = len(names)
    sampler = Sobol(d=dim * 2, scramble=True, seed=int(seed))
    # Sobol balance improves on powers of two; round the capped draw count down to 2^m.
    capped = max(int(iterations), 8)
    capped = min(capped, 64)
    draws = 2 ** int(math.floor(math.log2(capped)))
    draws = max(draws, 8)
    sample = sampler.random(n=draws)
    matrix_a = sample[:, :dim]
    matrix_b = sample[:, dim:]

    def scale(matrix):
        rows = []
        for sample_row in matrix:
            values = {}
            for index, name in enumerate(names):
                low, high = float(ranges[name][0]), float(ranges[name][1])
                if low > high:
                    low, high = high, low
                values[name] = low + float(sample_row[index]) * (high - low)
            rows.append(values)
        return rows

    ya = np.asarray(_evaluate_rows(payload, scale(matrix_a)), dtype=float)
    yb = np.asarray(_evaluate_rows(payload, scale(matrix_b)), dtype=float)
    variance = float(np.var(np.concatenate([ya, yb]), ddof=1)) if draws > 1 else 0.0
    indices = []
    for index, name in enumerate(names):
        matrix_ab = matrix_a.copy()
        matrix_ab[:, index] = matrix_b[:, index]
        yab = np.asarray(_evaluate_rows(payload, scale(matrix_ab)), dtype=float)
        if variance <= 0:
            first = 0.0
            total = 0.0
        else:
            first = float(np.mean(yb * (yab - ya)) / variance)
            total = float(0.5 * np.mean((ya - yab) ** 2) / variance)
        indices.append({'parameter': name, 'firstOrder': first, 'totalOrder': total})
    indices.sort(key=lambda item: abs(item['totalOrder']), reverse=True)
    return indices


def run_uncertainty_v2(payload, iterations=128, seed=20260714):
    iterations = int(iterations)
    if iterations <= 0:
        raise ValueError('iterations must be positive')
    if iterations > 4096:
        raise ValueError('iterations must be <= 4096')
    ranges = payload.get('ranges') or {}
    if not ranges:
        raise ValueError('ranges are required')
    names, rows = _lhs_samples(ranges, iterations, seed)
    outcomes = _evaluate_rows(payload, rows)
    ranked_outcomes = _rank(outcomes)
    sensitivity = []
    for name in names:
        values = [row[name] for row in rows]
        sensitivity.append({'parameter': name, 'spearmanRho': _correlation(_rank(values), ranked_outcomes), 'sampleCount': iterations})
    sensitivity.sort(key=lambda item: abs(item['spearmanRho']), reverse=True)
    sobol = _sobol_indices(payload, names, ranges, iterations, seed)
    return {
        'status': 'complete',
        'schemaVersion': 'sensitivity-v2',
        'method': 'lhs-sobol',
        'iterations': iterations,
        'seed': seed,
        'p5': _percentile(outcomes, 0.05),
        'p50': _percentile(outcomes, 0.50),
        'p95': _percentile(outcomes, 0.95),
        'sensitivityRanking': sensitivity,
        'sobolIndices': sobol,
        'limitations': ['LHS/Sobol 使用声明区间的均匀映射，结果为研究级不确定性排序']
    }


VOTING_SPEC = {
    '1oo1': {'channels': 1, 'votes': 1},
    '1oo2': {'channels': 2, 'votes': 1},
    '2oo2': {'channels': 2, 'votes': 2},
    '2oo3': {'channels': 3, 'votes': 2},
}
# Declared research-grade single-detector failure assumptions (IEC 61508 relative comparison only).
SINGLE_DETECTOR_FAILURE_PROBABILITY = 0.1
SINGLE_DETECTOR_SPURIOUS_PROBABILITY = 0.1


def _voting_metrics(voting):
    spec = VOTING_SPEC.get(voting)
    if spec is None:
        raise ValueError(f'unsupported voting policy: {voting}')
    channels = spec['channels']
    votes = spec['votes']
    d = SINGLE_DETECTOR_FAILURE_PROBABILITY
    s = SINGLE_DETECTOR_SPURIOUS_PROBABILITY
    # PFD: on demand, fewer than `votes` channels actually operate.
    pfd = sum(
        math.comb(channels, operating) * ((1.0 - d) ** operating) * (d ** (channels - operating))
        for operating in range(0, votes)
    )
    # Spurious trip: at least `votes` healthy channels false-trip (1oo2 trips on either channel).
    spurious = 1.0 - sum(
        math.comb(channels, tripped) * (s ** tripped) * ((1.0 - s) ** (channels - tripped))
        for tripped in range(0, votes)
    )
    return {
        'channels': channels,
        'votes': votes,
        'pfd': pfd,
        'spuriousTripProbability': spurious,
        # Relative scores normalized to 1oo1 (single channel) for easy UI comparison.
        'pfdScore': pfd / d,
        'spuriousTripScore': spurious / s,
    }


def _series_value(sample, location):
    if location in ('room',):
        return float(sample.get('roomPpm', sample.get('ppm', 0.0)) or 0.0)
    return float(sample.get('cabinetPpm', sample.get('ppm', 0.0)) or 0.0)


def _crossing_time(series, threshold, location):
    points = sorted(
        ((float(sample.get('timeSeconds', 0.0) or 0.0), _series_value(sample, location)) for sample in series),
        key=lambda pair: pair[0],
    )
    if not points:
        return None
    if points[0][1] >= threshold:
        return points[0][0]
    for (t0, c0), (t1, c1) in zip(points, points[1:]):
        if c0 < threshold <= c1:
            if c1 == c0 or t1 <= t0:
                return t1
            return t0 + (threshold - c0) / (c1 - c0) * (t1 - t0)
    return None


def _trip_time(series, threshold, voting, detector_count, delay_seconds, location='cabinet-exhaust', location_delay_seconds=0.0):
    spec = VOTING_SPEC.get(voting) or VOTING_SPEC['1oo1']
    votes_needed = spec['votes']
    if int(detector_count) < votes_needed:
        return None
    crossing = _crossing_time(series, threshold, location)
    if crossing is None:
        return None
    # Detectors confirm relative to the threshold crossing: adjacent voters stagger by delay_seconds,
    # so reaching V votes takes (V - 1) stagger intervals after the crossing (1oo2 trips at the crossing).
    stagger = max(float(delay_seconds or 0.0), 0.0)
    transport = max(float(location_delay_seconds or 0.0), 0.0)
    return crossing + transport + (votes_needed - 1) * stagger


def scan_interlock_tradeoff(payload):
    series = payload.get('series') or []
    if not series:
        raise ValueError('series is required')
    threshold = float(payload.get('thresholdPpm') or 0.0)
    if threshold <= 0:
        raise ValueError('thresholdPpm must be positive')
    delay = float(payload.get('detectorDelaySeconds') or 0.0)
    location_delays = payload.get('locationDelaySeconds') or {}
    locations = payload.get('detectorLocations') or ['cabinet-exhaust', 'cabinet-interior', 'room']
    policies = payload.get('votingPolicies') or ['1oo1', '1oo2', '2oo2', '2oo3']
    rows = []
    window_end = max(float(sample.get('timeSeconds', 0.0) or 0.0) for sample in series)
    for location in locations:
        transport = float(location_delays.get(location, 0.0) or 0.0)
        peak = max(_series_value(sample, location) for sample in series)
        for voting in policies:
            metrics = _voting_metrics(voting)
            detector_count = metrics['channels']
            trip = _trip_time(series, threshold, voting, detector_count, delay, location, transport)
            if trip is not None and trip > window_end + 1e-12:
                # Confirmation completes after the simulated window: no effective trip within the series.
                trip = None
            missed = trip is None and peak >= threshold
            rows.append({
                'voting': voting,
                'detectorLocation': location,
                'detectorCount': detector_count,
                'votesRequired': metrics['votes'],
                'tripTimeSeconds': trip,
                'coincidenceDelaySeconds': (metrics['votes'] - 1) * max(delay, 0.0),
                'transportDelaySeconds': transport,
                'missedTrip': missed,
                'spuriousTripScore': round(metrics['spuriousTripScore'], 4),
                'spuriousTripProbability': round(metrics['spuriousTripProbability'], 6),
                'pfdScore': round(metrics['pfdScore'], 4),
                'pfd': round(metrics['pfd'], 6),
                'shutdownDelayScore': 0.0 if trip is None else trip,
                'peakPpm': peak
            })
    ranked = sorted(rows, key=lambda item: (
        item['tripTimeSeconds'] is None,
        item['missedTrip'],
        item['shutdownDelayScore'] if item['tripTimeSeconds'] is not None else float('inf'),
        round(item['spuriousTripScore'] + item['pfdScore'], 9),
        item['pfdScore'],
        item['spuriousTripScore']
    ))
    return {
        'status': 'complete',
        'schemaVersion': 'interlock-tradeoff-v2',
        'thresholdPpm': threshold,
        'assumptions': {
            'singleDetectorFailureProbability': SINGLE_DETECTOR_FAILURE_PROBABILITY,
            'singleDetectorSpuriousProbability': SINGLE_DETECTOR_SPURIOUS_PROBABILITY,
            'coincidenceModel': 'detectors confirm (votes-1)*detectorDelaySeconds after threshold crossing'
        },
        'candidates': rows,
        'recommended': ranked[0] if ranked else None,
        'limitations': [
            '防误切停产与联锁切源双衡为研究级扫描，不代表现场 SIL 验证',
            '1oo2 任一通道误报即切源，误切评分高于 1oo1；2oo2 拒动 PFD 高于 1oo1，排序同时计入 PFD 与误切',
            '多探头表决按越阈后 (votes-1)×探测延迟确认建模，而非绝对时刻错峰',
            '房间以外的探头位置共用气柜浓度曲线，可用 locationDelaySeconds 声明传输延迟',
            '未完成人工原件签字的规范条款保持 candidate'
        ]
    }
