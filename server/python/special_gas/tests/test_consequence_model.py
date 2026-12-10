import unittest
from special_gas.consequence_model import evaluate_consequence


class ConsequenceModelTest(unittest.TestCase):
    def test_missing_threshold_reference_is_data_insufficient(self):
        result = evaluate_consequence({'materialId': 'chlorine-v1', 'concentrationPpm': 10})
        self.assertEqual(result['status'], 'data-insufficient')

    def test_threshold_crossing_keeps_source_reference(self):
        result = evaluate_consequence({
            'materialId': 'hydrogen-v1',
            'concentrationPpm': 50000,
            'thresholdReferences': [{'id': 'hydrogen-flammable-lower', 'label': 'lower flammability', 'valuePpm': 40000, 'sourceRef': 'osha-hydrogen', 'sourceLocator': 'flammability'}]
        })
        self.assertEqual(result['status'], 'complete')
        self.assertTrue(result['thresholdCrossings'][0]['crossed'])
        self.assertEqual(result['thresholdCrossings'][0]['sourceRef'], 'osha-hydrogen')

