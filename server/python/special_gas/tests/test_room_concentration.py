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

    def test_split_exhaust_fields_conserve_mass_and_scrubber_partition(self):
        payload = self.base()
        payload.update({
            'levFlowM3S': 0.4,
            'roomExhaustFlowM3S': 0.2,
            'tailGasRemovalEfficiency': 0.75,
            'molarMassKgMol': 0.028,
            'temperatureK': 298.15,
            'pressurePa': 101325.0
        })
        result = simulate_two_zone(payload)
        last = -1
        self.assertAlmostEqual(
            result['exhaustedMassKg'][last],
            result['levExhaustedMassKg'][last] + result['roomExhaustedMassKg'][last],
            places=12
        )
        self.assertAlmostEqual(
            result['levExhaustedMassKg'][last],
            result['scrubbedMassKg'][last] + result['stackReleaseMassKg'][last],
            places=12
        )
        self.assertLess(max(abs(value) for value in result['massBalanceResidualKg']), 1e-9)

    def test_zero_lev_escapes_release_into_the_room(self):
        payload = self.base()
        payload.update({'levFlowM3S': 0.0, 'exhaustFlowM3S': 0.0, 'mixingFlowM3S': 0.0})
        result = simulate_two_zone(payload)
        self.assertGreater(result['roomPpm'][-1], 0.0)
        self.assertAlmostEqual(result['cabinetPpm'][-1], 0.0, places=10)

    def test_shutdown_ramp_stops_release_and_aligns_to_the_close_instant(self):
        payload = self.base()
        payload.update({
            'durationSeconds': 6.0,
            'timeStepSeconds': 1.0,
            'shutdownCommandSeconds': 2.0,
            'shutdownCompleteSeconds': 4.0,
            'levFlowM3S': 0.0,
            'exhaustFlowM3S': 0.0,
            'mixingFlowM3S': 0.0
        })
        result = simulate_two_zone(payload)
        self.assertIn(4.0, result['timeSeconds'])
        after = [mass for time, mass in zip(result['timeSeconds'], result['releasedMassKg']) if time >= 4.0]
        self.assertAlmostEqual(after[-1], after[0], places=12)
        self.assertEqual(result['shutdownTimeSeconds'], 4.0)

