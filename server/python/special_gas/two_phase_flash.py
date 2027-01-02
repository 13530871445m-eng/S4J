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
    upstream = _positive(payload, 'upstreamPressurePa')
    downstream = _positive(payload, 'downstreamPressurePa')
    liquid_flow, area = liquid_orifice_mass_flow(payload, diameter, coefficient)
    # A liquefied release requires the stored fluid to stay liquid at (T, P_up): T <= T_sat(P_up).
    tsat_upstream = saturation_temperature_k(payload, upstream)
    if temperature > tsat_upstream * (1.0 + 1e-6):
        raise ValueError(
            'upstream pressure below saturation pressure at temperature: two-phase liquid release requires '
            f'P_up >= P_sat(T) (T={temperature:.2f} K > T_sat(P_up)={tsat_upstream:.2f} K); use gas-phase mode'
        )
    fraction, tsat = flash_fraction(payload, temperature, downstream)
    aerosol = float(payload.get('aerosolEvaporationFraction', 1.0))
    if not math.isfinite(aerosol) or aerosol < 0 or aerosol > 1:
        raise ValueError('aerosolEvaporationFraction must be in [0, 1]')
    flash_vapor = liquid_flow * fraction
    aerosol_flow = liquid_flow * (1.0 - fraction) * aerosol
    vapor_source = flash_vapor + aerosol_flow
    cylinder_volume = payload.get('cylinderVolumeM3')
    raw_fill = payload.get('fillFraction')
    storage_fill = None
    if raw_fill not in (None, ''):
        storage_fill = float(raw_fill)
        if not math.isfinite(storage_fill) or storage_fill <= 0 or storage_fill > 1:
            raise ValueError('fillFraction must be in (0, 1]')
    inventory_kg = None
    release_duration = None
    if cylinder_volume not in (None, '') and storage_fill is not None:
        cylinder_volume = float(cylinder_volume)
        if not math.isfinite(cylinder_volume) or cylinder_volume <= 0:
            raise ValueError('cylinderVolumeM3 must be positive')
        inventory_kg = cylinder_volume * storage_fill * _positive(payload, 'liquidDensityKgM3')
        release_duration = (inventory_kg / liquid_flow) if liquid_flow > 0 else None
    limitations = [
        '液化两相闪蒸要求上游为压缩/饱和液体 (P_up >= P_sat(T))，否则应改用气相释放模型',
        'massFlowKgS 为孔口总质量流率（室内质量守恒）；vaporSourceKgS 为闪蒸气与蒸发气溶胶的气相源项',
        'aerosolEvaporationFraction 默认 1.0 表示未闪蒸液滴全部蒸发的最保守假设，可显式下调',
        '未解析液滴粒径分布或雨淋沉降，结果保持研究级 candidate'
    ]
    if inventory_kg is not None:
        limitations.append('初始装量按 cylinderVolumeM3 × fillFraction × 液相密度估算，最长泄放时长未计压力衰减')
    return {
        'status': 'complete',
        'mode': 'two-phase',
        'flowRegime': 'two-phase-flash',
        # massFlowKgS is the total mass crossing the orifice and feeds the room mass balance.
        'massFlowKgS': liquid_flow,
        'liquidMassFlowKgS': liquid_flow,
        'flashFraction': fraction,
        'flashVaporMassFlowKgS': flash_vapor,
        'aerosolMassFlowKgS': aerosol_flow,
        'aerosolEvaporationFraction': aerosol,
        'airborneFraction': (vapor_source / liquid_flow) if liquid_flow > 0 else 0.0,
        # Vapor source for dispersion/dose: flashed vapor plus evaporated aerosol droplets.
        'vaporSourceKgS': vapor_source,
        'storageFillFraction': storage_fill,
        'estimatedInventoryKg': inventory_kg,
        'estimatedReleaseDurationSeconds': release_duration,
        'saturationTemperatureK': tsat,
        'saturationTemperatureAtUpstreamK': tsat_upstream,
        'areaM2': area,
        'effectiveDiameterM': diameter,
        'limitations': limitations
    }
