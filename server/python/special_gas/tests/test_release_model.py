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
        # Independent isentropic choked-orifice value for these inputs.
        self.assertAlmostEqual(result['massFlowKgS'], 0.001117386449, places=9)

    def test_unchoked_orifice_matches_reference_mass_flow(self):
        result = calculate_release({
            'upstreamPressurePa': 150000.0,
            'downstreamPressurePa': 140000.0,
            'temperatureK': 300.0,
            'diameterM': 0.01,
            'dischargeCoefficient': 0.8,
            'gamma': 1.4,
            'molarMassKgMol': 0.028,
        })
        self.assertEqual(result['flowRegime'], 'unchoked')
        self.assertAlmostEqual(result['massFlowKgS'], 0.011110932633, places=9)

    def test_mass_flow_is_continuous_across_the_critical_ratio(self):
        gamma = 1.4
        upstream = 500000.0
        ratio = critical_pressure_ratio(gamma)
        base = {
            'upstreamPressurePa': upstream,
            'temperatureK': 293.15,
            'diameterM': 0.005,
            'dischargeCoefficient': 0.62,
            'gamma': gamma,
            'molarMassKgMol': 0.017,
        }
        choked = calculate_release({**base, 'downstreamPressurePa': upstream * ratio})
        subsonic = calculate_release({**base, 'downstreamPressurePa': upstream * ratio * 1.001})
        self.assertEqual(choked['flowRegime'], 'choked')
        self.assertEqual(subsonic['flowRegime'], 'unchoked')
        relative_gap = abs(choked['massFlowKgS'] - subsonic['massFlowKgS']) / choked['massFlowKgS']
        self.assertLess(relative_gap, 1e-3)

    def test_rejects_downstream_pressure_above_upstream(self):
        with self.assertRaises(ValueError):
            calculate_release({'upstreamPressurePa': 100000.0, 'downstreamPressurePa': 120000.0})

    def test_rfo_limits_effective_diameter_without_changing_the_analytic_solution(self):
        base = {
            'upstreamPressurePa': 800000.0,
            'downstreamPressurePa': 101325.0,
            'temperatureK': 298.15,
            'diameterM': 0.002,
            'dischargeCoefficient': 0.72,
            'gamma': 1.4,
            'molarMassKgMol': 0.002016
        }
        limited = calculate_release({**base, 'rfoDiameterM': 0.0003})
        reference = calculate_release({**base, 'diameterM': 0.0003})
        self.assertAlmostEqual(limited['effectiveDiameterM'], 0.0003, places=12)
        self.assertLess(abs(limited['massFlowKgS'] - reference['massFlowKgS']) / reference['massFlowKgS'], 1e-9)

    def test_transient_inventory_depressurizes_without_negative_pressure(self):
        result = calculate_release({
            'mode': 'transient',
            'upstreamPressurePa': 800000.0,
            'downstreamPressurePa': 101325.0,
            'temperatureK': 298.15,
            'diameterM': 0.002,
            'dischargeCoefficient': 0.72,
            'gamma': 1.4,
            'molarMassKgMol': 0.002016,
            'cylinderVolumeM3': 0.05,
            'compressibilityZ': 1.02,
            'durationSeconds': 2.0,
            'timeStepSeconds': 0.05
        })
        self.assertEqual(result['mode'], 'transient')
        self.assertGreater(result['releasedMassKg'][-1], 0.0)
        self.assertGreaterEqual(min(result['upstreamPressurePa']), 101325.0 - 1e-6)
        self.assertLess(result['upstreamPressurePa'][-1], result['upstreamPressurePa'][0])
        self.assertIn(result['flowRegimeSeries'][-1], ('choked', 'unchoked', 'stopped'))

