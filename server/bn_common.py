"""
BN 结构学习与推理 —— 被 bn_service.py 和 bn_worker.py 导入，也可直接执行。

结构学习策略:
  - 样本量 >= SMALL_SAMPLE_THRESHOLDS['bn']（默认 200）: HillClimbSearch + BicScore 数据驱动学习 (pgmpy)
  - 样本量  < 阈值: 专家先验链式结构 L6→L5→L4→L3→L2→L1
  - pgmpy 不可用:  降级为专家先验
  阈值集中管理见 algo_thresholds.py（v1.2 A7）。

参考:
  - Scutari, M., & Denis, J. B. (2021). Bayesian Networks with Examples in R. CRC Press.
  - pgmpy: https://pgmpy.org
  - HillClimbSearch: https://pgmpy.org/structure_estimator/hill_climb_search.html
"""
import hashlib
import sys
import json
import importlib.util
from collections import OrderedDict

# v1.2（A7）：使用集中阈值配置，与 causal_structural_learning.py / gnn_train_bridge.py 一致
from algo_thresholds import get_threshold

REQUIRED = ["pgmpy", "numpy", "pandas"]

# build_training_data() 把每条记录的 accident 写成 1。在这个常量列上，
# 结构学习不会连向 accident，拟合出的条件概率由先验伪计数决定。
ACCIDENT_TARGET_LIMITATION = (
    '目标节点 accident 在现有样本中恒为 1，条件概率由先验伪计数决定，不能解释为事故发生概率。'
)

# ACCIMAP 层级
ACCIMAP_LEVELS = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6']

# 专家先验链式结构 L6→L5→...→L1
EXPERT_PRIOR_EDGES = [
    ('L6', 'L5'),
    ('L5', 'L4'),
    ('L4', 'L3'),
    ('L3', 'L2'),
    ('L2', 'L1'),
]

# 兜底: 二级原因配置 (对应 shared/config/accimapLevels.js SECONDARY_CAUSES)
DEFAULT_SECONDARY_CAUSES = [
    {'num': 1,  'levelId': 6, 'label': '政策执行与属地管理不力'},
    {'num': 2,  'levelId': 6, 'label': '安全监管管理漏洞'},
    {'num': 3,  'levelId': 6, 'label': '缺乏指导与整改执行'},
    {'num': 4,  'levelId': 6, 'label': '重大安全检查缺陷与执法不力'},
    {'num': 5,  'levelId': 6, 'label': '安全问责与监督缺位'},
    {'num': 6,  'levelId': 6, 'label': '监管与法律执行不到位'},
    {'num': 7,  'levelId': 5, 'label': '综合监管与安全监督不力'},
    {'num': 8,  'levelId': 5, 'label': '重大危险源与风险评估监督缺失'},
    {'num': 9,  'levelId': 5, 'label': '隐患识别与整改落实低效'},
    {'num': 10, 'levelId': 5, 'label': '环境与安全法律执行差距'},
    {'num': 11, 'levelId': 4, 'label': '安全责任与管理落实差'},
    {'num': 12, 'levelId': 4, 'label': '安全管理体系与意识薄弱'},
    {'num': 13, 'levelId': 4, 'label': '安全规程与隐患检测不足'},
    {'num': 14, 'levelId': 4, 'label': '违规行为与安全监督松懈'},
    {'num': 15, 'levelId': 4, 'label': '培训与应急管理缺陷'},
    {'num': 16, 'levelId': 4, 'label': '安全防护与合规性缺乏'},
    {'num': 17, 'levelId': 4, 'label': '安全文化建设与管理低效'},
    {'num': 18, 'levelId': 3, 'label': '管理决策与内部协调失误'},
    {'num': 19, 'levelId': 3, 'label': '内部监督与风险控制差距'},
    {'num': 20, 'levelId': 3, 'label': '安全培训与文化发展不足'},
    {'num': 21, 'levelId': 3, 'label': '应急准备与专业能力不足'},
    {'num': 22, 'levelId': 3, 'label': '系统安全管理与监管失灵'},
    {'num': 23, 'levelId': 2, 'label': '应急响应失败'},
    {'num': 24, 'levelId': 2, 'label': '违规操作'},
    {'num': 25, 'levelId': 2, 'label': '操作安全标准不充分'},
    {'num': 26, 'levelId': 2, 'label': '操作不当'},
    {'num': 27, 'levelId': 1, 'label': '物料控制失效'},
    {'num': 28, 'levelId': 1, 'label': '安全设备故障与监管缺失'},
    {'num': 29, 'levelId': 1, 'label': '设备故障'},
    {'num': 30, 'levelId': 1, 'label': '高风险工艺与设备缺陷'},
]


