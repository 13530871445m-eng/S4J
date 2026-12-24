import sys
import unittest
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parents[2]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bn_common import (
    ACCIDENT_TARGET_LIMITATION,
    build_bn_model,
    query_marginal_posteriors,
)


class _Result:
    def __init__(self, variable):
        self.state_names = {variable: [0, 1]}
        self.values = [0.25, 0.75]


class _JointInfer:
    def __init__(self):
        self.calls = []

    def query(self, variables, evidence, show_progress=False):
        self.calls.append(list(variables))
        if len(variables) != 1:
            raise TypeError('joint distribution cannot be zipped as scalar probabilities')
        return _Result(variables[0])


class MarginalQueryTest(unittest.TestCase):
    def test_each_variable_is_queried_on_its_own(self):
        infer = _JointInfer()
        posteriors = query_marginal_posteriors(infer, {'L1': 1}, ['accident', 'L2'])
        self.assertEqual(infer.calls, [['accident'], ['L2']])
        self.assertEqual(posteriors['accident'][1], 0.75)
        self.assertEqual(posteriors['L2'][0], 0.25)

    def test_two_variable_inference_returns_marginals(self):
        try:
            from pgmpy.inference import VariableElimination
        except ImportError:
            self.skipTest('pgmpy is not installed')
        from bn_common import inference

        model = {
            'nodes': ['A', 'B'],
            'edges': [['A', 'B']],
            'cpds': {
                'A': {
                    'states': [0, 1],
                    'values': [[0.2], [0.8]],
                    'state_names': {'A': [0, 1]},
                },
                'B': {
                    'states': [0, 1],
                    'values': [[0.9, 0.3], [0.1, 0.7]],
                    'evidence': ['A'],
                    'evidence_card': [2],
                    'state_names': {'A': [0, 1], 'B': [0, 1]},
                },
            },
        }
        result = inference(model, {}, ['A', 'B'])
        self.assertEqual(result['status'], 'ok')
        self.assertAlmostEqual(result['posteriors']['A'][1], 0.8, places=6)
        self.assertAlmostEqual(result['posteriors']['B'][1], 0.58, places=6)
        self.assertIn(ACCIDENT_TARGET_LIMITATION, result['limitations'])

    def test_fitted_model_records_constant_accident_target(self):
        result = build_bn_model(
            [{'accimapCauses': [1]}],
            cause_config=[{'num': 1, 'levelId': 1, 'label': '测试原因'}],
        )
        self.assertIn(ACCIDENT_TARGET_LIMITATION, result.get('limitations', []))


if __name__ == '__main__':
    unittest.main()
