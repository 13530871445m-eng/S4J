import unittest

from special_gas.consequence_model import evaluate_consequence
from special_gas.release_model import calculate_release
from special_gas.sensitivity_analysis import run_uncertainty_v2, scan_interlock_tradeoff


class TwoPhaseAndConsequenceTest(unittest.TestCase):
    def test_two_phase_flash_returns_vapor_source(self):
        result = calculate_release({
            'mode': 'two-phase',
            'upstreamPressurePa': 800000.0,
            'downstreamPressurePa': 101325.0,
            'temperatureK': 298.15,
            'diameterM': 0.001,
            'dischargeCoefficient': 0.72,
            'gamma': 1.17,
            'molarMassKgMol': 0.033997,
            'boilingPointK': 185.4,
            'liquidDensityKgM3': 746.0,
            'liquidHeatCapacityJKgK': 2100.0,
            'heatOfVaporizationJKg': 429000.0
        })
        self.assertEqual(result['mode'], 'two-phase')
        self.assertGreater(result['flashFraction'], 0.0)
        self.assertGreater(result['massFlowKgS'], 0.0)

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
            'pyrophoric': True,
            'lflPpm': 14000,
            'series': [{'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0}, {'timeSeconds': 2, 'cabinetPpm': 15000, 'roomPpm': 20}],
            'thresholdReferences': [{'id': 'silane-lfl', 'label': 'LFL', 'valuePpm': 14000, 'zone': 'cabinet', 'sourceRef': 'cga-g13', 'sourceLocator': 'LFL'}]
        })
        self.assertEqual(result['eventTree']['branch'], 'combustion-possible')
        self.assertIsNone(result['eventTree']['probability'])

    def test_phosphine_does_not_use_silane_combustion_branch(self):
        result = evaluate_consequence({
            'materialId': 'phosphine-v1',
            'pyrophoric': True,
            'lflPpm': 18000,
            'series': [{'timeSeconds': 0, 'cabinetPpm': 0, 'roomPpm': 0}, {'timeSeconds': 2, 'cabinetPpm': 20000, 'roomPpm': 20}],
            'thresholdReferences': [{'id': 'phosphine-aegl-2-60m', 'label': 'AEGL-2', 'valuePpm': 2.0, 'sourceRef': 'epa-aegl-tsds', 'sourceLocator': 'AEGL-2 60 min'}]
        })
        self.assertEqual(result['eventTree']['branch'], 'not-applicable')
        self.assertIsNone(result['eventTree']['probability'])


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
        self.assertEqual(result['schemaVersion'], 'interlock-tradeoff-v1')
        self.assertIsNotNone(result['recommended']['tripTimeSeconds'])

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