def check_deps():
    return [m for m in REQUIRED if importlib.util.find_spec(m) is None]


def _normalize_cause(c):
    """归一化原因配置项, 确保 num 为 int"""
    num = c.get('num')
    if isinstance(num, str) and num.isdigit():
        num = int(num)
    return {
        'num': num,
        'levelId': c.get('levelId'),
        'label': c.get('label', f'原因{num}'),
    }


def build_cause_config(cause_map=None, cause_config=None):
    """
    统一原因配置来源:
      1. cause_config (list) —— 新格式, 直接使用
      2. cause_map (dict)    —— 旧格式, 取 values 转为 list
      3. DEFAULT_SECONDARY_CAUSES —— 兜底
    """
    if cause_config and isinstance(cause_config, list) and len(cause_config) > 0:
        return [_normalize_cause(c) for c in cause_config]
    if cause_map and isinstance(cause_map, dict) and len(cause_map) > 0:
        return [_normalize_cause(c) for c in cause_map.values()]
    return [dict(c) for c in DEFAULT_SECONDARY_CAUSES]


def build_cause_nodes(cause_config_list):
    """从原因配置动态构建节点列表"""
    nodes = []
    for c in cause_config_list:
        num = c['num']
        nodes.append({
            'id': f'C{num}',
            'label': c.get('label', f'原因{num}'),
            'levelId': c.get('levelId'),
        })
    return nodes


def _lookup_level(cn, cause_config_list):
    """根据原因编号查找所属 ACCIMAP 层级"""
    for c in cause_config_list:
        c_num = c.get('num')
        if c_num == cn or str(c_num) == str(cn):
            return c.get('levelId')
    return None


def build_training_data(accidents, cause_config_list):
    """
    构建训练数据记录列表。
    动态确定原因列 (从 cause_config_list), 不再固定 30 个原因。
    """
    cause_nums = [c['num'] for c in cause_config_list]
    data = []
    for acc in accidents:
        record = {'accident': 1}
        for lvl in ACCIMAP_LEVELS:
            record[lvl] = 0
        for num in cause_nums:
            record[f'C{num}'] = 0
        causes = acc.get('accimapCauses', []) or []
        seen = set()
        for cn in causes:
            key = f'C{cn}'
            if key in record:
                record[key] = 1
            level = _lookup_level(cn, cause_config_list)
            if level and level not in seen:
                record[f'L{level}'] = 1
                seen.add(level)
        data.append(record)
    return data


def learn_structure_data_driven(data):
    """
    样本量 >= 200: HillClimbSearch + BicScore 数据驱动学习。
    返回 (edges, method_description)。
    """
    import pandas as pd
    from pgmpy.estimators import HillClimbSearch, BicScore

    df = pd.DataFrame(data)
    est = HillClimbSearch(df)
    model = est.estimate(scoring_method=BicScore(df))
    edges = [(u, v) for u, v in model.edges()]
    return edges, 'HillClimbSearch + BicScore'


def build_expert_prior_edges(cause_config_list):
    """
    专家先验结构:
      L6→L5→L4→L3→L2→L1 (链式)
      L{levelId}→C{num}  (每个原因挂到对应层级)
      L1→accident        (事故节点)
    """
    edges = list(EXPERT_PRIOR_EDGES)
    for c in cause_config_list:
        num = c['num']
        level_id = c.get('levelId')
        if level_id:
            edges.append((f'L{level_id}', f'C{num}'))
    edges.append(('L1', 'accident'))
    return edges


