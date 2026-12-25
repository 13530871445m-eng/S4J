"""
BN 结构学习与推理 —— 被 bn_service.py 和 bn_worker.py 导入，也可直接执行。

结构学习策略（P0 科学纠偏）:
  - 去除原恒为 1 的常数目标列 accident，改以事故严重度等级 severity（国务院 493 号令四级:
    0=一般事故, 1=较大事故, 2=重大事故, 3=特别重大事故）作为条件结局节点
  - 结构学习与参数拟合前过滤无 AcciMap 编码的全空记录
  - 样本量 >= SMALL_SAMPLE_THRESHOLDS['bn']（默认 200）:
    HillClimbSearch + BIC 数据驱动学习 (pgmpy)，施加 AcciMap 层级黑白名单
    （严禁底层→高层逆向边、严禁 C→L 确定性 OR 回路、严禁 severity 出边）
  - 样本量  < 阈值 或 pgmpy 不可用: 专家先验链式结构 L6→L5→L4→L3→L2→L1→severity
  阈值集中管理见 algo_thresholds.py（v1.2 A7）。

参考:
  - Scutari, M., & Denis, J. B. (2021). Bayesian Networks with Examples in R. CRC Press.
  - pgmpy: https://pgmpy.org
  - HillClimbSearch: https://pgmpy.org/structure_estimator/hill_climb_search.html
"""
import hashlib
import inspect
import re
import sys
import json
import warnings
import importlib.util
from collections import OrderedDict

# v1.2（A7）：使用集中阈值配置，与 causal_structural_learning.py / gnn_train_bridge.py 一致
from algo_thresholds import get_threshold

REQUIRED = ["pgmpy", "numpy", "pandas"]

TARGET_NODE = 'severity'
SEVERITY_STATES = [0, 1, 2, 3]
SEVERITY_LABELS = {
    0: '一般事故',
    1: '较大事故',
    2: '重大事故',
    3: '特别重大事故',
}

