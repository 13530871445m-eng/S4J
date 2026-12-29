import math


def _positive(payload, key):
    value = float(payload[key])
    if not math.isfinite(value) or value <= 0:
        raise ValueError(f"{key} must be positive")
    return value


def saturation_temperature_k(payload, pressure_pa):
    boiling = float(payload.get('boilingPointK') or 0.0)
    if boiling > 0:
        # Clausius-Clapeyron correction around the normal boiling point.
        hv = float(payload.get('heatOfVaporizationJKg') or 0.0)
        molar = float(payload.get('molarMassKgMol') or 0.0)
        if hv > 0 and molar > 0 and pressure_pa > 0:
            r_specific = 8.314462618 / molar
            try:
                return 1.0 / (1.0 / boiling - (r_specific / hv) * math.log(pressure_pa / 101325.0))
            except (ValueError, ZeroDivisionError):
                return boiling
        return boiling
    raise ValueError('boilingPointK is required for two-phase flash')


def flash_fraction(payload, temperature_k, downstream_pa):
    tsat = saturation_temperature_k(payload, downstream_pa)
    cp = float(payload.get('liquidHeatCapacityJKgK') or 0.0)
    hv = float(payload.get('heatOfVaporizationJKg') or 0.0)
    if cp <= 0 or hv <= 0:
        raise ValueError('liquidHeatCapacityJKgK and heatOfVaporizationJKg must be positive')
    if temperature_k <= tsat:
        return 0.0, tsat
    return min(1.0, max(0.0, cp * (temperature_k - tsat) / hv)), tsat


def liquid_orifice_mass_flow(payload, diameter, coefficient):
    upstream = _positive(payload, 'upstreamPressurePa')
    downstream = _positive(payload, 'downstreamPressurePa')
    if downstream > upstream:
        raise ValueError('downstream pressure cannot exceed upstream pressure')
    density = _positive(payload, 'liquidDensityKgM3')
    area = math.pi * diameter * diameter / 4.0
    mass_flow = coefficient * area * math.sqrt(max(0.0, 2.0 * density * (upstream - downstream)))
    return mass_flow, area


def calculate_two_phase_release(payload, diameter, coefficient):
    temperature = _positive(payload, 'temperatureK')
    downstream = _positive(payload, 'downstreamPressurePa')
    liquid_flow, area = liquid_orifice_mass_flow(payload, diameter, coefficient)
    fraction, tsat = flash_fraction(payload, temperature, downstream)
    aerosol = float(payload.get('aerosolEvaporationFraction', 1.0))
    if not math.isfinite(aerosol) or aerosol < 0 or aerosol > 1:
        raise ValueError('aerosolEvaporationFraction must be in [0, 1]')
    vapor_source = liquid_flow * (fraction + (1.0 - fraction) * aerosol)
    return {
        'status': 'complete',
        'mode': 'two-phase',
        'flowRegime': 'two-phase-flash',
        'massFlowKgS': vapor_source,
        'liquidMassFlowKgS': liquid_flow,
        'flashFraction': fraction,
        'vaporSourceKgS': vapor_source,
        'saturationTemperatureK': tsat,
        'areaM2': area,
        'effectiveDiameterM': diameter,
        'limitations': [
            '液化两相闪蒸采用孔口液体泄放加等焓闪蒸分数，室内场景保守假定未闪蒸液滴按 aerosolEvaporationFraction 蒸发',
            '未解析液滴粒径分布或雨淋沉降，结果保持研究级 candidate'
        ]
    }
