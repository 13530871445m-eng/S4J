import random
import sys
import types
import unittest
from pathlib import Path
from unittest import mock

SERVER_DIR = Path(__file__).resolve().parents[2]
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

import causal_structural_learning as csl
import gnn_train_bridge as gnn_bridge
import trend_service


class TrendServiceP0Test(unittest.TestCase):
    def test_fit_arima_and_forecast_request_respect_steps_intervals_and_non_negative(self):
        import pandas as pd

        years = list(range(2014, 2024))
        # Strongly declining counts to exercise non-negative truncation
        counts = [25, 22, 18, 15, 11, 8, 5, 3, 2, 1]
        series = pd.Series(counts, index=pd.PeriodIndex(years, freq='Y'))

        arima_res = trend_service.fit_arima(series, steps=5)
        self.assertEqual(len(arima_res['forecast']), 5)
        self.assertEqual(arima_res['steps'], 5)
        self.assertIn('confidence_intervals', arima_res)
        self.assertEqual(len(arima_res['confidence_intervals']['80']), 5)
        self.assertEqual(len(arima_res['confidence_intervals']['95']), 5)
        for idx in range(5):
            self.assertGreaterEqual(arima_res['forecast'][idx], 0.0)
            ci80 = arima_res['confidence_intervals']['80'][idx]
            ci95 = arima_res['confidence_intervals']['95'][idx]
            self.assertGreaterEqual(ci80['lower'], 0.0)
            self.assertGreaterEqual(ci95['lower'], 0.0)
            self.assertLessEqual(ci80['lower'], ci80['upper'])
            self.assertLessEqual(ci95['lower'], ci95['upper'])
            self.assertLessEqual(ci95['lower'], ci80['lower'] + 1e-9)
            self.assertGreaterEqual(ci95['upper'] + 1e-9, ci80['upper'])

        req_res = trend_service.forecast_request({'years': years, 'counts': counts, 'steps': 5})
        self.assertEqual(req_res['steps'], 5)
        self.assertEqual(len(req_res['holt_winters']), 5)
        self.assertTrue(all(x >= 0.0 for x in req_res['holt_winters']))
        if req_res['arima']:
            self.assertEqual(len(req_res['arima']), 5)
            self.assertTrue(all(x >= 0.0 for x in req_res['arima']))
        self.assertEqual(len(req_res['confidence_intervals']['95']), 5)

    def test_short_series_sma_fallback_respects_steps(self):
        res = trend_service.forecast_request({'years': [2021, 2022, 2023], 'counts': [4, 2, 0], 'steps': 6})
        self.assertEqual(res['status'], 'degraded')
        self.assertEqual(len(res['sma']), 6)
        self.assertTrue(all(x >= 0.0 for x in res['sma']))
        self.assertEqual(len(res['confidence_intervals']['80']), 6)


