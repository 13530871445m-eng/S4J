import unittest
from special_gas.consequence_model import evaluate_consequence


class ConsequenceModelTest(unittest.TestCase):
    def test_missing_threshold_reference_is_data_insufficient(self):
        result = evaluate_consequence({'materialId': 'chlorine-v1', 'concentrationPpm': 10})
        self.assertEqual(result['status'], 'data-insufficient')

    def test_threshold_crossing_keeps_source_reference_for_scalar_compat(self):
        result = evaluate_consequence({
            'materialId': 'hydrogen-v1',
            'concentrationPpm': 50000,
            'thresholdReferences': [{
                'id': 'hydrogen-flammable-lower',
                'label': 'lower flammability',
                'valuePpm': 40000,
                'sourceRef': 'osha-hydrogen',
                'sourceLocator': 'flammability'
            }]
        })
        self.assertEqual(result['status'], 'complete')
        crossing = result['thresholdCrossings'][0]
        self.assertTrue(crossing['crossed'])
        self.assertEqual(crossing['sourceRef'], 'osha-hydrogen')
        self.assertAlmostEqual(crossing['peakObservedPpm'], 50000.0)
        self.assertIsNone(crossing['timeSeconds'])

    def test_linear_interpolation_crossing_time_and_duration_by_zone(self):
        series = [
            {'timeSeconds': 0.0, 'cabinetPpm': 0.0, 'roomPpm': 0.0},
            {'timeSeconds': 2.0, 'cabinetPpm': 200.0, 'roomPpm': 4.0},
            {'timeSeconds': 4.0, 'cabinetPpm': 400.0, 'roomPpm': 12.0},
            {'timeSeconds': 6.0, 'cabinetPpm': 100.0, 'roomPpm': 4.0},
        ]
        references = [
            {
                'id': 'chlorine-idlh',
                'label': 'Chlorine IDLH',
                'valuePpm': 10.0,
                'sourceRef': 'niosh-npg',
                'sourceLocator': 'Chlorine IDLH 10 ppm'
            },
            {
                'id': 'chlorine-aegl-3',
                'label': 'Chlorine AEGL-3',
                'valuePpm': 20.0,
                'sourceRef': 'epa-aegl-tsds',
                'sourceLocator': 'Chlorine AEGL-3 20 ppm'
            },
        ]

        room_result = evaluate_consequence({
            'materialId': 'chlorine-v1',
            'zone': 'room',
            'series': series,
            'concentrationPpm': 12.0,
            'thresholdReferences': references,
        })
        self.assertEqual(room_result['status'], 'complete')
        self.assertEqual(room_result['zone'], 'room')
        idlh = room_result['thresholdCrossings'][0]
        aegl3 = room_result['thresholdCrossings'][1]

        # roomPpm rises linearly from 4 at t=2 to 12 at t=4 -> hits 10 at t = 2 + (6/8)*2 = 3.5
        # then falls linearly from 12 at t=4 to 4 at t=6 -> drops below 10 at t = 4 + (2/8)*2 = 4.5
        # duration above = (4.0 - 3.5) + (4.5 - 4.0) = 1.0 s
        self.assertTrue(idlh['crossed'])
        self.assertAlmostEqual(idlh['timeSeconds'], 3.5, places=6)
        self.assertAlmostEqual(idlh['peakObservedPpm'], 12.0, places=6)
        self.assertAlmostEqual(idlh['durationAboveSeconds'], 1.0, places=6)

        self.assertFalse(aegl3['crossed'])
        self.assertIsNone(aegl3['timeSeconds'])
        self.assertAlmostEqual(aegl3['peakObservedPpm'], 12.0, places=6)
        self.assertAlmostEqual(aegl3['durationAboveSeconds'], 0.0, places=6)

        cabinet_result = evaluate_consequence({
            'materialId': 'chlorine-v1',
            'zone': 'cabinet',
            'series': series,
            'thresholdReferences': [references[0]],
        })
        cab_idlh = cabinet_result['thresholdCrossings'][0]
        # cabinetPpm rises linearly 0->200 over 0..2s -> hits 10 at t=0.1s, stays >= 10 through t=6.0s
        self.assertTrue(cab_idlh['crossed'])
        self.assertAlmostEqual(cab_idlh['timeSeconds'], 0.1, places=6)
        self.assertAlmostEqual(cab_idlh['peakObservedPpm'], 400.0, places=6)
        self.assertAlmostEqual(cab_idlh['durationAboveSeconds'], 5.9, places=6)


if __name__ == '__main__':
    unittest.main()
