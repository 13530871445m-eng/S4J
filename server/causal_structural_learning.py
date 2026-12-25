"""
SCM（结构因果模型）—— 结构发现与反事实（v1.2 A9 + P0 离散条件独立检验纠偏）

职责:
  - 从数据中学习因果 DAG，支持反事实推断
  - 与 bn_common.py 的明确分工:
    * SCM: 因果发现（离散 PC / PC ∩ GES）+ 反事实（do-calculus）
    * BN:  在给定 DAG 结构下拟合 CPDs，做证据推断与 do-intervention
  - 两者结构学习算法不同（PC+GES vs HillClimbSearch+BIC），不可混淆

结构学习:
  - 纯二元 AcciMap 层级（L1..L6）采用离散条件独立性检验（G-sq / Chi-sq）与离散 BDeu 评分，
    避免对二元 0/1 变量套用高斯 Fisher-Z 检验与高斯 BIC 评分
  - causal-learn 可用时优先 PC(gsq/chisq) ∩ GES(local_score_BDeu)
  - causal-learn 未安装且 pgmpy 可用时，回退至 pgmpy 离散 PC(g_sq/chi_square)
  - 样本量 < SMALL_SAMPLE_THRESHOLDS['scm']（默认 200）或依赖不可用时，使用专家先验链式结构

参考:
  - Pearl, J. (2009). Causality. Cambridge University Press.
  - Spirtes, P., Glymour, C., & Scheines, R. (2000). Causation, Prediction, and Search. MIT Press.
  - Chickering, D. M. (2002). Optimal structure identification with greedy search. JMLR, 3, 507-554.
  - Triantafillou, S., & Tsamardinos, I. (2015). Constraint-based causal discovery from multiple interventions over multiple variable types. ML, 101, 135-169.
"""
import sys
import json
import os
import warnings

# v1.2（A7）：使用集中阈值配置，与 bn_common.py / gnn_train_bridge.py 一致
from algo_thresholds import get_threshold

# ACCIMAP 6 层专家先验链式结构 (L6→L5→...→L1)
EXPERT_PRIOR_CHAIN = [
    {'from': 'L6', 'to': 'L5', 'type': 'directed'},
    {'from': 'L5', 'to': 'L4', 'type': 'directed'},
    {'from': 'L4', 'to': 'L3', 'type': 'directed'},
    {'from': 'L3', 'to': 'L2', 'type': 'directed'},
    {'from': 'L2', 'to': 'L1', 'type': 'directed'},
]
ACCIMAP_LEVELS = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6']

# 对应 shared/config/accimapLevels.js SECONDARY_CAUSES（1..30 -> levelId）
DEFAULT_CAUSE_TO_LEVEL = {
    1: 6, 2: 6, 3: 6, 4: 6, 5: 6, 6: 6,
    7: 5, 8: 5, 9: 5, 10: 5,
    11: 4, 12: 4, 13: 4, 14: 4, 15: 4, 16: 4, 17: 4,
    18: 3, 19: 3, 20: 3, 21: 3, 22: 3,
    23: 2, 24: 2, 25: 2, 26: 2,
    27: 1, 28: 1, 29: 1, 30: 1,
}

CITATION = {
    'method': 'Discrete PC (G-sq / Chi-sq, Spirtes & Glymour 1991) + GES (BDeu, Chickering 2002), default edge set = PC ∩ GES intersection (Triantafillou & Tsamardinos 2015 ensemble causal discovery)',
    'references': [
        'Spirtes, P., Glymour, C., & Scheines, R. (1991). From probability to causality. Philosophical Studies, 64(1), 1-36.',
        'Chickering, D. M. (2002). Optimal structure identification with greedy search. JMLR, 3, 507-554.',
        'Pearl, J. (2009). Causality (2nd ed.). Cambridge University Press.',
        'Triantafillou, S., & Tsamardinos, I. (2015). Constraint-based causal discovery from multiple interventions over multiple variable types. Machine Learning, 101, 135-169.',
    ],
    'doi': ['10.1093/biomet/82.4.669', '10.1007/s10994-015-5510-4'],
}

LIMITATIONS_DATA_DRIVEN = [
    '因果发现基于观察数据的离散条件独立性检验（G-sq / Chi-sq），结果为马尔可夫等价类（CPDAG），部分边方向可能不确定。',
    '样本量 <200 时统计功效弱，DAG 结构不稳定，结果属探索性而非结论性。',
    '未观测的混杂因素可能导致虚假因果边。',
    '默认采用 PC ∩ GES 交集策略（当 GES 可用时）：提升边集稳健性（参考 Triantafillou & Tsamardinos 2015）。',
    '边集合并策略可通过环境变量 SCM_EDGE_MERGE 切换（intersection | support_no_contradict | union）。',
]

