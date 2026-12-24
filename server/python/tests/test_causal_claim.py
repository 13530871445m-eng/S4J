import sys
import unittest
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parents[2]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from causal_service import DO_METHOD, heuristic_twin_network


class CausalClaimTest(unittest.TestCase):
    def test_heuristic_counterfactual_is_labeled_as_do_intervention(self):
        result = heuristic_twin_network('L4', 1, 0, 'accident', {})
        self.assertEqual(result['method'], DO_METHOD)
        self.assertNotIn('Balke', result['citation'])
        self.assertTrue(any('Twin Network' in item for item in result['limitations']))
        self.assertTrue(any('不能解释为事故发生概率' in item for item in result['limitations']))


if __name__ == '__main__':
    unittest.main()
