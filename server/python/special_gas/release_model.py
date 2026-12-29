import math

if __package__:
    from .two_phase_flash import calculate_two_phase_release
else:
    from two_phase_flash import calculate_two_phase_release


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


def effective_diameter_m(payload):
    diameter = _positive(payload, 'diameterM')
    rfo = payload.get('rfoDiameterM')
    if rfo in (None, ''):
        return diameter, diameter, None
    rfo = float(rfo)
    if not math.isfinite(rfo) or rfo <= 0:
        raise ValueError('rfoDiameterM must be positive')
    return min(diameter, rfo), diameter, rfo


def _steady_mass_flow(upstream, downstream, temperature, diameter, coefficient, gamma, molar_mass):
    if downstream > upstream:
        raise ValueError('downstream pressure cannot exceed upstream pressure')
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
        'flowRegime': regime,
        'massFlowKgS': mass_flow,
        'areaM2': area,
        'pressureRatio': pressure_ratio,
        'criticalPressureRatio': critical_ratio,
        'specificGasConstantJKgK': specific_gas_constant
    }


def _cylinder_pressure(mass, volume, temperature, molar_mass, compressibility):
    if mass <= 0.0:
        return 0.0
    return compressibility * mass * 8.314462618 * temperature / (molar_mass * volume)


def _transient_release(payload, diameter, coefficient, gamma, molar_mass, temperature, downstream):
    volume = _positive(payload, 'cylinderVolumeM3')
    compressibility = float(payload.get('compressibilityZ', 1.0))
    if not math.isfinite(compressibility) or compressibility <= 0:
        raise ValueError('compressibilityZ must be positive')
    duration = float(payload.get('durationSeconds', 60.0))
    step = float(payload.get('timeStepSeconds', 0.05))
    if duration < 0 or step <= 0:
        raise ValueError('duration and time step must be positive')
    upstream0 = _positive(payload, 'upstreamPressurePa')
    mass = payload.get('initialMassKg')
    if mass in (None, ''):
        mass = upstream0 * molar_mass * volume / (compressibility * 8.314462618 * temperature)
    mass = float(mass)
    if not math.isfinite(mass) or mass <= 0:
        raise ValueError('initialMassKg must be positive')

    times = [0.0]
    pressures = [_cylinder_pressure(mass, volume, temperature, molar_mass, compressibility)]
    flows = []
    released = [0.0]
    regimes = []
    elapsed = 0.0
    released_mass = 0.0

    def flow_at(current_mass):
        pressure = _cylinder_pressure(current_mass, volume, temperature, molar_mass, compressibility)
        if pressure <= downstream or current_mass <= 0.0:
            return 0.0, 'stopped', max(pressure, 0.0)
        steady = _steady_mass_flow(pressure, downstream, temperature, diameter, coefficient, gamma, molar_mass)
        return steady['massFlowKgS'], steady['flowRegime'], pressure

    flow, regime, pressure = flow_at(mass)
    flows.append(flow)
    regimes.append(regime)

    while elapsed < duration - 1e-12:
        current_step = min(step, duration - elapsed)
        # RK4 on cylinder mass with non-negative pressure cutoff.
        def deriv(current_mass):
            current_flow, _regime, _pressure = flow_at(current_mass)
            return -current_flow

        k1 = deriv(mass)
        k2 = deriv(max(0.0, mass + current_step * k1 / 2.0))
        k3 = deriv(max(0.0, mass + current_step * k2 / 2.0))
        k4 = deriv(max(0.0, mass + current_step * k3))
        next_mass = max(0.0, mass + current_step * (k1 + 2.0 * k2 + 2.0 * k3 + k4) / 6.0)
        released_mass += max(0.0, mass - next_mass)
        mass = next_mass
        elapsed += current_step
        flow, regime, pressure = flow_at(mass)
        times.append(elapsed)
        pressures.append(pressure)
        flows.append(flow)
        regimes.append(regime)
        released.append(released_mass)

    return {
        'status': 'complete',
        'mode': 'transient',
        'flowRegime': regimes[0],
        'massFlowKgS': flows[0],
        'timeSeconds': times,
        'upstreamPressurePa': pressures,
        'massFlowSeriesKgS': flows,
        'releasedMassKg': released,
        'flowRegimeSeries': regimes,
        'remainingMassKg': mass,
        'areaM2': math.pi * diameter * diameter / 4.0,
        'effectiveDiameterM': diameter,
        'compressibilityZ': compressibility,
        'limitations': ['有限装量气瓶降压模型，含压缩因子与无负压截断，不代表两相流或反应性释放']
    }


def calculate_release(payload):
    upstream = _positive(payload, 'upstreamPressurePa')
    downstream = _positive(payload, 'downstreamPressurePa')
    if downstream > upstream:
        raise ValueError('downstream pressure cannot exceed upstream pressure')
    temperature = _positive(payload, 'temperatureK')
    diameter, leak_diameter, rfo_diameter = effective_diameter_m(payload)
    coefficient = float(payload.get('dischargeCoefficient', 0.72))
    gamma = float(payload.get('gamma', 1.4))
    molar_mass = _positive(payload, 'molarMassKgMol')
    if not 0.0 < coefficient <= 1.0:
        raise ValueError('dischargeCoefficient must be in (0, 1]')
    if gamma <= 1.0:
        raise ValueError('gamma must be greater than 1')

    mode = str(payload.get('mode') or 'steady')
    if mode == 'two-phase':
        result = calculate_two_phase_release(payload, diameter, coefficient)
        result['leakDiameterM'] = leak_diameter
        result['rfoDiameterM'] = rfo_diameter
        return result
    if mode == 'transient':
        result = _transient_release(payload, diameter, coefficient, gamma, molar_mass, temperature, downstream)
        result['leakDiameterM'] = leak_diameter
        result['rfoDiameterM'] = rfo_diameter
        return result
    if mode != 'steady':
        raise ValueError('mode must be steady, transient or two-phase')

    steady = _steady_mass_flow(upstream, downstream, temperature, diameter, coefficient, gamma, molar_mass)
    return {
        'status': 'complete',
        'mode': 'steady',
        **steady,
        'effectiveDiameterM': diameter,
        'leakDiameterM': leak_diameter,
        'rfoDiameterM': rfo_diameter,
        'limitations': ['稳态等熵孔口模型，不代表设备瞬态响应']
    }
