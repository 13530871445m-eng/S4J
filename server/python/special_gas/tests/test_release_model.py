import math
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

    def test_unchoked_flow_uses_single_gamma_factor(self):
        payload = {
            'upstreamPressurePa': 150000.0,
            'downstreamPressurePa': 120000.0,
            'temperatureK': 300.0,
            'diameterM': 0.01,
            'dischargeCoefficient': 0.8,
            'gamma': 1.4,
            'molarMassKgMol': 0.028,
        }
        result = calculate_release(payload)
        self.assertEqual(result['flowRegime'], 'unchoked')
        gamma = 1.4
        ratio = 120000.0 / 150000.0
        area = math.pi * 0.01 * 0.01 / 4.0
        specific_gas_constant = 8.314462618 / 0.028
        term = (2.0 * gamma / (gamma - 1.0) / (specific_gas_constant * 300.0)) * (
            ratio ** (2.0 / gamma) - ratio ** ((gamma + 1.0) / gamma)
        )
        expected = 0.8 * area * 150000.0 * math.sqrt(term)
        self.assertAlmostEqual(result['massFlowKgS'], expected, places=8)
        self.assertNotAlmostEqual(result['massFlowKgS'], expected * math.sqrt(gamma), places=4)

    def test_rejects_downstream_pressure_above_upstream(self):
        with self.assertRaises(ValueError):
            calculate_release({'upstreamPressurePa': 100000.0, 'downstreamPressurePa': 120000.0})

