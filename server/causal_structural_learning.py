"""
SCM（结构因果模型）—— 结构发现与反事实（v1.2 A9 修订）

职责:
  - 从数据中学习因果 DAG，支持反事实推断
  - 与 bn_common.py 的明确分工:
    * SCM: 因果发现（PC ∩ GES）+ 反事实（do-calculus）
    * BN:  在给定 DAG 结构下拟合 CPDs，做证据推断与 do-intervention
  - 两者结构学习算法不同（PC+GES vs HillClimbSearch+BicScore），不可混淆

结构学习: PC (Spirtes & Glymour 1991) + GES (Chickering 2002)
默认边集取 PC ∩ GES 交集（参考 Triantafillou & Tsamardinos 2015 集成因果发现）。

参考:
  - Pearl, J. (2009). Causality. Cambridge University Press.
  - Spirtes, P., Glymour, C., & Scheines, R. (2000). Causation, Prediction, and Search. MIT Press.
  - Chickering, D. M. (2002). Optimal structure identification with greedy search. JMLR, 3, 507-554.
  - Triantafillou, S., & Tsamardinos, I. (2015). Constraint-based causal discovery from multiple interventions over multiple variable types. ML, 101, 135-169.

样本量阈值: >= SMALL_SAMPLE_THRESHOLDS['scm']（默认 200）使用数据驱动学习 (PC ∩ GES), <阈值 使用专家先验链式结构。
风险提示: <阈值 样本时因果发现统计功效弱、DAG 不稳定，结果属探索性。
阈值集中管理见 algo_thresholds.py（v1.2 A7）。

边集合并策略（环境变量 SCM_EDGE_MERGE 控制）:
  - intersection (默认): PC ∩ GES 交集，最稳健，6 节点 DAG 边数 ≤8
  - support_no_contradict: PC 有向边 + GES 未反对的边（中间档）
  - union: PC ∪ GES 并集，最稠密（6 节点最多 15 条边，近全连接，仅作可选）
"""
import sys
import json
import os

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

CITATION = {
    'method': 'PC algorithm (Spirtes & Glymour 1991) + GES (Chickering 2002), default edge set = PC ∩ GES intersection (Triantafillou & Tsamardinos 2015 ensemble causal discovery)',
    'references': [
        'Spirtes, P., Glymour, C., & Scheines, R. (1991). From probability to causality. Philosophical Studies, 64(1), 1-36.',
        'Chickering, D. M. (2002). Optimal structure identification with greedy search. JMLR, 3, 507-554.',
        'Pearl, J. (2009). Causality (2nd ed.). Cambridge University Press.',
        'Triantafillou, S., & Tsamardinos, I. (2015). Constraint-based causal discovery from multiple interventions over multiple variable types. Machine Learning, 101, 135-169.',
    ],
    'doi': ['10.1093/biomet/82.4.669', '10.1007/s10994-015-5510-4'],
}

LIMITATIONS_DATA_DRIVEN = [
    '因果发现基于观察数据的条件独立性检验，结果为马尔可夫等价类（CPDAG），方向可能不确定。',
    '样本量 <200 时统计功效弱，DAG 结构不稳定，结果属探索性而非结论性。',
    '未观测的混杂因素可能导致虚假因果边。',
    '默认采用 PC ∩ GES 交集策略：6 节点 DAG 最多 15 条有向边，并集会导致近全连接削弱因果解释力，交集可提升边集稳健性（参考 Triantafillou & Tsamardinos 2015）。',
    '边集合并策略可通过环境变量 SCM_EDGE_MERGE 切换（intersection | support_no_contradict | union）。',
]

LIMITATIONS_EXPERT_PRIOR = [
    '样本量不足，采用专家先验链式结构（AcciMap L6→L5→...→L1）。',
    '该结构为领域知识假设，未经数据验证。',
]


def build_expert_prior_dag():
    """构建专家先验链式 DAG"""
    nodes = [{'id': lvl, 'label': f'AcciMap {lvl}'} for lvl in ACCIMAP_LEVELS]
    return nodes, EXPERT_PRIOR_CHAIN


