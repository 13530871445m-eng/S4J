import json
import sys

if __package__:
    from .release_model import calculate_release
    from .room_concentration import simulate_two_zone
    from .consequence_model import evaluate_consequence
    from .sensitivity_analysis import run_uncertainty, run_uncertainty_v2, scan_interlock_tradeoff
else:
    from release_model import calculate_release
    from room_concentration import simulate_two_zone
    from consequence_model import evaluate_consequence
    from sensitivity_analysis import run_uncertainty, run_uncertainty_v2, scan_interlock_tradeoff


def handle(request):
    command = request.get('command') or request.get('task')
    payload = request.get('payload', request)
    if command == 'release':
        return calculate_release(payload)
    if command == 'concentration':
        return simulate_two_zone(payload)
    if command == 'consequence':
        return evaluate_consequence(payload)
    if command == 'uncertainty':
        return run_uncertainty(payload, iterations=int(request.get('iterations', 1000)), seed=int(request.get('seed', 20260714)))
    if command == 'uncertainty-v2':
        return run_uncertainty_v2(payload, iterations=int(request.get('iterations', 128)), seed=int(request.get('seed', 20260714)))
    if command == 'tradeoff':
        return scan_interlock_tradeoff(payload)
    if command == 'analyze':
        release_payload = request.get('releasePayload') or payload.get('releasePayload') or payload.get('release') or payload
        concentration_payload = request.get('concentrationPayload') or payload.get('concentrationPayload') or payload.get('concentration') or payload
        release = calculate_release(release_payload)
        gas_context = {
            'molarMassKgMol': concentration_payload.get('molarMassKgMol', release_payload.get('molarMassKgMol')),
            'temperatureK': concentration_payload.get('temperatureK', release_payload.get('temperatureK')),
            'pressurePa': concentration_payload.get('pressurePa', release_payload.get('downstreamPressurePa')),
        }
        concentration_input = {
            **concentration_payload,
            **{key: value for key, value in gas_context.items() if value is not None},
            'massFlowKgS': release['massFlowKgS'],
        }
        if release.get('mode') == 'transient':
            concentration_input['massFlowSeriesKgS'] = release.get('massFlowSeriesKgS')
            concentration_input['timeSeconds'] = release.get('timeSeconds')
        elif release.get('mode') == 'two-phase':
            # Airborne source = flashed vapor + evaporated aerosol; rainout liquid does not enter the room model.
            concentration_input['massFlowKgS'] = release.get('vaporSourceKgS', release['massFlowKgS'])
        concentration = simulate_two_zone(concentration_input)
        return {'release': release, 'concentration': concentration}
    raise ValueError('未知特气计算命令')


def main():
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            result = handle(json.loads(line))
            response = {'status': 'ok', 'result': result}
        except Exception as error:
            response = {'status': 'failed', 'code': 'SPECIAL_GAS_CALCULATION_FAILED', 'message': str(error)}
        sys.stdout.write(json.dumps(response, ensure_ascii=False, separators=(',', ':')) + '\n')
        sys.stdout.flush()


if __name__ == '__main__':
    main()
