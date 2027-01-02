import math
import unittest

from special_gas.consequence_model import evaluate_consequence
from special_gas.release_model import calculate_release
from special_gas.sensitivity_analysis import run_uncertainty_v2, scan_interlock_tradeoff


class TwoPhaseAndConsequenceTest(unittest.TestCase):
    def test_two_phase_flash_returns_vapor_source(self):
        result = calculate_release({
            'mode': 'two-phase',
            'upstreamPressurePa': 4200000.0,
            'downstreamPressurePa': 101325.0,
            'temperatureK': 298.15,
            'diameterM': 0.001,
            'dischargeCoefficient': 0.72,
            'gamma': 1.28,
            'molarMassKgMol': 0.033997,
            'boilingPointK': 185.4,
            'liquidDensityKgM3': 746.0,
            'liquidHeatCapacityJKgK': 2100.0,
            'heatOfVaporizationJKg': 429000.0,
            'cylinderVolumeM3': 0.05,
            'fillFraction': 0.8
        })
        self.assertEqual(result['mode'], 'two-phase')
        self.assertGreater(result['flashFraction'], 0.0)
        self.assertGreater(result['massFlowKgS'], 0.0)
        self.assertGreater(result['flashVaporMassFlowKgS'], 0.0)
        self.assertAlmostEqual(result['flashVaporMassFlowKgS'], result['massFlowKgS'] * result['flashFraction'], places=12)
        self.assertGreater(result['saturationTemperatureAtUpstreamK'], 298.15)
        self.assertAlmostEqual(result['estimatedInventoryKg'], 0.05 * 0.8 * 746.0, places=6)
        self.assertAlmostEqual(result['estimatedReleaseDurationSeconds'], result['estimatedInventoryKg'] / result['massFlowKgS'], places=6)
        self.assertEqual(result['storageFillFraction'], 0.8)

    def test_worker_analyze_uses_airborne_vapor_source_for_two_phase(self):
        from special_gas.special_gas_worker import handle

        def run(aerosol):
            return handle({
                'command': 'analyze',
                'releasePayload': {
                    'mode': 'two-phase',
                    'upstreamPressurePa': 4200000.0,
                    'downstreamPressurePa': 101325.0,
                    'temperatureK': 298.15,
                    'diameterM': 0.001,
                    'dischargeCoefficient': 0.72,
                    'gamma': 1.28,
                    'molarMassKgMol': 0.033997,
                    'boilingPointK': 185.4,
                    'liquidDensityKgM3': 746.0,
                    'liquidHeatCapacityJKgK': 2100.0,
                    'heatOfVaporizationJKg': 429000.0,
                    'aerosolEvaporationFraction': aerosol
                },
                'concentrationPayload': {
                    'cabinetVolumeM3': 1.2,
                    'roomVolumeM3': 80.0,
                    'exhaustFlowM3S': 0.2,
                    'durationSeconds': 10.0,
                    'timeStepSeconds': 0.5,
                    'molarMassKgMol': 0.033997,
                    'temperatureK': 298.15,
                    'pressurePa': 101325.0
                }
            })

        full = run(1.0)
        none = run(0.0)
        self.assertEqual(full['release']['mode'], 'two-phase')
        self.assertLess(none['release']['vaporSourceKgS'], full['release']['vaporSourceKgS'])
        self.assertLess(max(none['concentration']['cabinetPpm']), max(full['concentration']['cabinetPpm']))

    def test_two_phase_rejects_superheated_gas_state(self):
        with self.assertRaises(ValueError) as context:
            calculate_release({
                'mode': 'two-phase',
                'upstreamPressurePa': 800000.0,
                'downstreamPressurePa': 101325.0,
                'temperatureK': 298.15,
                'diameterM': 0.001,
                'dischargeCoefficient': 0.72,
                'gamma': 1.28,
                'molarMassKgMol': 0.033997,
                'boilingPointK': 185.4,
                'liquidDensityKgM3': 746.0,
                'liquidHeatCapacityJKgK': 2100.0,
                'heatOfVaporizationJKg': 429000.0
            })
        self.assertIn('P_up >= P_sat(T)', str(context.exception))

    def test_phosphine_aegl1_nr_is_not_treated_as_numeric_crossing(self):
        result = evaluate_consequence({
            'materialId': 'phosphine-v1',
            'concentrationPpm': 3.0,
            'aegl1': 'NR',
            'aeglTables': {'aegl1': {'60': 'NR'}, 'aegl2': {'60': 2.0}, 'aegl3': {'60': 3.6}},
            'thresholdReferences': [
                {'id': 'phosphine-aegl-1', 'label': 'AEGL-1 NR', 'valuePpm': None, 'notRecommended': True, 'sourceRef': 'epa-aegl-tsds', 'sourceLocator': 'AEGL-1 NR'},
                {'id': 'phosphine-aegl-2-60m', 'label': 'AEGL-2', 'valuePpm': 2.0, 'sourceRef': 'epa-aegl-tsds', 'sourceLocator': 'AEGL-2 60 min'}
            ]
        })
        self.assertEqual(result['status'], 'complete')
        nr = next(item for item in result['thresholdCrossings'] if item['id'] == 'phosphine-aegl-1')
        self.assertTrue(nr['notRecommended'])
        self.assertFalse(nr['crossed'])
        self.assertTrue(result['aeglWindows'][1]['crossed'])

    def test_silane_combustion_branch_uses_lfl_without_probability(self):
        result = evaluate_consequence({
            'materialId': 'silane-v1',
            'zone': 'cabinet',
            'pyrophoric': True,
            'lflPpm': 14000,
            'series': [{'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0}, {'timeSeconds': 2, 'cabinetPpm': 15000, 'roomPpm': 20}],
            'thresholdReferences': [{'id': 'silane-lfl', 'label': 'LFL', 'valuePpm': 14000, 'zone': 'cabinet', 'sourceRef': 'cga-g13', 'sourceLocator': 'LFL'}]
        })
        self.assertEqual(result['eventTree']['branch'], 'combustion-possible')
        self.assertEqual(result['eventTree']['ignitionMode'], 'pyrophoric')
        self.assertIsNone(result['eventTree']['probability'])

    def test_combustion_branch_covers_flammable_gases_and_skips_non_flammable(self):
        phosphine = evaluate_consequence({
            'materialId': 'phosphine-v1',
            'zone': 'cabinet',
            'pyrophoric': True,
            'lflPpm': 18000,
            'series': [{'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0}, {'timeSeconds': 2, 'cabinetPpm': 20000, 'roomPpm': 20}],
            'thresholdReferences': [{'id': 'phosphine-aegl-2-60m', 'label': 'AEGL-2', 'valuePpm': 2.0, 'sourceRef': 'epa-aegl-tsds', 'sourceLocator': 'AEGL-2 60 min'}]
        })
        self.assertEqual(phosphine['eventTree']['branch'], 'combustion-possible')
        self.assertEqual(phosphine['eventTree']['ignitionMode'], 'pyrophoric')
        self.assertIsNone(phosphine['eventTree']['probability'])

        hydrogen = evaluate_consequence({
            'materialId': 'hydrogen-v1',
            'zone': 'room',
            'lflPpm': 40000,
            'series': [{'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0}, {'timeSeconds': 2, 'cabinetPpm': 500, 'roomPpm': 12000}],
            'thresholdReferences': [{'id': 'hydrogen-25pct-lel', 'label': '25% LEL', 'valuePpm': 10000, 'zone': 'room', 'sourceRef': 'gb-t-50493-2019', 'sourceLocator': '25% LEL'}]
        })
        self.assertEqual(hydrogen['eventTree']['branch'], 'flammable-alarm')
        self.assertEqual(hydrogen['eventTree']['ignitionMode'], 'flammable')

        chlorine = evaluate_consequence({
            'materialId': 'chlorine-v1',
            'concentrationPpm': 5.0,
            'thresholdReferences': [{'id': 'chlorine-idlh', 'label': 'IDLH', 'valuePpm': 10.0, 'sourceRef': 'niosh-npg', 'sourceLocator': 'IDLH 10 ppm'}]
        })
        self.assertEqual(chlorine['eventTree']['branch'], 'not-applicable')
        self.assertIsNone(chlorine['eventTree']['probability'])

    def test_probit_dose_is_time_integrated(self):
        result = evaluate_consequence({
            'materialId': 'chlorine-v1',
            'zone': 'room',
            'series': [
                {'timeSeconds': 0, 'roomPpm': 0, 'cabinetPpm': 0},
                {'timeSeconds': 60, 'roomPpm': 100, 'cabinetPpm': 100},
                {'timeSeconds': 120, 'roomPpm': 100, 'cabinetPpm': 100}
            ],
            'thresholdReferences': [{'id': 'chlorine-idlh', 'label': 'IDLH', 'valuePpm': 10.0, 'sourceRef': 'niosh-npg', 'sourceLocator': 'IDLH 10 ppm'}],
            'probit': {'a': -10.0, 'b': 1.0, 'n': 2.0, 'sourceRef': 'tno-probit', 'sourceLocator': 'declared', 'concentrationUnit': 'ppm'}
        })
        probit = result['probit']
        expected_dose = 10000.0 / 3.0 + 10000.0
        self.assertEqual(probit['doseMethod'], 'time-integrated')
        self.assertAlmostEqual(probit['integratedDose'], expected_dose, places=6)
        self.assertAlmostEqual(probit['probit'], -10.0 + math.log(expected_dose), places=6)

    def test_probit_uses_selected_zone_series_and_peak(self):
        result = evaluate_consequence({
            'materialId': 'chlorine-v1',
            'zone': 'room',
            'series': [
                {'timeSeconds': 0, 'cabinetPpm': 1000, 'roomPpm': 0},
                {'timeSeconds': 60, 'cabinetPpm': 1000, 'roomPpm': 10},
                {'timeSeconds': 120, 'cabinetPpm': 1000, 'roomPpm': 10}
            ],
            'thresholdReferences': [
                {'id': 'cl-cab', 'label': 'cab', 'valuePpm': 10, 'zone': 'cabinet', 'sourceRef': 'x', 'sourceLocator': 'y'},
                {'id': 'cl-room', 'label': 'room', 'valuePpm': 5, 'zone': 'room', 'sourceRef': 'x', 'sourceLocator': 'y'}
            ],
            'probit': {'a': -10.0, 'b': 1.0, 'n': 1.0, 'sourceRef': 'tno-probit', 'sourceLocator': 'declared', 'concentrationUnit': 'ppm'}
        })
        probit = result['probit']
        # Room ramp 0→10 over 1 min = 5 ppm·min; then 10 ppm for 1 min = 10 → 15 ppm·min.
        self.assertAlmostEqual(probit['integratedDose'], 15.0, places=6)
        self.assertAlmostEqual(probit['concentrationPpm'], 10.0, places=6)
        self.assertAlmostEqual(probit['peakConcentration'], 10.0, places=6)
        self.assertEqual(probit['concentrationUnit'], 'ppm')

    def test_probit_single_point_series_uses_selected_zone_value(self):
        result = evaluate_consequence({
            'materialId': 'chlorine-v1',
            'zone': 'room',
            'series': [{'timeSeconds': 0, 'cabinetPpm': 1000, 'roomPpm': 1}],
            'thresholdReferences': [{'id': 'cl-cab', 'label': 'cab', 'valuePpm': 10, 'zone': 'cabinet', 'sourceRef': 'x', 'sourceLocator': 'y'}],
            'probit': {'a': -10.0, 'b': 1.0, 'n': 1.0, 'sourceRef': 'tno-probit', 'sourceLocator': 'declared', 'concentrationUnit': 'ppm'}
        })
        self.assertAlmostEqual(result['probit']['peakConcentration'], 1.0, places=6)
        self.assertAlmostEqual(result['probit']['integratedDose'], 1.0, places=6)

    def test_probit_converts_mg_m3_coefficients_and_requires_molar_mass(self):
        base = {
            'materialId': 'chlorine-v1',
            'zone': 'room',
            'concentrationPpm': 50.0,
            'thresholdReferences': [{'id': 'chlorine-idlh', 'label': 'IDLH', 'valuePpm': 10.0, 'sourceRef': 'niosh-npg', 'sourceLocator': 'IDLH 10 ppm'}],
            'probit': {'a': -10.0, 'b': 1.0, 'n': 1.0, 'sourceRef': 'tno-probit', 'sourceLocator': 'declared', 'concentrationUnit': 'mg/m3'}
        }
        missing = evaluate_consequence(base)
        self.assertEqual(missing['probit']['status'], 'data-insufficient')
        self.assertEqual(missing['probit']['code'], 'PROBIT_MOLAR_MASS_REQUIRED')
        converted = evaluate_consequence({**base, 'molarMassKgMol': 0.0709, 'temperatureK': 298.15, 'pressurePa': 101325.0})
        self.assertEqual(converted['probit']['status'], 'complete')
        self.assertEqual(converted['probit']['concentrationUnit'], 'mg/m3')
        factor = 101325.0 * 0.0709 / (8.314462618 * 298.15)
        self.assertAlmostEqual(converted['probit']['peakConcentration'], 50.0 * factor, places=6)

    def test_aegl_windows_use_selected_zone_and_conservative_duration_fallback(self):
        result = evaluate_consequence({
            'materialId': 'silane-v1',
            'zone': 'room',
            'series': [
                {'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0},
                {'timeSeconds': 60, 'cabinetPpm': 5000, 'roomPpm': 50},
                {'timeSeconds': 120, 'cabinetPpm': 5000, 'roomPpm': 50}
            ],
            'aeglTables': {'aegl1': {'60': 100}, 'aegl2': {'60': 130}, 'aegl3': {'60': 270}},
            'thresholdReferences': [{'id': 'silane-lfl', 'label': 'LFL', 'valuePpm': 14000, 'zone': 'cabinet', 'sourceRef': 'cga-g13', 'sourceLocator': 'LFL'}]
        })
        windows = {item['level']: item for item in result['aeglWindows']}
        self.assertEqual(windows['AEGL-1']['durationMinutes'], 10)
        self.assertEqual(windows['AEGL-1']['declaredDurationMinutes'], 60)
        self.assertEqual(windows['AEGL-1']['durationBasis'], 'conservative-longer-duration')
        self.assertEqual(windows['AEGL-1']['peakObservedPpm'], 50)
        self.assertFalse(windows['AEGL-1']['crossed'])


class SensitivityV2Test(unittest.TestCase):
    def test_lhs_sobol_is_reproducible(self):
        payload = {
            'target': 'release',
            'baseline': {
                'upstreamPressurePa': 800000.0,
                'downstreamPressurePa': 101325.0,
                'temperatureK': 298.15,
                'diameterM': 0.002,
                'dischargeCoefficient': 0.72,
                'gamma': 1.4,
                'molarMassKgMol': 0.028
            },
            'ranges': {'diameterM': [0.001, 0.003]}
        }
        first = run_uncertainty_v2(payload, iterations=32, seed=7)
        second = run_uncertainty_v2(payload, iterations=32, seed=7)
        self.assertEqual(first['p50'], second['p50'])
        self.assertEqual(first['method'], 'lhs-sobol')
        self.assertTrue(first['sobolIndices'])

    def test_tradeoff_scan_covers_voting_and_locations(self):
        result = scan_interlock_tradeoff({
            'thresholdPpm': 10,
            'series': [
                {'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0},
                {'timeSeconds': 2, 'cabinetPpm': 20, 'roomPpm': 4},
                {'timeSeconds': 4, 'cabinetPpm': 30, 'roomPpm': 12}
            ]
        })
        self.assertEqual(result['status'], 'complete')
        self.assertGreaterEqual(len(result['candidates']), 12)
        self.assertEqual(result['schemaVersion'], 'interlock-tradeoff-v2')
        self.assertIsNotNone(result['recommended']['tripTimeSeconds'])

    def test_tradeoff_spurious_ordering_follows_iec61508(self):
        result = scan_interlock_tradeoff({
            'thresholdPpm': 10,
            'detectorLocations': ['cabinet-exhaust'],
            'votingPolicies': ['1oo1', '1oo2', '2oo2', '2oo3'],
            'series': [
                {'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0},
                {'timeSeconds': 2, 'cabinetPpm': 20, 'roomPpm': 4},
                {'timeSeconds': 4, 'cabinetPpm': 30, 'roomPpm': 12}
            ]
        })
        by_voting = {item['voting']: item for item in result['candidates']}
        self.assertGreater(by_voting['1oo2']['spuriousTripScore'], by_voting['1oo1']['spuriousTripScore'])
        self.assertGreater(by_voting['1oo1']['spuriousTripScore'], by_voting['2oo3']['spuriousTripScore'])
        self.assertGreater(by_voting['2oo3']['spuriousTripScore'], by_voting['2oo2']['spuriousTripScore'])
        self.assertGreater(by_voting['2oo2']['pfdScore'], by_voting['1oo1']['pfdScore'])
        self.assertGreater(by_voting['1oo1']['pfdScore'], by_voting['2oo3']['pfdScore'])
        self.assertGreater(by_voting['2oo3']['pfdScore'], by_voting['1oo2']['pfdScore'])

    def test_tradeoff_voting_delay_is_relative_to_crossing(self):
        result = scan_interlock_tradeoff({
            'thresholdPpm': 10,
            'detectorDelaySeconds': 2,
            'detectorLocations': ['cabinet-exhaust'],
            'votingPolicies': ['1oo1', '1oo2', '2oo2', '2oo3'],
            'series': [
                {'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0},
                {'timeSeconds': 3, 'cabinetPpm': 0, 'roomPpm': 0},
                {'timeSeconds': 5, 'cabinetPpm': 30, 'roomPpm': 1},
                {'timeSeconds': 9, 'cabinetPpm': 30, 'roomPpm': 1}
            ]
        })
        by_voting = {item['voting']: item for item in result['candidates']}
        crossing = 3.0 + (10.0 / 30.0) * 2.0
        self.assertAlmostEqual(by_voting['1oo1']['tripTimeSeconds'], crossing, places=6)
        self.assertAlmostEqual(by_voting['1oo2']['tripTimeSeconds'], crossing, places=6)
        self.assertAlmostEqual(by_voting['2oo2']['tripTimeSeconds'], crossing + 2.0, places=6)
        self.assertAlmostEqual(by_voting['2oo3']['tripTimeSeconds'], crossing + 2.0, places=6)
        self.assertEqual(by_voting['2oo3']['coincidenceDelaySeconds'], 2.0)

    def test_room_concentration_voting_delays_shutdown(self):
        from special_gas.room_concentration import simulate_two_zone
        base = {
            'cabinetVolumeM3': 1.2,
            'roomVolumeM3': 80.0,
            'exhaustFlowM3S': 0.2,
            'durationSeconds': 30.0,
            'timeStepSeconds': 0.5,
            'molarMassKgMol': 0.002016,
            'temperatureK': 298.15,
            'pressurePa': 101325.0,
            'massFlowKgS': 0.001,
            'detectorThresholdPpm': 100.0,
            'detectorDelaySeconds': 1.0,
            'shutdownDelaySeconds': 1.0
        }
        single = simulate_two_zone({**base, 'voting': '1oo1', 'detectorCount': 1})
        voted = simulate_two_zone({**base, 'voting': '2oo3', 'detectorCount': 3})
        self.assertIsNotNone(single['shutdownTimeSeconds'])
        self.assertIsNotNone(voted['shutdownTimeSeconds'])
        self.assertAlmostEqual(voted['shutdownTimeSeconds'] - single['shutdownTimeSeconds'], 1.0, places=6)
        self.assertEqual(voted['confirmationDelaySeconds'], 1.0)
        impossible = simulate_two_zone({**base, 'voting': '2oo3', 'detectorCount': 1})
        self.assertIsNone(impossible['shutdownTimeSeconds'])

    def test_tradeoff_marks_voting_that_completes_after_window_as_missed(self):
        result = scan_interlock_tradeoff({
            'thresholdPpm': 10,
            'detectorDelaySeconds': 2,
            'detectorLocations': ['cabinet-exhaust'],
            'votingPolicies': ['1oo1', '2oo3'],
            'series': [
                {'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0},
                {'timeSeconds': 2, 'cabinetPpm': 20, 'roomPpm': 1}
            ]
        })
        by_voting = {item['voting']: item for item in result['candidates']}
        self.assertIsNotNone(by_voting['1oo1']['tripTimeSeconds'])
        self.assertFalse(by_voting['1oo1']['missedTrip'])
        self.assertIsNone(by_voting['2oo3']['tripTimeSeconds'])
        self.assertTrue(by_voting['2oo3']['missedTrip'])
        self.assertEqual(result['recommended']['voting'], '1oo1')

    def test_tradeoff_does_not_rank_never_trip_locations_first(self):
        result = scan_interlock_tradeoff({
            'thresholdPpm': 10,
            'detectorLocations': ['cabinet-exhaust', 'room'],
            'votingPolicies': ['1oo1'],
            'series': [
                {'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0},
                {'timeSeconds': 2, 'cabinetPpm': 20, 'roomPpm': 1},
                {'timeSeconds': 4, 'cabinetPpm': 30, 'roomPpm': 2}
            ]
        })
        self.assertEqual(result['recommended']['detectorLocation'], 'cabinet-exhaust')
        self.assertIsNotNone(result['recommended']['tripTimeSeconds'])
        room = next(item for item in result['candidates'] if item['detectorLocation'] == 'room')
        self.assertIsNone(room['tripTimeSeconds'])

    def test_worker_supports_package_import(self):
        from special_gas.special_gas_worker import handle
        self.assertTrue(callable(handle))
