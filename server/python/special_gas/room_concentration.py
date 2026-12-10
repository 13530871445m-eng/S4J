GAS_CONSTANT = 8.314462618


def _derivatives(state, payload):
    cabinet, room, released, exhausted = state
    flow = max(float(payload.get('massFlowKgS', 0.0)), 0.0)
    cabinet_volume = float(payload['cabinetVolumeM3'])
    room_volume = float(payload['roomVolumeM3'])
    mixing_flow = max(float(payload.get('mixingFlowM3S', 0.0)), 0.0)
    exhaust_flow = max(float(payload.get('exhaustFlowM3S', 0.0)), 0.0)
    transfer = mixing_flow * max(cabinet, 0.0) / cabinet_volume
    exhausted_rate = exhaust_flow * max(room, 0.0) / room_volume
    return (flow - transfer, transfer - exhausted_rate, flow, exhausted_rate)


def _rk4(state, step, payload):
    k1 = _derivatives(state, payload)
    k2 = _derivatives(tuple(value + step * slope / 2.0 for value, slope in zip(state, k1)), payload)
    k3 = _derivatives(tuple(value + step * slope / 2.0 for value, slope in zip(state, k2)), payload)
    k4 = _derivatives(tuple(value + step * slope for value, slope in zip(state, k3)), payload)
    return tuple(max(0.0, value + step * (a + 2.0 * b + 2.0 * c + d) / 6.0) for value, a, b, c, d in zip(state, k1, k2, k3, k4))


def _concentration(mass, volume, payload):
    mass_concentration = max(mass, 0.0) / volume
    molar_mass = payload.get('molarMassKgMol')
    if molar_mass in (None, ''):
        return mass_concentration * 1_000_000.0, 'mg/m3'
    molar_mass = float(molar_mass)
    temperature = float(payload.get('temperatureK', 298.15))
    pressure = float(payload.get('pressurePa', 101325.0))
    if molar_mass <= 0.0 or temperature <= 0.0 or pressure <= 0.0:
        raise ValueError('molar mass, temperature and pressure must be positive')
    density = pressure * molar_mass / (GAS_CONSTANT * temperature)
    return mass_concentration / density * 1_000_000.0, 'ppm-v'


def simulate_two_zone(payload):
    duration = float(payload.get('durationSeconds', 60.0))
    step = float(payload.get('timeStepSeconds', 0.5))
    cabinet_volume = float(payload['cabinetVolumeM3'])
    room_volume = float(payload['roomVolumeM3'])
    if duration < 0 or step <= 0 or cabinet_volume <= 0 or room_volume <= 0:
        raise ValueError('duration, time step and volumes must be positive')
    state = (
        max(float(payload.get('initialCabinetMassKg', 0.0)), 0.0),
        max(float(payload.get('initialRoomMassKg', 0.0)), 0.0),
        0.0,
        0.0,
    )
    initial_inventory = state[0] + state[1]
    concentration_unit = 'ppm-v' if payload.get('molarMassKgMol') not in (None, '') else 'mg/m3'

    def snapshot(current):
        cabinet_value, unit = _concentration(current[0], cabinet_volume, payload)
        room_value, _unit = _concentration(current[1], room_volume, payload)
        inventory = current[0] + current[1]
        balance = current[2] - current[3] - (inventory - initial_inventory)
        return cabinet_value, room_value, inventory, balance

    cabinet_value, room_value, inventory_value, balance_value = snapshot(state)
    times = [0.0]
    cabinet_ppm = [cabinet_value]
    room_ppm = [room_value]
    released = [state[2]]
    exhausted = [state[3]]
    inventory = [inventory_value]
    residual = [balance_value]
    elapsed = 0.0
    while elapsed < duration - 1e-12:
        current_step = min(step, duration - elapsed)
        state = _rk4(state, current_step, payload)
        elapsed += current_step
        cabinet_value, room_value, inventory_value, balance_value = snapshot(state)
        times.append(elapsed)
        cabinet_ppm.append(cabinet_value)
        room_ppm.append(room_value)
        released.append(state[2])
        exhausted.append(state[3])
        inventory.append(inventory_value)
        residual.append(balance_value)
    limitations = ['两区完全混合近似，不代表 CFD 局部浓度场']
    if concentration_unit == 'mg/m3':
        limitations.append('未提供摩尔质量，浓度是 mg/m³，不能直接与体积 ppm 阈值比较。')
    return {
        'status': 'complete',
        'concentrationUnit': concentration_unit,
        'timeSeconds': times,
        'cabinetPpm': cabinet_ppm,
        'roomPpm': room_ppm,
        'releasedMassKg': released,
        'exhaustedMassKg': exhausted,
        'inventoryMassKg': inventory,
        'massBalanceResidualKg': residual,
        'limitations': limitations
    }

