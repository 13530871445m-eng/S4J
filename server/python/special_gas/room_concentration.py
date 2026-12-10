import math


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


def _ppm(mass, volume):
    return max(mass, 0.0) / volume * 1_000_000.0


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
    times = [0.0]
    cabinet_ppm = [_ppm(state[0], cabinet_volume)]
    room_ppm = [_ppm(state[1], room_volume)]
    released = [state[2]]
    exhausted = [state[3]]
    inventory = [state[0] + state[1]]
    residual = [state[2] - state[3] - inventory[0]]
    elapsed = 0.0
    while elapsed < duration - 1e-12:
        current_step = min(step, duration - elapsed)
        state = _rk4(state, current_step, payload)
        elapsed += current_step
        times.append(elapsed)
        cabinet_ppm.append(_ppm(state[0], cabinet_volume))
        room_ppm.append(_ppm(state[1], room_volume))
        released.append(state[2])
        exhausted.append(state[3])
        inventory.append(state[0] + state[1])
        residual.append(state[2] - state[3] - inventory[-1])
    return {
        'status': 'complete',
        'timeSeconds': times,
        'cabinetPpm': cabinet_ppm,
        'roomPpm': room_ppm,
        'releasedMassKg': released,
        'exhaustedMassKg': exhausted,
        'inventoryMassKg': inventory,
        'massBalanceResidualKg': residual,
        'limitations': ['两区完全混合近似，不代表 CFD 局部浓度场']
    }