LIMITATIONS_EXPERT_PRIOR = [
    '样本量不足或离散因果发现库不可用，采用专家先验链式结构（AcciMap L6→L5→...→L1）。',
    '该结构为领域知识假设，未经数据验证。',
]


def build_expert_prior_dag():
    """构建专家先验链式 DAG"""
    nodes = [{'id': lvl, 'label': f'AcciMap {lvl}'} for lvl in ACCIMAP_LEVELS]
    return nodes, EXPERT_PRIOR_CHAIN


def _parse_cause_num(item):
    if isinstance(item, bool) or item is None:
        return None
    if isinstance(item, int):
        return item
    if isinstance(item, float) and item.is_integer():
        return int(item)
    if isinstance(item, str):
        text = item.strip()
        if text.upper().startswith('C') and text[1:].isdigit():
            return int(text[1:])
        if text.isdigit():
            return int(text)
        return None
    if isinstance(item, dict):
        return _parse_cause_num(item.get('num') if item.get('num') is not None else item.get('causeNum'))
    return None


def _extract_level_ids(acc, cause_to_level=None):
    """提取单条事故的 AcciMap 层级集合（优先 accimapCauseRecords，完整兼容 accimapCauses 回退）"""
    if not isinstance(acc, dict):
        return set()
    mapping = cause_to_level or DEFAULT_CAUSE_TO_LEVEL
    level_ids = set()

    cause_records = acc.get('accimapCauseRecords', []) or []
    for r in cause_records:
        if not isinstance(r, dict):
            continue
        lid = r.get('levelId')
        if lid is not None and str(lid).isdigit():
            lid_int = int(lid)
            if 1 <= lid_int <= 6:
                level_ids.add(lid_int)
                continue
        num = _parse_cause_num(r)
        if num in mapping:
            level_ids.add(int(mapping[num]))

    causes = acc.get('accimapCauses', []) or []
    for item in causes:
        if isinstance(item, dict) and item.get('levelId') is not None and str(item.get('levelId')).isdigit():
            lid_int = int(item['levelId'])
            if 1 <= lid_int <= 6:
                level_ids.add(lid_int)
                continue
        num = _parse_cause_num(item)
        if num in mapping:
            level_ids.add(int(mapping[num]))

    return level_ids


def build_dataframe_from_accidents(accidents, cause_to_level=None):
    """从事故数据构建 DataFrame（死亡、受伤、AcciMap L1..L6 二元层级激活）"""
    try:
        import pandas as pd
    except ImportError:
        return None
    rows = []
    for acc in (accidents or []):
        row = {
            'deaths': float(acc.get('死亡人数', acc.get('deaths', 0)) or 0),
            'injuries': float(acc.get('受伤人数', acc.get('injuries', 0)) or 0),
        }
        level_ids = _extract_level_ids(acc, cause_to_level=cause_to_level)
        for i, lvl in enumerate(ACCIMAP_LEVELS, start=1):
            row[lvl] = 1 if i in level_ids else 0
        rows.append(row)
    return pd.DataFrame(rows)


def _extract_edges_from_adj(adj_matrix, cols, algo_name='PC'):
    """从 causallearn 邻接矩阵提取边（统一去重，修复 B3 不对称问题）。"""
    edges = []
    n = len(cols)
    seen_directed = set()
    seen_undirected = set()

    for i in range(n):
        for j in range(i + 1, n):
            v = adj_matrix[i][j]
            w = adj_matrix[j][i]
            if v == -1 and w == 1:
                key = (cols[j], cols[i])
                if key not in seen_directed:
                    edges.append({'from': cols[j], 'to': cols[i], 'type': 'directed', 'source': algo_name})
                    seen_directed.add(key)
            elif v == 1 and w == -1:
                key = (cols[i], cols[j])
                if key not in seen_directed:
                    edges.append({'from': cols[i], 'to': cols[j], 'type': 'directed', 'source': algo_name})
                    seen_directed.add(key)
            elif v == 1 and w == 1:
                key = frozenset({i, j})
                if key not in seen_undirected:
                    edges.append({'from': cols[i], 'to': cols[j], 'type': 'undirected', 'source': algo_name})
                    seen_undirected.add(key)
    return edges


def extract_edges_from_pc(cg, cols):
    """从 PC 算法的 CausalGraph 提取边"""
    return _extract_edges_from_adj(cg.G.graph, cols, algo_name='PC')