def build_bn_model(accidents, cause_map=None, cause_config=None):
    """
    构建 BN:
      - 样本量 >= SMALL_SAMPLE_THRESHOLDS['bn']（默认 200）且 pgmpy 可用: HillClimbSearch + BicScore 数据驱动学习
      - 样本量  < 阈值 或 pgmpy 不可用: 专家先验链式结构

    返回 dict 包含:
      status, nodes, edges, cpds, method, structure_source, sample_size
      (可选) limitations
    """
    accidents = accidents or []
    sample_size = len(accidents)
    cause_config_list = build_cause_config(cause_map, cause_config)
    cause_nodes = build_cause_nodes(cause_config_list)
    all_nodes = ACCIMAP_LEVELS + [n['id'] for n in cause_nodes] + ['accident']

    limitations = []
    if sample_size > 0:
        limitations.append(ACCIDENT_TARGET_LIMITATION)

    # 检查 pgmpy 可用性
    pgmpy_available = (
        importlib.util.find_spec('pgmpy') is not None
        and importlib.util.find_spec('pandas') is not None
    )

    # 决定结构来源
    # v1.2（A7）：阈值从硬编码 200 改为读取 SMALL_SAMPLE_THRESHOLDS['bn']
    bn_threshold = get_threshold("bn")
    use_data_driven = sample_size >= bn_threshold and pgmpy_available
    if sample_size >= bn_threshold and not pgmpy_available:
        limitations.append('pgmpy 不可用, 降级为专家先验')

    data = None
    if use_data_driven:
        try:
            data = build_training_data(accidents, cause_config_list)
            edges, method = learn_structure_data_driven(data)
            structure_source = 'data-driven'
        except Exception as e:
            edges = build_expert_prior_edges(cause_config_list)
            method = 'expert-prior'
            structure_source = 'expert-prior'
            limitations.append(f'数据驱动学习失败, 降级为专家先验: {e}')
            data = None
    else:
        edges = build_expert_prior_edges(cause_config_list)
        method = 'expert-prior'
        structure_source = 'expert-prior'

    result = {
        'status': 'ok',
        'nodes': all_nodes,
        'edges': [list(e) for e in edges],
        'method': method,
        'structure_source': structure_source,
        'sample_size': sample_size,
    }

    # pgmpy 不可用: 仅返回结构, 不拟合 CPDs
    if not pgmpy_available:
        limitations.append('pgmpy 不可用, 未拟合 CPDs')
        result['limitations'] = limitations
        result['cpds'] = {}
        return result

    # 无训练数据: 返回结构, 不拟合 CPDs
    if sample_size == 0:
        limitations.append('无训练数据, 未拟合 CPDs')
        result['limitations'] = limitations
        result['cpds'] = {}
        return result

    # 使用 pgmpy 构建模型并拟合 CPDs
    from pgmpy.models import DiscreteBayesianNetwork
    from pgmpy.estimators import BayesianEstimator
    import pandas as pd

    model = DiscreteBayesianNetwork(edges)
    model.add_nodes_from(all_nodes)

    if data is None:
        data = build_training_data(accidents, cause_config_list)

    df = pd.DataFrame(data)
    state_names = {node: [0, 1] for node in all_nodes}

    try:
        estimator = BayesianEstimator(model, df, state_names=state_names)
        cpds = estimator.get_parameters(prior_type='BDeu', equivalent_sample_size=10)
        model.add_cpds(*cpds)
    except Exception as e:
        result['status'] = 'failed'
        result['message'] = f'BN fit failed: {e}'
        if limitations:
            result['limitations'] = limitations
        result['cpds'] = {}
        return result

    cpds_out = {}
    for cpd in model.cpds:
        evidence = list(cpd.variables[1:])
        cpds_out[cpd.variable] = {
            'states': list(cpd.state_names.get(cpd.variable, [])),
            'values': cpd.get_values().tolist(),
            'evidence': evidence,
            'evidence_card': [int(cpd.cardinality[cpd.variables.index(var)]) for var in evidence],
            'state_names': {var: list(states) for var, states in cpd.state_names.items()}
        }
    result['cpds'] = cpds_out
    if limitations:
        result['limitations'] = limitations
    return result


_BN_ENGINE_CACHE = OrderedDict()
_BN_ENGINE_CACHE_LIMIT = 8