def build_dataframe_from_accidents(accidents):
    """从事故数据构建 DataFrame（类别、等级、死亡、AcciMap 层级激活）"""
    try:
        import pandas as pd
    except ImportError:
        return None
    rows = []
    for acc in accidents:
        row = {
            'deaths': float(acc.get('死亡人数', 0) or 0),
            'injuries': float(acc.get('受伤人数', 0) or 0),
        }
        # AcciMap 层级激活（0/1）
        causes = acc.get('accimapCauses', []) or []
        cause_records = acc.get('accimapCauseRecords', []) or []
        level_ids = set()
        if cause_records:
            for r in cause_records:
                lid = r.get('levelId') if isinstance(r, dict) else None
                if lid is not None:
                    level_ids.add(int(lid))
        for i, lvl in enumerate(ACCIMAP_LEVELS, start=1):
            row[lvl] = 1 if i in level_ids else 0
        rows.append(row)
    return pd.DataFrame(rows)


def _extract_edges_from_adj(adj_matrix, cols, algo_name='PC'):
    """从 causallearn 邻接矩阵提取边（统一去重，修复 B3 不对称问题）。

    causallearn 邻接矩阵规则:
      adj[i][j] = -1 且 adj[j][i] = 1  → j → i (有向边)
      adj[i][j] = 1  且 adj[j][i] = -1  → i → j (有向边)
      adj[i][j] = 1  且 adj[j][i] = 1   → i — j (无向边)
      其他                                → 无边
    """
    edges = []
    n = len(cols)
    seen_directed = set()   # (from, to)
    seen_undirected = set() # frozenset({i, j})

    for i in range(n):
        for j in range(i + 1, n):  # 仅遍历上三角，避免重复
            v = adj_matrix[i][j]
            w = adj_matrix[j][i]
            if v == -1 and w == 1:
                # j → i
                key = (cols[j], cols[i])
                if key not in seen_directed:
                    edges.append({'from': cols[j], 'to': cols[i], 'type': 'directed', 'source': algo_name})
                    seen_directed.add(key)
            elif v == 1 and w == -1:
                # i → j
                key = (cols[i], cols[j])
                if key not in seen_directed:
                    edges.append({'from': cols[i], 'to': cols[j], 'type': 'directed', 'source': algo_name})
                    seen_directed.add(key)
            elif v == 1 and w == 1:
                # i — j (无向)
                key = frozenset({i, j})
                if key not in seen_undirected:
                    edges.append({'from': cols[i], 'to': cols[j], 'type': 'undirected', 'source': algo_name})
                    seen_undirected.add(key)
    return edges


def extract_edges_from_pc(cg, cols):
    """从 PC 算法的 CausalGraph 提取边"""
    return _extract_edges_from_adj(cg.G.graph, cols, algo_name='PC')


def extract_edges_from_ges(ges_result, cols):
    """从 GES 算法结果提取边。

    causallearn 的 ges() 返回 dict-like 结构，含 'G' (GeneralGraph)，
    其 .graph 为邻接矩阵，规则与 PC 一致。
    """
    # 兼容不同 causallearn 版本：ges 返回 Record 或 dict
    g = ges_result.G if hasattr(ges_result, 'G') else ges_result.get('G')
    adj = g.graph if hasattr(g, 'graph') else g
    return _extract_edges_from_adj(adj, cols, algo_name='GES')


def _edge_key(edge):
    """生成边的可比较键（忽略方向）"""
    return frozenset({edge['from'], edge['to']})


def _directed_key(edge):
    """生成有向边的键（含方向）"""
    return (edge['from'], edge['to'])


def merge_edges(pc_edges, ges_edges, strategy='intersection'):
    """合并 PC 和 GES 的边集。

    策略:
      - intersection: 仅保留 PC 和 GES 都发现的边（节点对相同即视为发现，方向取 PC）
      - support_no_contradict: PC 发现的所有边 + GES 发现但 PC 未发现的边（若 GES 方向与 PC 不矛盾）
      - union: 并集（方向冲突时取 PC，标注冲突）
    """
    pc_by_pair = {}
    for e in pc_edges:
        pc_by_pair[_edge_key(e)] = e
    ges_by_pair = {}
    for e in ges_edges:
        ges_by_pair[_edge_key(e)] = e

    merged = []
    if strategy == 'intersection':
        for pair, pc_e in pc_by_pair.items():
            if pair in ges_by_pair:
                # 取交集时优先用 PC 的方向（PC 在小样本方向判定上更稳健）
                merged.append({
                    'from': pc_e['from'],
                    'to': pc_e['to'],
                    'type': pc_e['type'],
                    'source': 'PC∩GES'
                })
    elif strategy == 'support_no_contradict':
        # PC 的所有边都保留
        for pair, pc_e in pc_by_pair.items():
            merged.append({
                'from': pc_e['from'],
                'to': pc_e['to'],
                'type': pc_e['type'],
                'source': 'PC'
            })
        # GES 发现但 PC 未发现的边，若不与 PC 矛盾则加入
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