def extract_edges_from_ges(ges_result, cols):
    """从 GES 算法结果提取边"""
    g = ges_result.G if hasattr(ges_result, 'G') else ges_result.get('G')
    adj = g.graph if hasattr(g, 'graph') else g
    return _extract_edges_from_adj(adj, cols, algo_name='GES')


def _extract_edges_from_pgmpy_pdag(pdag, algo_name='PC(pgmpy)'):
    """从 pgmpy PDAG / DAG 提取有向与无向边"""
    edges = []
    seen_directed = set()
    seen_undirected = set()

    directed_iter = getattr(pdag, 'directed_edges', None)
    undirected_iter = getattr(pdag, 'undirected_edges', None)
    if directed_iter is not None or undirected_iter is not None:
        for u, v in (directed_iter or []):
            key = (str(u), str(v))
            if key not in seen_directed:
                edges.append({'from': str(u), 'to': str(v), 'type': 'directed', 'source': algo_name})
                seen_directed.add(key)
        for u, v in (undirected_iter or []):
            pair = frozenset({str(u), str(v)})
            if pair not in seen_undirected and (str(u), str(v)) not in seen_directed and (str(v), str(u)) not in seen_directed:
                edges.append({'from': str(u), 'to': str(v), 'type': 'undirected', 'source': algo_name})
                seen_undirected.add(pair)
        return edges

    for u, v in pdag.edges():
        if pdag.has_edge(v, u):
            pair = frozenset({str(u), str(v)})
            if pair not in seen_undirected:
                edges.append({'from': str(u), 'to': str(v), 'type': 'undirected', 'source': algo_name})
                seen_undirected.add(pair)
        else:
            key = (str(u), str(v))
            if key not in seen_directed:
                edges.append({'from': str(u), 'to': str(v), 'type': 'directed', 'source': algo_name})
                seen_directed.add(key)
    return edges


def _edge_key(edge):
    return frozenset({edge['from'], edge['to']})


def merge_edges(pc_edges, ges_edges, strategy='intersection'):
    """合并 PC 和 GES 的边集。"""
    pc_by_pair = {_edge_key(e): e for e in pc_edges}
    ges_by_pair = {_edge_key(e): e for e in ges_edges}

    merged = []
    if strategy == 'intersection':
        for pair, pc_e in pc_by_pair.items():
            if pair in ges_by_pair:
                merged.append({
                    'from': pc_e['from'],
                    'to': pc_e['to'],
                    'type': pc_e['type'],
                    'source': 'PC∩GES'
                })
    elif strategy == 'support_no_contradict':
        for pair, pc_e in pc_by_pair.items():
            merged.append({
                'from': pc_e['from'],
                'to': pc_e['to'],
                'type': pc_e['type'],
                'source': 'PC'
            })
        for pair, ges_e in ges_by_pair.items():
            if pair not in pc_by_pair:
                merged.append({
                    'from': ges_e['from'],
                    'to': ges_e['to'],
                    'type': ges_e['type'],
                    'source': 'GES(support)'
                })
    elif strategy == 'union':
        seen = set()
        for pair, pc_e in pc_by_pair.items():
            merged.append({
                'from': pc_e['from'],
                'to': pc_e['to'],
                'type': pc_e['type'],
                'source': 'PC'
            })
            seen.add(pair)
        for pair, ges_e in ges_by_pair.items():
            if pair not in seen:
                merged.append({
                    'from': ges_e['from'],
                    'to': ges_e['to'],
                    'type': ges_e['type'],
                    'source': 'GES'
                })
    else:
        raise ValueError(f'Unknown edge merge strategy: {strategy}')

    return merged


def _is_binary_discrete_df(df):
    """判断 DataFrame 是否为纯二元/离散整数特征"""
    if df is None or df.empty:
        return False
    for col in df.columns:
        unique_vals = set(df[col].dropna().unique().tolist())
        if not unique_vals.issubset({0, 1, 0.0, 1.0}):
            return False
    return True


def _prepare_learning_frame(df):
    """
    若 df 包含 AcciMap L1..L6 层级列，则聚焦纯二元 AcciMap 层级列进行离散因果发现；
    否则按原 DataFrame 判断离散/连续类型。
    """
    all_cols = df.columns.tolist()
    if all(lvl in all_cols for lvl in ACCIMAP_LEVELS):
        work_df = df[ACCIMAP_LEVELS].astype(int)
        return work_df, True
    if _is_binary_discrete_df(df):
        return df.astype(int), True
    return df, False


