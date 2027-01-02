GAS_CONSTANT = 8.314462618


def _flow_at(payload, time_seconds):
    series = payload.get('massFlowSeriesKgS')
    times = payload.get('timeSeconds')
    if isinstance(series, list) and series:
        if isinstance(times, list) and len(times) == len(series):
            if time_seconds <= times[0]:
                return max(float(series[0]), 0.0)
            for index in range(1, len(times)):
                if time_seconds <= times[index]:
                    left_t = float(times[index - 1])
                    right_t = float(times[index])
                    span = max(right_t - left_t, 1e-12)
                    weight = (time_seconds - left_t) / span
                    return max((1.0 - weight) * float(series[index - 1]) + weight * float(series[index]), 0.0)
            return max(float(series[-1]), 0.0)
        return max(float(series[0]), 0.0)
    base = max(float(payload.get('massFlowKgS', 0.0)), 0.0)
    shutdown_start = payload.get('shutdownCommandSeconds')
    shutdown_end = payload.get('shutdownCompleteSeconds')
    if shutdown_start in (None, '') or payload.get('shutdownAvailable') is False:
        return base
    start = float(shutdown_start)
    end = float(shutdown_end if shutdown_end not in (None, '') else start)
    if time_seconds <= start:
        return base
    if end <= start or time_seconds >= end:
        return 0.0
    return base * max(0.0, (end - time_seconds) / (end - start))


def _derivatives(state, payload, time_seconds):
    cabinet, room, released, lev_exhausted, room_exhausted, scrubbed, stack = state
    flow = _flow_at(payload, time_seconds)
    cabinet_volume = float(payload['cabinetVolumeM3'])
    room_volume = float(payload['roomVolumeM3'])
    mixing_flow = max(float(payload.get('mixingFlowM3S', 0.0)), 0.0)
    lev_flow = payload.get('levFlowM3S')
    if lev_flow in (None, ''):
        lev_flow = payload.get('exhaustFlowM3S', 0.0)
    lev_flow = max(float(lev_flow or 0.0), 0.0)
    room_exhaust = max(float(payload.get('roomExhaustFlowM3S', 0.0)), 0.0)
    eta = float(payload.get('tailGasRemovalEfficiency', payload.get('scrubberEfficiency', 0.0)) or 0.0)
    eta = min(max(eta, 0.0), 1.0)

    if lev_flow <= 0.0:
        # LEV 失效时释放全额逃逸到房间，不再假装气柜捕集。
        escape = flow + mixing_flow * max(cabinet, 0.0) / cabinet_volume
        lev_rate = 0.0
        cabinet_in = 0.0
    else:
        cabinet_in = flow
        lev_rate = lev_flow * max(cabinet, 0.0) / cabinet_volume
        escape = mixing_flow * max(cabinet, 0.0) / cabinet_volume
    room_rate = room_exhaust * max(room, 0.0) / room_volume
    scrubbed_rate = eta * lev_rate
    stack_rate = (1.0 - eta) * lev_rate
    return (
        cabinet_in - lev_rate - escape,
        escape - room_rate,
        flow,
        lev_rate,
        room_rate,
        scrubbed_rate,
        stack_rate,
    )


def _rk4(state, step, payload, time_seconds):
    k1 = _derivatives(state, payload, time_seconds)
    k2 = _derivatives(tuple(value + step * slope / 2.0 for value, slope in zip(state, k1)), payload, time_seconds + step / 2.0)
    k3 = _derivatives(tuple(value + step * slope / 2.0 for value, slope in zip(state, k2)), payload, time_seconds + step / 2.0)
    k4 = _derivatives(tuple(value + step * slope for value, slope in zip(state, k3)), payload, time_seconds + step)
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


