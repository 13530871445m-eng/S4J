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