# 条件后果严重度口径声明（取代原常数列 accident=1 的口径警告）
CONDITIONAL_SEVERITY_LIMITATION = (
    'BN 目标节点为事故严重度等级（severity，493 号令四级），输出代表历史事故样本内的条件后果严重度分布，'
    '不能解释为事故发生先验概率。'
)
# 向后兼容旧导入名
ACCIDENT_TARGET_LIMITATION = CONDITIONAL_SEVERITY_LIMITATION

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
    level_id = c.get('levelId')
    if isinstance(level_id, str) and level_id.isdigit():
        level_id = int(level_id)
    return {
        'num': num,
        'levelId': level_id,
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


def _parse_cause_num(item):
    """从 int / str / 'C12' / dict 中提取原因编号"""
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
        return _parse_cause_num(item.get('num') if item.get('num') is not None else item.get('id'))
    return None


def _parse_non_negative_number(value):
    if value is None or isinstance(value, bool):
        return 0.0
    if isinstance(value, (int, float)):
        return max(0.0, float(value)) if value == value else 0.0
    match = re.search(r'(\d+(?:\.\d+)?)', str(value))
    return float(match.group(1)) if match else 0.0


def _parse_economic_loss_wan(value):
    """将经济损失统一解析为万元"""
    if value is None or isinstance(value, bool):
        return 0.0
    if isinstance(value, (int, float)):
        return max(0.0, float(value)) if value == value else 0.0
    text = str(value).strip()
    match = re.search(r'(\d+(?:\.\d+)?)', text)
    if not match:
        return 0.0
    amount = float(match.group(1))
    if '亿' in text:
        return amount * 10000.0
    if '千' in text and '万' not in text:
        return amount * 0.1
    if '元' in text and '万' not in text:
        return amount / 10000.0
    return amount


def infer_severity_grade(acc):
    """
    依据国务院 493 号令推断事故严重度等级（条件结局节点 severity）:
      0 = 一般事故 (<3 死, <10 伤, <1000 万元)
      1 = 较大事故 (3-9 死, 或 10-49 伤, 或 1000-4999 万元)
      2 = 重大事故 (10-29 死, 或 50-99 伤, 或 5000-9999 万元)
      3 = 特别重大事故 (>=30 死, 或 >=100 伤, 或 >=1 亿元)
    """
    if not isinstance(acc, dict):
        return 0

    raw_sev = acc.get('severity')
    if isinstance(raw_sev, (int, float)) and not isinstance(raw_sev, bool):
        sev_int = int(raw_sev)
        if 0 <= sev_int <= 3:
            return sev_int

    for field in ('事故等级', 'accidentLevel', 'grade', 'severity'):
        val = acc.get(field)
        if isinstance(val, str) and val.strip():
            text = val.strip()
            if '特别重大' in text or text.upper() == 'D':
                return 3
            if '重大' in text or text.upper() == 'C':
                return 2
            if '较大' in text or text.upper() == 'B':
                return 1
            if '一般' in text or text.upper() == 'A':
                return 0

    deaths = _parse_non_negative_number(acc.get('死亡人数', acc.get('deaths', 0)))
    injuries = _parse_non_negative_number(acc.get('受伤人数', acc.get('injuries', 0)))
    loss_wan = _parse_economic_loss_wan(acc.get('经济损失', acc.get('economic_loss', acc.get('economicLoss', 0))))

    if deaths >= 30 or injuries >= 100 or loss_wan >= 10000:
        return 3
    if deaths >= 10 or injuries >= 50 or loss_wan >= 5000:
        return 2
    if deaths >= 3 or injuries >= 10 or loss_wan >= 1000:
        return 1
    return 0


def _extract_accident_codes(acc, cause_config_list):
    """提取单条事故的有效 AcciMap 原因编号与层级编号（兼容 accimapCauses 与 accimapCauseRecords）"""
    if not isinstance(acc, dict):
        return set(), set()
    valid_nums = {c['num'] for c in cause_config_list}
    cause_nums = set()
    level_ids = set()

    for item in (acc.get('accimapCauses') or []):
        num = _parse_cause_num(item)
        if num is not None and num in valid_nums:
            cause_nums.add(num)
            lvl = _lookup_level(num, cause_config_list)
            if lvl in (1, 2, 3, 4, 5, 6):
                level_ids.add(int(lvl))

    for rec in (acc.get('accimapCauseRecords') or []):
        if not isinstance(rec, dict):
            continue
        num = _parse_cause_num(rec.get('num') if rec.get('num') is not None else rec.get('causeNum'))
        if num is not None and num in valid_nums:
            cause_nums.add(num)
        lid = rec.get('levelId')
        if lid is not None and str(lid).isdigit():
            lid_int = int(lid)
            if 1 <= lid_int <= 6:
                level_ids.add(lid_int)
        elif num is not None:
            lvl = _lookup_level(num, cause_config_list)
            if lvl in (1, 2, 3, 4, 5, 6):
                level_ids.add(int(lvl))

    return cause_nums, level_ids


def filter_coded_accidents(accidents, cause_config_list):
    """过滤无有效 AcciMap 编码的全空记录，返回 (有效记录列表, 被过滤记录数)"""
    coded = []
    filtered = 0
    for acc in (accidents or []):
        cause_nums, level_ids = _extract_accident_codes(acc, cause_config_list)
        if cause_nums or level_ids:
            coded.append(acc)
        else:
            filtered += 1
    return coded, filtered


def build_training_data(accidents, cause_config_list, filter_empty=True):
    """
    构建训练数据记录列表:
      - 去除原恒为 1 的 accident 常数列，改以事故严重度等级 severity 作为条件结局节点
      - 默认过滤全空 AcciMap 编码记录
      - 动态确定原因列 (从 cause_config_list)
    """
    cause_nums = [c['num'] for c in cause_config_list]
    source_accidents = filter_coded_accidents(accidents, cause_config_list)[0] if filter_empty else (accidents or [])
    data = []
    for acc in source_accidents:
        record = {TARGET_NODE: infer_severity_grade(acc)}
        for lvl in ACCIMAP_LEVELS:
            record[lvl] = 0
        for num in cause_nums:
            record[f'C{num}'] = 0
        extracted_causes, extracted_levels = _extract_accident_codes(acc, cause_config_list)
        for num in extracted_causes:
            key = f'C{num}'
            if key in record:
                record[key] = 1
        for lid in extracted_levels:
            lvl_key = f'L{lid}'
            if lvl_key in record:
                record[lvl_key] = 1
        data.append(record)
    return data


def build_accimap_edge_constraints(cause_config_list, target_node=TARGET_NODE):
    """
    构建 AcciMap 分层黑白名单约束:
      - 层级排序: L6(6) -> L5(5) -> L4(4) -> L3(3) -> L2(2) -> L1(1) -> severity(0)
      - 白名单 (允许候选边):
        1. 高层 -> 低层层级边 (L_hi -> L_lo, hi > lo)
        2. 同层层级 -> 对应原因边 (L{lvl} -> C{num})
        3. 高层/同层原因 -> 低层/同层原因边 (C_a -> C_b, level(a) >= level(b), a != b)
        4. 层级/原因 -> 严重度结局边 (L{lvl} -> severity, C{num} -> severity)
      - 黑名单 (严禁边):
        1. 任意底层 -> 高层逆向边 (tier(u) < tier(v))
        2. 任意 C -> L 边（彻底切断 C <-> L 确定性 OR 循环）
        3. 任意跨层 L_m -> C_k (m != level(C_k))
        4. 任意 severity -> * 出边
    返回 (white_list, black_list)。
    """
    cause_levels = {}
    for c in cause_config_list:
        num = c['num']
        lvl = c.get('levelId')
        if lvl is not None:
            cause_levels[f'C{num}'] = int(lvl)

    all_nodes = list(ACCIMAP_LEVELS) + [f"C{c['num']}" for c in cause_config_list] + [target_node]
    white_set = set()

    # 1. 高层 -> 低层层级边
    for hi in range(6, 1, -1):
        for lo in range(hi - 1, 0, -1):
            white_set.add((f'L{hi}', f'L{lo}'))

    # 2. 同层层级 -> 对应原因边
    for c_node, lvl in cause_levels.items():
        if 1 <= lvl <= 6:
            white_set.add((f'L{lvl}', c_node))

    # 3. 高层/同层原因 -> 低层/同层原因边
    cause_ids = list(cause_levels.keys())
    for u in cause_ids:
        for v in cause_ids:
            if u != v and cause_levels[u] >= cause_levels[v]:
                white_set.add((u, v))

    # 4. 层级与原因 -> 条件结局节点
    for lvl in ACCIMAP_LEVELS:
        white_set.add((lvl, target_node))
    for c_node in cause_ids:
        white_set.add((c_node, target_node))

    black_list = [
        (u, v)
        for u in all_nodes
        for v in all_nodes
        if u != v and (u, v) not in white_set
    ]
    white_list = sorted(white_set)
    return white_list, black_list


def _resolve_bic_score(df):
    """兼容 pgmpy 1.x (BIC) 与旧版 pgmpy (BicScore)"""
    import pgmpy.estimators as pe
    if hasattr(pe, 'BIC'):
        return pe.BIC(df)
    if hasattr(pe, 'BicScore'):
        return pe.BicScore(df)
    try:
        from pgmpy.structure_score import BIC
        return BIC(df)
    except ImportError:
        return 'bic-d'


def learn_structure_data_driven(data, cause_config_list=None):
    """
    样本量 >= 200: HillClimbSearch + BIC 数据驱动学习，施加 AcciMap 层级黑白名单。
    返回 (edges, method_description)。
    """
    import pandas as pd
    import pgmpy.estimators as pe
    from pgmpy.estimators import HillClimbSearch

    df = pd.DataFrame(data)
    cause_cfg = cause_config_list if cause_config_list is not None else [dict(c) for c in DEFAULT_SECONDARY_CAUSES]
    white_list, black_list = build_accimap_edge_constraints(cause_cfg, target_node=TARGET_NODE)
    col_set = set(df.columns)
    filtered_white = [(u, v) for u, v in white_list if u in col_set and v in col_set]
    filtered_black = [(u, v) for u, v in black_list if u in col_set and v in col_set]
    white_set = set(filtered_white)

    with warnings.catch_warnings():
        warnings.simplefilter('ignore', FutureWarning)
        est = HillClimbSearch(df)
        scorer = _resolve_bic_score(df)
        sig_params = inspect.signature(est.estimate).parameters

        estimate_kwargs = {'scoring_method': scorer}
        if 'show_progress' in sig_params:
            estimate_kwargs['show_progress'] = False
        if 'expert_knowledge' in sig_params and hasattr(pe, 'ExpertKnowledge'):
            estimate_kwargs['expert_knowledge'] = pe.ExpertKnowledge(
                forbidden_edges=filtered_black,
                search_space=filtered_white,
            )
        else:
            if 'black_list' in sig_params:
                estimate_kwargs['black_list'] = filtered_black
            if 'white_list' in sig_params:
                estimate_kwargs['white_list'] = filtered_white

        model = est.estimate(**estimate_kwargs)
    edges = [(u, v) for u, v in model.edges() if (u, v) in white_set]
    return edges, 'HillClimbSearch + BIC (AcciMap hierarchy constrained)'


def build_expert_prior_edges(cause_config_list):
    """
    专家先验结构:
      L6→L5→L4→L3→L2→L1 (链式)
      L{levelId}→C{num}  (每个原因挂到对应层级)
      L1→severity        (条件后果严重度结局节点)
    """
    edges = list(EXPERT_PRIOR_EDGES)
    for c in cause_config_list:
        num = c['num']
        level_id = c.get('levelId')
        if level_id:
            edges.append((f'L{level_id}', f'C{num}'))
    edges.append(('L1', TARGET_NODE))
    return edges


def build_bn_model(accidents, cause_map=None, cause_config=None):
    """
    构建 BN:
      - 过滤无 AcciMap 编码的全空记录
      - 有效样本量 >= SMALL_SAMPLE_THRESHOLDS['bn']（默认 200）且 pgmpy 可用:
        HillClimbSearch + BIC 数据驱动学习（带 AcciMap 层级黑白名单）
      - 有效样本量 < 阈值 或 pgmpy 不可用: 专家先验链式结构

    返回 dict 包含:
      status, nodes, edges, cpds, method, structure_source, sample_size,
      raw_sample_size, filtered_empty_records, target_node, severity_labels, limitations
    """
    accidents = accidents or []
    raw_sample_size = len(accidents)
    cause_config_list = build_cause_config(cause_map, cause_config)
    cause_nodes = build_cause_nodes(cause_config_list)
    all_nodes = ACCIMAP_LEVELS + [n['id'] for n in cause_nodes] + [TARGET_NODE]

    coded_accidents, filtered_empty_records = filter_coded_accidents(accidents, cause_config_list)
    sample_size = len(coded_accidents)

    limitations = [CONDITIONAL_SEVERITY_LIMITATION]
    if filtered_empty_records > 0:
        limitations.append(
            f'已过滤 {filtered_empty_records} 条无 AcciMap 编码的空记录（有效样本 {sample_size}/{raw_sample_size}）。'
        )

    # 检查 pgmpy 可用性
    pgmpy_available = (
        importlib.util.find_spec('pgmpy') is not None
        and importlib.util.find_spec('pandas') is not None
    )

    bn_threshold = get_threshold("bn")
    use_data_driven = sample_size >= bn_threshold and pgmpy_available
    if sample_size >= bn_threshold and not pgmpy_available:
        limitations.append('pgmpy 不可用, 降级为专家先验')

    data = None
    if use_data_driven:
        try:
            data = build_training_data(coded_accidents, cause_config_list, filter_empty=False)
            edges, method = learn_structure_data_driven(data, cause_config_list=cause_config_list)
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
        'raw_sample_size': raw_sample_size,
        'filtered_empty_records': filtered_empty_records,
        'target_node': TARGET_NODE,
        'severity_labels': dict(SEVERITY_LABELS),
    }

    if not pgmpy_available:
        limitations.append('pgmpy 不可用, 未拟合 CPDs')
        result['limitations'] = limitations
        result['cpds'] = {}
        return result

    if sample_size == 0:
        limitations.append('无有效 AcciMap 编码训练数据, 未拟合 CPDs')
        result['limitations'] = limitations
        result['cpds'] = {}
        return result

    from pgmpy.models import DiscreteBayesianNetwork
    from pgmpy.estimators import BayesianEstimator
    import pandas as pd

    model = DiscreteBayesianNetwork(edges)
    model.add_nodes_from(all_nodes)

    if data is None:
        data = build_training_data(coded_accidents, cause_config_list, filter_empty=False)

    df = pd.DataFrame(data)
    state_names = {node: [0, 1] for node in all_nodes}
    state_names[TARGET_NODE] = list(SEVERITY_STATES)

    try:
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', FutureWarning)
            estimator = BayesianEstimator(model, df, state_names=state_names)
            cpds = estimator.get_parameters(prior_type='BDeu', equivalent_sample_size=10)
        model.add_cpds(*cpds)
    except Exception as e:
        result['status'] = 'failed'
        result['message'] = f'BN fit failed: {e}'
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
        action_value = action.get('value')
        return TabularCPD(
            var,
            len(states),
            [[1.0] if state == action_value else [0.0] for state in states],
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


def _adapt_legacy_target(model, evidence, variables):
    """
    向后兼容旧调用方（如 reverseTraceService.js）传入的 'accident' 变量名:
    当模型已切换为条件结局节点 'severity' 且不含 'accident' 时，将查询变量映射为 'severity'
    并移除无效的常数证据 'accident'。
    """
    model_nodes = set(model.get('nodes', []))
    remapped = {}
    safe_evidence = dict(evidence or {})
    if 'accident' in safe_evidence and 'accident' not in model_nodes:
        safe_evidence.pop('accident', None)
    safe_vars = []
    seen = set()
    for var in (variables or []):
        mapped = var
        if var == 'accident' and 'accident' not in model_nodes and TARGET_NODE in model_nodes:
            mapped = TARGET_NODE
            remapped['accident'] = TARGET_NODE
        if mapped not in seen:
            safe_vars.append(mapped)
            seen.add(mapped)
    return safe_evidence, safe_vars, remapped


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
    safe_evidence, safe_vars, remapped = _adapt_legacy_target(model, evidence, query_vars)
    infer = _variable_elimination(model)
    limitations = [CONDITIONAL_SEVERITY_LIMITATION]
    if remapped:
        limitations.append('旧查询变量 accident 已映射至条件结局节点 severity（493 号令事故严重度等级）。')
    response = {
        "status": "ok",
        "posteriors": query_marginal_posteriors(infer, safe_evidence, safe_vars),
        "target_node": TARGET_NODE if TARGET_NODE in set(model.get('nodes', [])) else None,
        "limitations": limitations,
    }
    if remapped:
        response["remapped_vars"] = remapped
    return response


def intervention(model, evidence, action, query_vars):
    safe_evidence, safe_vars, remapped = _adapt_legacy_target(model, evidence, query_vars)
    infer = _variable_elimination(model, action)
    limitations = [CONDITIONAL_SEVERITY_LIMITATION]
    if remapped:
        limitations.append('旧查询变量 accident 已映射至条件结局节点 severity（493 号令事故严重度等级）。')
    response = {
        "status": "ok",
        "posteriors": query_marginal_posteriors(infer, safe_evidence, safe_vars),
        "target_node": TARGET_NODE if TARGET_NODE in set(model.get('nodes', [])) else None,
        "limitations": limitations,
    }
    if remapped:
        response["remapped_vars"] = remapped
    return response


def mpe(model, evidence, variables):
    safe_evidence, safe_vars, _remapped = _adapt_legacy_target(model, evidence, variables)
    evidence_keys = set(safe_evidence.keys())
    query_vars = [var for var in safe_vars if var not in evidence_keys]
    out = {k: int(v) for k, v in safe_evidence.items() if k in safe_vars}
    if query_vars:
        infer = _variable_elimination(model)
        result = infer.map_query(variables=query_vars, evidence=safe_evidence, show_progress=False)
        out.update({k: int(v) for k, v in result.items()})
    return {"status": "ok", "mpe": out}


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
