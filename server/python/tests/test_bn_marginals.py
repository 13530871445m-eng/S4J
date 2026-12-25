import random
import sys
import unittest
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parents[2]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bn_common import (
    ACCIDENT_TARGET_LIMITATION,
    CONDITIONAL_SEVERITY_LIMITATION,
    TARGET_NODE,
    build_accimap_edge_constraints,
    build_bn_model,
    infer_severity_grade,
    mpe,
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
        posteriors = query_marginal_posteriors(infer, {'L1': 1}, ['severity', 'L2'])
        self.assertEqual(infer.calls, [['severity'], ['L2']])
        self.assertEqual(posteriors['severity'][1], 0.75)
        self.assertEqual(posteriors['L2'][0], 0.25)

    def test_two_variable_inference_returns_marginals(self):
        try:
            from pgmpy.inference import VariableElimination  # noqa: F401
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

    def test_severity_target_replaces_constant_accident_and_filters_empty_records(self):
        accidents = [
            {'accimapCauses': [1, 27], '事故等级': '一般事故'},
            {'accimapCauses': [11, 27], '死亡人数': 5},
            {'accimapCauses': [24, 29], '死亡人数': 12},
            {'accimapCauses': [], '事故等级': '一般事故'},
            {'事故等级': '较大事故'},
        ]
        cause_cfg = [
            {'num': 1, 'levelId': 6, 'label': '政策执行'},
            {'num': 11, 'levelId': 4, 'label': '企业管理'},
            {'num': 24, 'levelId': 2, 'label': '违规操作'},
            {'num': 27, 'levelId': 1, 'label': '物料控制'},
            {'num': 29, 'levelId': 1, 'label': '设备故障'},
        ]
        result = build_bn_model(accidents, cause_config=cause_cfg)
        self.assertEqual(result['status'], 'ok')
        self.assertIn(TARGET_NODE, result['nodes'])
        self.assertNotIn('accident', result['nodes'])
        self.assertEqual(result['sample_size'], 3)
        self.assertEqual(result['raw_sample_size'], 5)
        self.assertEqual(result['filtered_empty_records'], 2)
        self.assertIn(CONDITIONAL_SEVERITY_LIMITATION, result.get('limitations', []))
        self.assertEqual(result['cpds']['severity']['states'], [0, 1, 2, 3])

        # Backward compatibility: legacy 'accident' query in MPE maps cleanly to 'severity'
        mpe_res = mpe(result, {'L1': 1}, ['L1', 'L2', 'C27', 'accident'])
        self.assertEqual(mpe_res['status'], 'ok')
        self.assertIn('severity', mpe_res['mpe'])

    def test_data_driven_structure_enforces_accimap_hierarchy_blacklist_whitelist(self):
        try:
            import pgmpy  # noqa: F401
            import pandas  # noqa: F401
        except ImportError:
            self.skipTest('pgmpy/pandas not installed')

        rng = random.Random(20260714)
        cause_cfg = [
            {'num': 1, 'levelId': 6, 'label': 'L6原因'},
            {'num': 7, 'levelId': 5, 'label': 'L5原因'},
            {'num': 11, 'levelId': 4, 'label': 'L4原因'},
            {'num': 18, 'levelId': 3, 'label': 'L3原因'},
            {'num': 24, 'levelId': 2, 'label': 'L2原因'},
            {'num': 27, 'levelId': 1, 'label': 'L1原因'},
        ]
        accidents = []
        for _ in range(220):
            causes = []
            l6 = rng.random() < 0.4
            if l6:
                causes.append(1)
            l4 = rng.random() < (0.8 if l6 else 0.2)
            if l4:
                causes.append(11)
            l2 = rng.random() < (0.85 if l4 else 0.25)
            if l2:
                causes.append(24)
            l1 = rng.random() < (0.9 if l2 else 0.3)
            if l1:
                causes.append(27)
            if not causes:
                causes.append(27)
            deaths = 12 if (l1 and l4 and rng.random() < 0.6) else (4 if l1 else 0)
            accidents.append({'accimapCauses': causes, '死亡人数': deaths})
        # Include empty records to confirm filtering still preserves >=200 coded records
        accidents.extend([{'accimapCauses': []}, {}] * 10)

        model = build_bn_model(accidents, cause_config=cause_cfg)
        self.assertEqual(model['status'], 'ok')
        self.assertEqual(model['structure_source'], 'data-driven')
        self.assertEqual(model['sample_size'], 220)
        self.assertEqual(model['filtered_empty_records'], 20)

        white_list, black_list = build_accimap_edge_constraints(cause_cfg, target_node='severity')
        white_set = set(white_list)
        black_set = set(black_list)
        for u, v in model['edges']:
            self.assertIn((u, v), white_set, f'Edge ({u} -> {v}) violates AcciMap whitelist')
            self.assertNotIn((u, v), black_set, f'Edge ({u} -> {v}) in AcciMap blacklist')
            self.assertNotEqual(u, 'severity')
            self.assertFalse(u.startswith('C') and v.startswith('L'), f'Forbidden C->L edge: {u}->{v}')

    def test_infer_severity_grade_decree_493(self):
        self.assertEqual(infer_severity_grade({'死亡人数': 0}), 0)
        self.assertEqual(infer_severity_grade({'死亡人数': 3}), 1)
        self.assertEqual(infer_severity_grade({'死亡人数': 10}), 2)
        self.assertEqual(infer_severity_grade({'死亡人数': 30}), 3)
        self.assertEqual(infer_severity_grade({'经济损失': '1亿元'}), 3)
        self.assertEqual(infer_severity_grade({'事故等级': '重大事故'}), 2)


if __name__ == '__main__':
    unittest.main()