def _model_cache_key(model, action=None):
    raw = json.dumps({'model': model, 'action': action}, sort_keys=True, default=str, ensure_ascii=False, separators=(',', ':'))
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()


def _cpd_from_data(var, cpd_data, action=None):
    from pgmpy.factors.discrete import TabularCPD
    if action and var == action.get('variable'):
        states = cpd_data['states']
        return TabularCPD(
            var,
            len(states),
            [[1.0] if index == action.get('value') else [0.0] for index in range(len(states))],
            state_names={var: states},
        )
    state_names = cpd_data.get('state_names') or {var: cpd_data['states']}
    return TabularCPD(
        var,
        len(cpd_data['states']),
        cpd_data['values'],
        evidence=cpd_data.get('evidence') or None,
        evidence_card=cpd_data.get('evidence_card') or None,
        state_names=state_names,
    )


def _variable_elimination(model, action=None):
    from pgmpy.inference import VariableElimination
    from pgmpy.models import DiscreteBayesianNetwork

    key = _model_cache_key(model, action)
    cached = _BN_ENGINE_CACHE.get(key)
    if cached is not None:
        _BN_ENGINE_CACHE.move_to_end(key)
        return cached

    if action:
        edges = [tuple(edge) for edge in model.get('edges', []) if edge[1] != action.get('variable')]
    else:
        edges = [tuple(edge) for edge in model.get('edges', [])]
    network = DiscreteBayesianNetwork(edges)
    network.add_nodes_from(model.get('nodes', []))
    for var, cpd_data in model.get('cpds', {}).items():
        network.add_cpds(_cpd_from_data(var, cpd_data, action))
    engine = VariableElimination(network)
    _BN_ENGINE_CACHE[key] = engine
    while len(_BN_ENGINE_CACHE) > _BN_ENGINE_CACHE_LIMIT:
        _BN_ENGINE_CACHE.popitem(last=False)
    return engine


def query_marginal_posteriors(infer, evidence, query_vars):
    """Query one variable at a time.

    A multi-variable pgmpy query returns a joint array. Zipping that array
    with one variable's state names and calling float() raises TypeError.
    """
    evidence = dict(evidence or {})
    posteriors = {}
    for variable in query_vars:
        result = infer.query(variables=[variable], evidence=evidence, show_progress=False)
        states = result.state_names[variable]
        posteriors[variable] = {
            state: float(probability)
            for state, probability in zip(states, result.values)
        }
    return posteriors


def inference(model, evidence, query_vars):
    infer = _variable_elimination(model)
    return {
        "status": "ok",
        "posteriors": query_marginal_posteriors(infer, evidence, query_vars),
        "limitations": [ACCIDENT_TARGET_LIMITATION],
    }


def intervention(model, evidence, action, query_vars):
    infer = _variable_elimination(model, action)
    return {
        "status": "ok",
        "posteriors": query_marginal_posteriors(infer, evidence, query_vars),
        "limitations": [ACCIDENT_TARGET_LIMITATION],
    }


def mpe(model, evidence, variables):
    infer = _variable_elimination(model)
    result = infer.map_query(variables=variables, evidence=evidence, show_progress=False)
    return {"status": "ok", "mpe": {k: int(v) for k, v in result.items()}}


def handle(req):
    cmd = req.get('cmd')
    if cmd == 'build':
        return build_bn_model(
            req.get('accidents', []),
            req.get('cause_map', {}),
            req.get('cause_config'),
        )
    if cmd == 'inference':
        return inference(req['model'], req['evidence'], req['query_vars'])
    if cmd == 'intervention':
        return intervention(req['model'], req['evidence'], req['action'], req['query_vars'])
    if cmd == 'mpe':
        return mpe(req['model'], req['evidence'], req['variables'])
    raise ValueError(f"Unknown cmd: {cmd}")


def main():
    """stdin/stdout JSON 交互入口 —— 每行一个 JSON 请求, 输出一行 JSON 结果"""
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            result = handle(req)
            print(json.dumps(result, default=str))
            sys.stdout.flush()
        except Exception as e:
            print(json.dumps({"status": "error", "message": str(e)}))
            sys.stdout.flush()


if __name__ == '__main__':
    main()