def _event_times(payload):
    marks = []
    for key in ('shutdownCommandSeconds', 'shutdownCompleteSeconds', 'detectorTripSeconds'):
        value = payload.get(key)
        if value not in (None, ''):
            marks.append(float(value))
    series_times = payload.get('timeSeconds')
    if isinstance(series_times, list):
        marks.extend(float(value) for value in series_times)
    return sorted(set(marks))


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
        0.0,
        0.0,
        0.0,
    )
    initial_inventory = state[0] + state[1]
    concentration_unit = 'ppm-v' if payload.get('molarMassKgMol') not in (None, '') else 'mg/m3'

    def snapshot(current):
        cabinet_value, unit = _concentration(current[0], cabinet_volume, payload)
        room_value, _unit = _concentration(current[1], room_volume, payload)
        inventory = current[0] + current[1]
        exhausted = current[3] + current[4]
        balance = current[2] - exhausted - (inventory - initial_inventory)
        return cabinet_value, room_value, inventory, exhausted, balance

    cabinet_value, room_value, inventory_value, exhausted_value, balance_value = snapshot(state)
    times = [0.0]
    cabinet_ppm = [cabinet_value]
    room_ppm = [room_value]
    released = [state[2]]
    lev_exhausted = [state[3]]
    room_exhausted = [state[4]]
    exhausted = [exhausted_value]
    scrubbed = [state[5]]
    stack = [state[6]]
    inventory = [inventory_value]
    residual = [balance_value]
    elapsed = 0.0
    discontinuities = [mark for mark in _event_times(payload) if 0.0 < mark < duration]
    shutdown_time = payload.get('shutdownCompleteSeconds')
    shutdown_time = None if shutdown_time in (None, '') else float(shutdown_time)
    detector_available = payload.get('detectorAvailable', True) is not False
    shutdown_available = payload.get('shutdownAvailable', True) is not False
    threshold = payload.get('detectorThresholdPpm')
    threshold = None if threshold in (None, '') else float(threshold)
    detector_delay = max(float(payload.get('detectorDelaySeconds', 0.0) or 0.0), 0.0)
    shutdown_delay = max(float(payload.get('shutdownDelaySeconds', 0.0) or 0.0), 0.0)
    completion_delay = max(float(payload.get('shutdownCompletionDelaySeconds', 0.0) or 0.0), 0.0)
    voting_policy = payload.get('interlockPolicy') if isinstance(payload.get('interlockPolicy'), dict) else {}
    voting = str(voting_policy.get('voting') or payload.get('voting') or '1oo1')
    votes_needed = {'1oo1': 1, '1oo2': 1, '2oo2': 2, '2oo3': 2}.get(voting, 1)
    raw_detector_count = voting_policy.get('detectorCount', payload.get('detectorCount'))
    try:
        detector_count = int(raw_detector_count) if raw_detector_count not in (None, '') else (1 if voting == '1oo1' else 3 if voting == '2oo3' else 2)
    except (TypeError, ValueError):
        detector_count = 1 if voting == '1oo1' else 3 if voting == '2oo3' else 2
    voting_can_trip = detector_count >= votes_needed
    # Voting confirmation is relative to the threshold crossing: reaching V votes takes
    # (V - 1) detector-response stagger intervals after the crossing.
    confirmation_delay = max(votes_needed - 1, 0) * detector_delay
    tripped_at = None

    while elapsed < duration - 1e-12:
        current_step = min(step, duration - elapsed)
        next_marks = [mark for mark in discontinuities if elapsed < mark < elapsed + current_step - 1e-15]
        if next_marks:
            current_step = min(next_marks) - elapsed
        state = _rk4(state, current_step, payload, elapsed)
        if (
            tripped_at is None
            and detector_available
            and shutdown_available
            and voting_can_trip
            and threshold is not None
            and threshold > 0
        ):
            cabinet_now, _unit = _concentration(state[0], cabinet_volume, payload)
            if cabinet_now >= threshold:
                tripped_at = elapsed + current_step + confirmation_delay
                command_at = tripped_at + detector_delay + shutdown_delay
                complete_at = command_at + completion_delay
                payload = {
                    **payload,
                    'detectorTripSeconds': tripped_at,
                    'shutdownCommandSeconds': command_at,
                    'shutdownCompleteSeconds': complete_at,
                    'shutdownAvailable': True
                }
                shutdown_time = complete_at
                discontinuities = [mark for mark in _event_times(payload) if 0.0 < mark < duration]
        elapsed += current_step
        cabinet_value, room_value, inventory_value, exhausted_value, balance_value = snapshot(state)
        times.append(elapsed)
        cabinet_ppm.append(cabinet_value)
        room_ppm.append(room_value)
        released.append(state[2])
        lev_exhausted.append(state[3])
        room_exhausted.append(state[4])
        exhausted.append(exhausted_value)
        scrubbed.append(state[5])
        stack.append(state[6])
        inventory.append(inventory_value)
        residual.append(balance_value)
    limitations = ['两区完全混合近似，不代表 CFD 局部浓度场']
    if concentration_unit == 'mg/m3':
        limitations.append('未提供摩尔质量，浓度是 mg/m³，不能直接与体积 ppm 阈值比较。')
    if not voting_can_trip and threshold is not None and threshold > 0 and detector_available and shutdown_available:
        limitations.append(f'表决 {voting} 需要至少 {votes_needed} 个探测器，当前配置 {detector_count} 个，模型无法触发切源。')
    elif votes_needed > 1:
        limitations.append(f'表决 {voting} 按越阈后 (votes-1)×探测延迟 = {confirmation_delay:.3g} s 确认建模。')
    return {
        'status': 'complete',
        'concentrationUnit': concentration_unit,
        'voting': voting,
        'votesRequired': votes_needed,
        'detectorCount': detector_count,
        'confirmationDelaySeconds': confirmation_delay,
        'timeSeconds': times,
        'cabinetPpm': cabinet_ppm,
        'roomPpm': room_ppm,
        'releasedMassKg': released,
        'levExhaustedMassKg': lev_exhausted,
        'roomExhaustedMassKg': room_exhausted,
        'exhaustedMassKg': exhausted,
        'scrubbedMassKg': scrubbed,
        'stackReleaseMassKg': stack,
        'shutdownTimeSeconds': shutdown_time,
        'inventoryMassKg': inventory,
        'massBalanceResidualKg': residual,
        'limitations': limitations
    }