def _run_pgmpy_discrete_pc(active_df, all_cols, limitations):
    """当 causal-learn 不可用时，使用 pgmpy 离散 PC (g_sq / chi_square) 兜底"""
    from pgmpy.estimators import PC as PgmpyPC

    ci_used = 'g_sq'
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', FutureWarning)
        estimator = PgmpyPC(active_df)
        try:
            pdag = estimator.estimate(
                variant='stable',
                ci_test='g_sq',
                return_type='pdag',
                significance_level=0.05,
                show_progress=False,
            )
        except Exception:
            ci_used = 'chi_square'
            pdag = estimator.estimate(
                variant='stable',
                ci_test='chi_square',
                return_type='pdag',
                significance_level=0.05,
                show_progress=False,
            )

    edges = _extract_edges_from_pgmpy_pdag(pdag, algo_name=f'PC(pgmpy:{ci_used})')
    nodes = [{'id': c, 'label': c} for c in all_cols]
    method_detail = f'data-driven (pgmpy discrete PC, ci_test={ci_used}, edges={len(edges)})'
    limitations.append('causal-learn 未安装，已使用 pgmpy 离散 PC（G-sq/Chi-sq）执行条件独立性检验。')
    return nodes, edges, method_detail, limitations, 'data-driven', ci_used


def learn_dag_data_driven(df):
    """使用离散条件独立性检验（G-sq/Chi-sq）与离散评分学习 AcciMap DAG (样本量 >=200)。"""
    limitations = list(LIMITATIONS_DATA_DRIVEN)
    work_df, is_discrete = _prepare_learning_frame(df)
    all_cols = work_df.columns.tolist()

    # 剔除方差为 0 的常数列避免条件独立检验奇异
    active_cols = [c for c in all_cols if work_df[c].nunique(dropna=True) > 1]
    constant_cols = [c for c in all_cols if c not in active_cols]
    if constant_cols:
        limitations.append(f'以下层级在有效样本中无变化（常数列），未参与独立性检验: {", ".join(constant_cols)}。')
    if len(active_cols) < 2:
        nodes, edges = build_expert_prior_dag()
        return (
            nodes,
            edges,
            'expert-prior (insufficient non-constant binary levels)',
            limitations + ['有效变化层级少于 2 个，无法执行条件独立性检验，已降级为专家先验。'],
            'expert-prior',
        )

    active_df = work_df[active_cols]

    causallearn_available = True
    try:
        from causallearn.search.ConstraintBased.PC import pc
        from causallearn.search.ScoreBased.GES import ges
    except ImportError:
        causallearn_available = False

    if not causallearn_available:
        if is_discrete:
            try:
                nodes, edges, method_detail, limitations, source_tag, _ci = _run_pgmpy_discrete_pc(
                    active_df, all_cols, limitations
                )
                return nodes, edges, method_detail, limitations, source_tag
            except Exception as exc:
                limitations.append(f'pgmpy 离散 PC 回退失败: {exc}')
        method_detail = 'data-driven (causal-learn unavailable, fallback to expert prior)'
        nodes, edges = build_expert_prior_dag()
        return nodes, edges, method_detail, limitations + ['causal-learn 库未安装，已降级为专家先验。'], 'expert-prior'

    data = active_df.values
    cols = active_cols

    # 1. PC 算法（纯二元 AcciMap 切换离散 G-sq / Chi-sq，连续数据维持 Fisher-Z）
    ci_test = 'gsq' if is_discrete else 'fisherz'
    try:
        if is_discrete:
            try:
                cg = pc(data, alpha=0.05, indep_test='gsq', show_progress=False)
                ci_test = 'gsq'
            except Exception:
                cg = pc(data, alpha=0.05, indep_test='chisq', show_progress=False)
                ci_test = 'chisq'
        else:
            cg = pc(data, alpha=0.05, indep_test='fisherz', show_progress=False)
        pc_edges = extract_edges_from_pc(cg, cols)
    except Exception as e:
        method_detail = f'data-driven (PC failed: {e}, fallback to expert prior)'
        nodes, edges = build_expert_prior_dag()
        return nodes, edges, method_detail, limitations + [f'PC 算法失败: {e}'], 'expert-prior'

    # 2. GES 算法（离散数据用 local_score_BDeu，连续数据用 local_score_BIC）
    ges_edges = []
    ges_status = 'ok'
    ges_score = 'local_score_BDeu' if is_discrete else 'local_score_BIC'
    try:
        ges_result = ges(data, score_func=ges_score)
        ges_edges = extract_edges_from_ges(ges_result, cols)
    except Exception as e:
        ges_status = f'failed: {e}'
        limitations.append(f'GES 算法失败，仅使用 PC 结果: {e}')

    # 3. 边集合并
    requested_strategy = os.environ.get('SCM_EDGE_MERGE', 'intersection').strip().lower()
    if requested_strategy not in ('intersection', 'support_no_contradict', 'union'):
        limitations.append(f'未知 SCM_EDGE_MERGE={requested_strategy}，降级为 intersection')
        strategy = 'intersection'
    else:
        strategy = requested_strategy

    if ges_edges:
        edges = merge_edges(pc_edges, ges_edges, strategy=strategy)
        method_detail = (
            f'data-driven (PC[{ci_test}] ∩ GES[{ges_score}], strategy={strategy}, '
            f'pc_edges={len(pc_edges)}, ges_edges={len(ges_edges)}, merged={len(edges)})'
        )
    else:
        edges = pc_edges
        method_detail = f'data-driven (PC[{ci_test}] only, GES {ges_status}, strategy={strategy} unavailable)'

    nodes = [{'id': c, 'label': c} for c in all_cols]
    return nodes, edges, method_detail, limitations, 'data-driven'


