import math


def _positive(payload, key):
    value = float(payload[key])
    if not math.isfinite(value) or value <= 0:
        raise ValueError(f"{key} must be positive")
    return value


def critical_pressure_ratio(gamma):
    gamma = float(gamma)
    if not math.isfinite(gamma) or gamma <= 1.0:
        raise ValueError("gamma must be greater than 1")
    return (2.0 / (gamma + 1.0)) ** (gamma / (gamma - 1.0))


def calculate_release(payload):
    upstream = _positive(payload, 'upstreamPressurePa')
    downstream = _positive(payload, 'downstreamPressurePa')
    if downstream > upstream:
        raise ValueError('downstream pressure cannot exceed upstream pressure')
    temperature = _positive(payload, 'temperatureK')
    diameter = _positive(payload, 'diameterM')
    coefficient = float(payload.get('dischargeCoefficient', 0.72))
    gamma = float(payload.get('gamma', 1.4))
    molar_mass = _positive(payload, 'molarMassKgMol')
    if not 0.0 < coefficient <= 1.0:
        raise ValueError('dischargeCoefficient must be in (0, 1]')
    if gamma <= 1.0:
        raise ValueError('gamma must be greater than 1')
    area = math.pi * diameter * diameter / 4.0
    specific_gas_constant = 8.314462618 / molar_mass
    pressure_ratio = downstream / upstream
    critical_ratio = critical_pressure_ratio(gamma)
    if pressure_ratio <= critical_ratio:
        mass_flow = coefficient * area * upstream * math.sqrt(
            gamma / (specific_gas_constant * temperature)
            * (2.0 / (gamma + 1.0)) ** ((gamma + 1.0) / (gamma - 1.0))
        )
        regime = 'choked'
    else:
        term = (2.0 * gamma / (gamma - 1.0) / (specific_gas_constant * temperature)) * (
            pressure_ratio ** (2.0 / gamma) - pressure_ratio ** ((gamma + 1.0) / gamma)
        )
        if term < 0.0:
            raise ValueError('unchoked orifice radicand is negative')
        mass_flow = coefficient * area * upstream * math.sqrt(term)
        regime = 'unchoked'
    return {
        'status': 'complete',
        'flowRegime': regime,
        'massFlowKgS': mass_flow,
        'areaM2': area,
        'pressureRatio': pressure_ratio,
        'criticalPressureRatio': critical_ratio,
        'specificGasConstantJKgK': specific_gas_constant,
        'limitations': ['稳态等熵孔口模型，不代表设备瞬态响应']
    }