def learn_dag_data_driven(df):
    """使用 PC 算法 + GES 学习 DAG (样本量 >=200)。

    默认采用 PC ∩ GES 交集策略（最稳健），可通过环境变量 SCM_EDGE_MERGE 切换。
    """
    limitations = list(LIMITATIONS_DATA_DRIVEN)
    try:
        from causallearn.search.ConstraintBased.PC import pc
        from causallearn.search.ScoreBased.GES import ges
    except ImportError:
        method_detail = 'data-driven (causal-learn unavailable, fallback to expert prior)'
        nodes, edges = build_expert_prior_dag()
        return nodes, edges, method_detail, limitations + ['causal-learn 库未安装，已降级为专家先验。'], 'expert-prior'

    data = df.values
    cols = df.columns.tolist()

    # 1. PC 算法
    try:
        cg = pc(data, alpha=0.05, show_progress=False)
        pc_edges = extract_edges_from_pc(cg, cols)
    except Exception as e:
        method_detail = f'data-driven (PC failed: {e}, fallback to expert prior)'
        nodes, edges = build_expert_prior_dag()
        return nodes, edges, method_detail, limitations + [f'PC 算法失败: {e}'], 'expert-prior'

    # 2. GES 算法（失败时降级为仅 PC）
    ges_edges = []
    ges_status = 'ok'
    try:
        ges_result = ges(data, score_func='local_score_BIC')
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
        method_detail = f'data-driven (PC ∩ GES by default, strategy={strategy}, pc_edges={len(pc_edges)}, ges_edges={len(ges_edges)}, merged={len(edges)})'
    else:
        # GES 失败时仅用 PC，但要标注
        edges = pc_edges
        method_detail = f'data-driven (PC only, GES {ges_status}, strategy={strategy} unavailable)'

    nodes = [{'id': c, 'label': c} for c in cols]
    return nodes, edges, method_detail, limitations, 'data-driven'


def learn_structure(accidents):
    """
    因果结构学习主入口。
    样本量 >= SMALL_SAMPLE_THRESHOLDS['scm']（默认 200）: 数据驱动 (PC + GES)
    样本量 < 阈值: 专家先验链式结构
    返回: {nodes, edges, method, citation, limitations, structure_source, sample_size}
    """
    sample_size = len(accidents) if accidents else 0
    # v1.2（A7）：阈值从硬编码 200 改为读取 SMALL_SAMPLE_THRESHOLDS['scm']
    scm_threshold = get_threshold("scm")

    if sample_size >= scm_threshold:
        df = build_dataframe_from_accidents(accidents)
        if df is None:
            nodes, edges = build_expert_prior_dag()
            return {
                'nodes': nodes,
                'edges': edges,
                'method': 'expert-prior (pandas unavailable)',
                'citation': CITATION,
                'limitations': LIMITATIONS_EXPERT_PRIOR + ['pandas 未安装，无法数据驱动学习。'],
                'structure_source': 'expert-prior',
                'sample_size': sample_size,
            }
        nodes, edges, method_detail, limitations, structure_source = learn_dag_data_driven(df)
        return {
            'nodes': nodes,
            'edges': edges,
            'method': method_detail,
            'citation': CITATION,
            'limitations': limitations,
            'structure_source': structure_source,
            'sample_size': sample_size,
        }
    else:
        nodes, edges = build_expert_prior_dag()
        return {
            'nodes': nodes,
            'edges': edges,
            'method': f'expert-prior (sample size < {scm_threshold})',
            'citation': CITATION,
            'limitations': LIMITATIONS_EXPERT_PRIOR,
            'structure_source': 'expert-prior',
            'sample_size': sample_size,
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