def learn_structure(accidents):
    """
    因果结构学习主入口。
    先过滤无 AcciMap 编码记录，有效样本量 >= SMALL_SAMPLE_THRESHOLDS['scm']（默认 200）时
    对纯二元 AcciMap 层级执行离散条件独立性检验；否则使用专家先验链式结构。
    """
    accidents = accidents or []
    raw_sample_size = len(accidents)
    coded_accidents = [acc for acc in accidents if _extract_level_ids(acc)]
    filtered_empty_records = raw_sample_size - len(coded_accidents)
    sample_size = len(coded_accidents)
    scm_threshold = get_threshold("scm")

    extra_limitations = []
    if filtered_empty_records > 0:
        extra_limitations.append(
            f'已过滤 {filtered_empty_records} 条无 AcciMap 编码的空记录（有效样本 {sample_size}/{raw_sample_size}）。'
        )

    if sample_size >= scm_threshold:
        df = build_dataframe_from_accidents(coded_accidents)
        if df is None:
            nodes, edges = build_expert_prior_dag()
            return {
                'nodes': nodes,
                'edges': edges,
                'method': 'expert-prior (pandas unavailable)',
                'citation': CITATION,
                'limitations': LIMITATIONS_EXPERT_PRIOR + extra_limitations + ['pandas 未安装，无法数据驱动学习。'],
                'structure_source': 'expert-prior',
                'sample_size': sample_size,
                'raw_sample_size': raw_sample_size,
                'filtered_empty_records': filtered_empty_records,
            }
        nodes, edges, method_detail, limitations, structure_source = learn_dag_data_driven(df)
        return {
            'nodes': nodes,
            'edges': edges,
            'method': method_detail,
            'citation': CITATION,
            'limitations': extra_limitations + limitations,
            'structure_source': structure_source,
            'sample_size': sample_size,
            'raw_sample_size': raw_sample_size,
            'filtered_empty_records': filtered_empty_records,
        }
    else:
        nodes, edges = build_expert_prior_dag()
        return {
            'nodes': nodes,
            'edges': edges,
            'method': f'expert-prior (coded sample size {sample_size} < {scm_threshold})',
            'citation': CITATION,
            'limitations': LIMITATIONS_EXPERT_PRIOR + extra_limitations,
            'structure_source': 'expert-prior',
            'sample_size': sample_size,
            'raw_sample_size': raw_sample_size,
            'filtered_empty_records': filtered_empty_records,
        }


def handle_payload(payload):
    try:
        accidents = payload.get('accidents', []) or []
        result = learn_structure(accidents)
        result['source'] = 'scm'
        if result.get('structure_source') != 'data-driven':
            result['status'] = 'degraded'
        else:
            result['status'] = 'ok'
        return result
    except Exception as error:
        nodes, edges = build_expert_prior_dag()
        return {
            'nodes': nodes,
            'edges': edges,
            'method': f'expert-prior (error: {error})',
            'citation': CITATION,
            'limitations': LIMITATIONS_EXPERT_PRIOR + [f'处理异常: {error}'],
            'structure_source': 'expert-prior',
            'sample_size': 0,
            'source': 'heuristic-fallback',
            'status': 'degraded',
        }


def main():
    """每行一个 JSON 请求，输出一行结构学习结果。"""
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError as error:
            payload = None
            result = {
                'status': 'error',
                'structure_source': 'expert-prior',
                'source': 'heuristic-fallback',
                'message': f'Invalid JSON input: {error}',
                'nodes': [],
                'edges': [],
            }
        if payload is not None:
            result = handle_payload(payload)
        print(json.dumps(result, ensure_ascii=False))
        sys.stdout.flush()


if __name__ == '__main__':
    main()