class CausalStructuralLearningP0Test(unittest.TestCase):
    def test_build_dataframe_uses_accimap_causes_not_discarded(self):
        accidents = [
            {'死亡人数': 1, '受伤人数': 2, 'accimapCauses': [1, 12, 27]},
            {'死亡人数': 0, '受伤人数': 1, 'accimapCauseRecords': [{'levelId': 5}, {'levelId': 2}]},
            {'死亡人数': 0, '受伤人数': 0, 'accimapCauses': []},
        ]
        df = csl.build_dataframe_from_accidents(accidents)
        self.assertEqual(df.loc[0, 'L6'], 1)
        self.assertEqual(df.loc[0, 'L4'], 1)
        self.assertEqual(df.loc[0, 'L1'], 1)
        self.assertEqual(df.loc[0, 'L5'], 0)
        self.assertEqual(df.loc[1, 'L5'], 1)
        self.assertEqual(df.loc[1, 'L2'], 1)
        self.assertEqual(df.loc[2, 'L1'], 0)

    def test_discrete_ci_test_runs_on_binary_accimap_levels(self):
        rng = random.Random(20260714)
        accidents = []
        for _ in range(220):
            l6 = 1 if rng.random() < 0.45 else 0
            l5 = 1 if rng.random() < (0.85 if l6 else 0.15) else 0
            l4 = 1 if rng.random() < (0.85 if l5 else 0.15) else 0
            l3 = 1 if rng.random() < (0.8 if l4 else 0.2) else 0
            l2 = 1 if rng.random() < (0.8 if l3 else 0.2) else 0
            l1 = 1 if rng.random() < (0.85 if l2 else 0.2) else 0
            causes = []
            if l6: causes.append(1)
            if l5: causes.append(7)
            if l4: causes.append(11)
            if l3: causes.append(18)
            if l2: causes.append(24)
            if l1: causes.append(27)
            if not causes:
                causes.append(27)
            accidents.append({'死亡人数': l1 * 2, '受伤人数': l2, 'accimapCauses': causes})

        result = csl.learn_structure(accidents)
        self.assertEqual(result['structure_source'], 'data-driven')
        self.assertEqual(result['sample_size'], 220)
        self.assertEqual([n['id'] for n in result['nodes']], csl.ACCIMAP_LEVELS)
        # Verify discrete test (g_sq / gsq / chisq), never Gaussian fisherz
        self.assertNotIn('fisherz', result['method'].lower())
        self.assertTrue(
            any(tok in result['method'].lower() for tok in ('g_sq', 'gsq', 'chisq', 'chi_square')),
            f"Expected discrete CI test in method, got: {result['method']}"
        )

    def test_causallearn_discrete_dispatch_uses_gsq_and_bdeu(self):
        import numpy as np
        import pandas as pd

        calls = {}

        class _FakeGraph:
            def __init__(self, n):
                self.graph = np.zeros((n, n), dtype=int)
                if n >= 2:
                    self.graph[0, 1] = -1
                    self.graph[1, 0] = 1

        class _FakeCG:
            def __init__(self, n):
                self.G = _FakeGraph(n)

        def fake_pc(data, alpha=0.05, indep_test='fisherz', show_progress=False):
            calls['pc_indep_test'] = indep_test
            return _FakeCG(data.shape[1])

        def fake_ges(data, score_func='local_score_BIC'):
            calls['ges_score_func'] = score_func
            return {'G': _FakeGraph(data.shape[1])}

        fake_pc_mod = types.ModuleType('causallearn.search.ConstraintBased.PC')
        fake_pc_mod.pc = fake_pc
        fake_ges_mod = types.ModuleType('causallearn.search.ScoreBased.GES')
        fake_ges_mod.ges = fake_ges

        df = pd.DataFrame({
            'deaths': [1, 2, 0, 3] * 10,
            'injuries': [0, 1, 2, 0] * 10,
            'L1': [1, 0, 1, 0] * 10,
            'L2': [1, 1, 0, 0] * 10,
            'L3': [0, 1, 0, 1] * 10,
            'L4': [1, 0, 0, 1] * 10,
            'L5': [0, 0, 1, 1] * 10,
            'L6': [1, 1, 1, 0] * 10,
        })
        fake_modules = {
            'causallearn': types.ModuleType('causallearn'),
            'causallearn.search': types.ModuleType('causallearn.search'),
            'causallearn.search.ConstraintBased': types.ModuleType('causallearn.search.ConstraintBased'),
            'causallearn.search.ConstraintBased.PC': fake_pc_mod,
            'causallearn.search.ScoreBased': types.ModuleType('causallearn.search.ScoreBased'),
            'causallearn.search.ScoreBased.GES': fake_ges_mod,
        }
        with mock.patch.dict(sys.modules, fake_modules):
            nodes, edges, method_detail, _lims, source = csl.learn_dag_data_driven(df)

        self.assertEqual(source, 'data-driven')
        self.assertEqual(calls['pc_indep_test'], 'gsq')
        self.assertEqual(calls['ges_score_func'], 'local_score_BDeu')
        self.assertEqual([n['id'] for n in nodes], csl.ACCIMAP_LEVELS)
        self.assertEqual(len(edges), 1)
        self.assertIn('gsq', method_detail)


class GnnTrainBridgeNoLeakageTest(unittest.TestCase):
    def test_split_first_fixed_seed_and_no_val_leakage_to_synthetic(self):
        real_graphs = [{'accident_id': f'acc-{i}', 'edges': []} for i in range(20)]
        seen_inputs = []

        def fake_generate(graphs, num_synthetic=0):
            seen_inputs.append([g['accident_id'] for g in graphs])
            return [{'accident_id': f'syn-{k}', 'source': graphs[k % len(graphs)]['accident_id']} for k in range(num_synthetic)]

        first = gnn_bridge.split_real_graphs_and_augment(
            real_graphs, synthetic_count=30, generate_fn=fake_generate, seed=20260714
        )
        second = gnn_bridge.split_real_graphs_and_augment(
            real_graphs, synthetic_count=30, generate_fn=fake_generate, seed=20260714
        )

        # Fixed seed determinism
        self.assertEqual(first['train_real_indices'], second['train_real_indices'])
        self.assertEqual(first['val_real_indices'], second['val_real_indices'])

        # 8:2 split, strictly disjoint
        self.assertEqual(len(first['train_real_graphs']), 16)
        self.assertEqual(len(first['val_real_graphs']), 4)
        self.assertFalse(first['split_overlap'])

        train_ids = {g['accident_id'] for g in first['train_real_graphs']}
        val_ids = {g['accident_id'] for g in first['val_real_graphs']}
        self.assertTrue(train_ids.isdisjoint(val_ids))

        # Synthetic generator received ONLY train_real, ZERO val_real graphs
        self.assertEqual(set(seen_inputs[0]), train_ids)
        self.assertTrue(set(seen_inputs[0]).isdisjoint(val_ids))
        for syn in first['synthetic_graphs']:
            self.assertNotIn(syn['source'], val_ids)


if __name__ == '__main__':
    unittest.main()
