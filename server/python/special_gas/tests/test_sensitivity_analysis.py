import unittest
from special_gas.sensitivity_analysis import run_uncertainty


class SensitivityTest(unittest.TestCase):
    def test_fixed_seed_is_reproducible(self):
        payload = {'baseline': {'diameterM': 0.002}, 'ranges': {'diameterM': [0.001, 0.003]}}
        first = run_uncertainty(payload, iterations=1000, seed=20260714)
        second = run_uncertainty(payload, iterations=1000, seed=20260714)
        self.assertEqual(first, second)
        self.assertLessEqual(first['p5'], first['p50'])
        self.assertLessEqual(first['p50'], first['p95'])
        self.assertEqual(first['outcomeModel'], 'input-width')

    def test_release_target_ranks_diameter_by_mass_flow(self):
        payload = {
            'target': 'release',
            'baseline': {
                'upstreamPressurePa': 800000.0,
                'downstreamPressurePa': 101325.0,
                'temperatureK': 298.15,
                'diameterM': 0.002,
                'dischargeCoefficient': 0.72,
                'gamma': 1.4,
                'molarMassKgMol': 0.028,
            },
            'ranges': {'diameterM': [0.001, 0.003]},
        }
        result = run_uncertainty(payload, iterations=80, seed=7)
        self.assertEqual(result['outcomeModel'], 'release-mass-flow')
        ranking = {item['parameter']: item['spearmanRho'] for item in result['sensitivityRanking']}
        self.assertGreater(ranking['diameterM'], 0.9)

