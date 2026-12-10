import unittest
from special_gas.release_model import critical_pressure_ratio, calculate_release


class ReleaseModelTest(unittest.TestCase):
    def test_critical_ratio_and_positive_choked_flow(self):
        ratio = critical_pressure_ratio(1.4)
        self.assertAlmostEqual(ratio, 0.5282817877, places=8)
        result = calculate_release({
            'upstreamPressurePa': 800000.0,
            'downstreamPressurePa': 101325.0,
            'temperatureK': 298.15,
            'diameterM': 0.002,
            'dischargeCoefficient': 0.72,
            'gamma': 1.4,
            'molarMassKgMol': 0.002016
        })
        self.assertEqual(result['flowRegime'], 'choked')
        self.assertGreater(result['massFlowKgS'], 0.0)

    def test_rejects_downstream_pressure_above_upstream(self):
        with self.assertRaises(ValueError):
            calculate_release({'upstreamPressurePa': 100000.0, 'downstreamPressurePa': 120000.0})

