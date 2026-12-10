import unittest
from special_gas.room_concentration import simulate_two_zone


class RoomConcentrationTest(unittest.TestCase):
    def base(self):
        return {
            'massFlowKgS': 0.01,
            'durationSeconds': 20.0,
            'timeStepSeconds': 1.0,
            'cabinetVolumeM3': 1.0,
            'roomVolumeM3': 100.0,
            'mixingFlowM3S': 0.1,
            'exhaustFlowM3S': 0.5,
            'initialCabinetMassKg': 0.0,
            'initialRoomMassKg': 0.0,
        }

    def test_zero_release_keeps_zero_concentration(self):
        payload = self.base()
        payload['massFlowKgS'] = 0.0
        result = simulate_two_zone(payload)
        self.assertTrue(all(value == 0.0 for value in result['roomPpm']))
        self.assertAlmostEqual(result['massBalanceResidualKg'][-1], 0.0, places=10)

    def test_no_exhaust_accumulates_mass_and_exhaust_lowers_room_mass(self):
        no_exhaust = self.base()
        no_exhaust['exhaustFlowM3S'] = 0.0
        accumulated = simulate_two_zone(no_exhaust)
        self.assertGreater(accumulated['inventoryMassKg'][-1], 0.0)
        self.assertAlmostEqual(accumulated['exhaustedMassKg'][-1], 0.0, places=10)

        exhausted = simulate_two_zone(self.base())
        self.assertGreater(exhausted['exhaustedMassKg'][-1], 0.0)
        self.assertLess(exhausted['roomPpm'][-1], accumulated['roomPpm'][-1])
        self.assertEqual(exhausted['concentrationUnit'], 'mg/m3')

    def test_initial_inventory_balances_and_ppm_is_a_volume_fraction(self):
        payload = self.base()
        payload.update({
            'massFlowKgS': 0.0,
            'initialCabinetMassKg': 0.2,
            'mixingFlowM3S': 0.0,
            'exhaustFlowM3S': 0.0,
            'molarMassKgMol': 0.028,
            'temperatureK': 298.15,
            'pressurePa': 101325.0,
        })
        result = simulate_two_zone(payload)
        self.assertEqual(result['concentrationUnit'], 'ppm-v')
        self.assertAlmostEqual(result['massBalanceResidualKg'][0], 0.0, places=8)
        self.assertAlmostEqual(result['massBalanceResidualKg'][-1], 0.0, places=8)
        density = 101325.0 * 0.028 / (8.314462618 * 298.15)
        expected_ppm = (0.2 / 1.0) / density * 1_000_000.0
        self.assertAlmostEqual(result['cabinetPpm'][0], expected_ppm, places=4)

