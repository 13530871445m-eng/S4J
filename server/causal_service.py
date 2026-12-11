"""
SCM 干预服务。对外的 counterfactual 动作是截断因子化 do 干预，不是 Twin Network。

参考:
  - Pearl, J. (2009). Causality: Models, Reasoning and Inference (2nd ed.).
    Cambridge University Press. Ch.3 (Interventions & do-calculus)

实现层次:
  1. do(X=x): 截断入边 (Pearl 2009 Ch.3, truncated factorization)
  2. 后门调整: P(Y|do(X)) = Σ_z P(Y|X,Z=z) P(Z=z) (Pearl 2009 Ch.3, backdoor criterion)
  3. counterfactual 动作复用第 1 层，并在元数据中写明适用边界。
     twin_network_counterfactual() 仍留在文件中，但不再接入对外入口：
     它只对外生根节点做 abduction，还会把下游事实证据送进反事实世界。

输入: stdin JSON
输出: stdout JSON
所有结果包含 source ('scm' 成功 / 'heuristic-fallback' 降级)、citation、method 字段。
当 pgmpy 不可用或计算失败时，降级到专家先验链式结构 (L6→L5→L4→L3→L2→L1→accident) 上的简化推理。
"""

import sys
import json
import itertools
import importlib.util

REQUIRED = ["pgmpy"]

DO_METHOD = 'truncated-factorization'
DO_CITATION = 'Pearl 2009 Ch.3 (do-calculus, truncated factorization)'
DO_LIMITATIONS = [
    '当前结果是截断因子化 do 干预，不是完整的 Balke-Pearl Twin Network。',
    '未还原各节点外生噪声，不能解释为个体反事实。',
    '目标节点 accident 在现有样本中恒为 1，查询该节点时不能解释为事故发生概率。',
]


def _do_claim():
    return {
        'method': DO_METHOD,
        'citation': DO_CITATION,
        'limitations': list(DO_LIMITATIONS),
    }

# 专家先验链式结构 (AcciMap 六层 + accident)，用于 pgmpy 不可用时的降级推理
HEURISTIC_CHAIN = ['L6', 'L5', 'L4', 'L3', 'L2', 'L1', 'accident']
HEURISTIC_P_L6 = 0.30        # P(L6=1) 先验
HEURISTIC_P_ACTIVE = 0.55    # P(child=1 | parent=1)
HEURISTIC_P_IDLE = 0.12      # P(child=1 | parent=0)
HEURISTIC_P_ACCIDENT = {0: 0.08, 1: 0.65}  # P(accident=1 | L1=0/1)


def check_deps():
    """返回缺失的依赖模块列表。"""
    return [m for m in REQUIRED if importlib.util.find_spec(m) is None]


# ============ 启发式降级路径 (纯 Python, 无 pgmpy 依赖) ============

def heuristic_marginals():
    """计算链式结构上各节点的边缘概率 P(node=1)。"""
    m = {'L6': HEURISTIC_P_L6}
    for i in range(1, len(HEURISTIC_CHAIN)):
        parent = HEURISTIC_CHAIN[i - 1]
        node = HEURISTIC_CHAIN[i]
        p_parent = m[parent]
        if node == 'accident':
            m[node] = (HEURISTIC_P_ACCIDENT[1] * p_parent
                       + HEURISTIC_P_ACCIDENT[0] * (1 - p_parent))
        else:
            m[node] = (HEURISTIC_P_ACTIVE * p_parent
                       + HEURISTIC_P_IDLE * (1 - p_parent))
    return m


def heuristic_do(variable, value):
    """在链式结构上施加 do(variable=value)，向下传播。"""
    m = heuristic_marginals()
    if variable not in HEURISTIC_CHAIN:
        return m
    m[variable] = float(value)
    idx = HEURISTIC_CHAIN.index(variable)
    for i in range(idx + 1, len(HEURISTIC_CHAIN)):
        parent = HEURISTIC_CHAIN[i - 1]
        node = HEURISTIC_CHAIN[i]
        p_parent = m[parent]
        if node == 'accident':
            m[node] = (HEURISTIC_P_ACCIDENT[1] * p_parent
                       + HEURISTIC_P_ACCIDENT[0] * (1 - p_parent))
        else:
            m[node] = (HEURISTIC_P_ACTIVE * p_parent
                       + HEURISTIC_P_IDLE * (1 - p_parent))
    return m


def heuristic_do_response(variable, value, query_var='accident', evidence=None):
    """启发式 do(X=x) 响应。"""
    if variable is None or value is None:
        return {
            'status': 'error',
            'error': 'Missing variable or value for do-operator',
            'method': 'do-operator',
            'citation': 'Pearl 2009 Ch.3',
            'source': 'heuristic-fallback',
        }
    m_baseline = heuristic_marginals()
    if variable not in HEURISTIC_CHAIN:
        # 变量不在链上：返回无效应结果（与基线相同）
        p = m_baseline.get(query_var, 0.0)
        return {
            'status': 'ok',
            'posteriors': {query_var: {0: 1 - p, 1: p}},
            'intervened_risk': p,
            'baseline_risk': p,
            'reduction_pct': 0.0,
            'query_var': query_var,
            'method': 'do-operator',
            'citation': 'Pearl 2009 Ch.3 (heuristic chain, no-effect fallback)',
            'source': 'heuristic-fallback',
        }
    m_cf = heuristic_do(variable, value)
    p = m_cf.get(query_var, m_baseline.get(query_var, 0.0))
    p_base = m_baseline.get(query_var, 0.0)
    return {
        'status': 'ok',
        'posteriors': {query_var: {0: 1 - p, 1: p}},
        'intervened_risk': p,
        'baseline_risk': p_base,
        'reduction_pct': round((p_base - p) * 100 / p_base, 2) if p_base > 0 else 0.0,
        'query_var': query_var,
        'method': 'do-operator',
        'citation': 'Pearl 2009 Ch.3 (heuristic chain approximation)',
        'source': 'heuristic-fallback',
    }


def heuristic_backdoor(treatment, outcome, confounders):
    """启发式后门调整：链上 do(X) 即等价于切断后门路径。"""
    if treatment not in HEURISTIC_CHAIN or outcome not in HEURISTIC_CHAIN:
        return {
            'status': 'error',
            'error': 'treatment or outcome not in heuristic chain',
            'method': 'backdoor-adjustment',
            'citation': 'Pearl 2009 Ch.3',
            'source': 'heuristic-fallback',
        }
    m_do_1 = heuristic_do(treatment, 1)
    m_do_0 = heuristic_do(treatment, 0)
    p_y_do_1 = m_do_1.get(outcome, 0.0)
    p_y_do_0 = m_do_0.get(outcome, 0.0)
    return {
        'status': 'ok',
        'effect': {0: 1 - p_y_do_1, 1: p_y_do_1},
        'effect_do_x0': {0: 1 - p_y_do_0, 1: p_y_do_0},
        'ate': p_y_do_1 - p_y_do_0,
        'treatment': treatment,
        'outcome': outcome,
        'confounders': list(confounders or []),
        'method': 'backdoor-adjustment',
        'citation': 'Pearl 2009 Ch.3 (backdoor criterion, heuristic chain)',
        'source': 'heuristic-fallback',
    }


def heuristic_twin_network(variable, observed_value, counterfactual_value, outcome, evidence):
    """启发式 do 干预。函数名保留给旧调用，返回元数据不再声称 Twin Network。"""
    claim = _do_claim()
    if variable is None or outcome is None:
        return {
            'status': 'error',
            'error': 'Missing variable or outcome for counterfactual',
            **claim,
            'source': 'heuristic-fallback',
        }
    m_obs = heuristic_marginals()
    if variable not in HEURISTIC_CHAIN:
        p_baseline = m_obs.get(outcome, 0.0)
        return {
            'status': 'ok',
            'baseline': {0: 1 - p_baseline, 1: p_baseline},
            'intervened': {0: 1 - p_baseline, 1: p_baseline},
            'baseline_risk': p_baseline,
            'intervened_risk': p_baseline,
            'reduction': 0.0,
            'reduction_pct': 0.0,
            **claim,
            'source': 'heuristic-fallback',
        }
    m_cf = heuristic_do(variable, counterfactual_value)
    p_baseline = m_obs.get(outcome, 0.0)
    p_intervened = m_cf.get(outcome, 0.0)
    reduction = (p_baseline - p_intervened) / p_baseline if p_baseline > 0 else 0.0
    return {
        'status': 'ok',
        'baseline': {0: 1 - p_baseline, 1: p_baseline},
        'intervened': {0: 1 - p_intervened, 1: p_intervened},
        'baseline_risk': p_baseline,
        'intervened_risk': p_intervened,
        'reduction': reduction,
        'reduction_pct': round(reduction * 100, 2),
        **claim,
        'source': 'heuristic-fallback',
    }


# ============ pgmpy SCM 推理路径 ============

def _build_bn(model):
    """从 model dict (edges + cpds) 构建 DiscreteBayesianNetwork。"""
    from pgmpy.models import DiscreteBayesianNetwork
    from pgmpy.factors.discrete import TabularCPD

    edges = [tuple(e) for e in model.get('edges', [])]
    bn = DiscreteBayesianNetwork(edges)
    nodes = list(model.get('cpds', {}).keys())
    bn.add_nodes_from(nodes)
    for var, cpd_data in model.get('cpds', {}).items():
        state_names = cpd_data.get('state_names') or {var: cpd_data['states']}
        cpd = TabularCPD(
            var, len(cpd_data['states']),
            cpd_data['values'],
            evidence=cpd_data.get('evidence') or None,
            evidence_card=cpd_data.get('evidence_card') or None,
            state_names=state_names,
        )
        bn.add_cpds(cpd)
    return bn


def _build_intervened_bn(model, variable, value):
    """层次 1 辅助: 构建 do(variable=value) 后的截断 BN。
    - 删除所有指向 variable 的入边 (truncated factorization)
    - variable 的 CPD 替换为 point mass at value
    - 其他节点的 CPD 保持不变 (出边保留, 子节点仍依赖 variable)
    """
    from pgmpy.models import DiscreteBayesianNetwork
    from pgmpy.factors.discrete import TabularCPD

    edges = [tuple(e) for e in model.get('edges', []) if e[1] != variable]
    bn = DiscreteBayesianNetwork(edges)
    bn.add_nodes_from(list(model.get('cpds', {}).keys()))
    for var, cpd_data in model.get('cpds', {}).items():
        state_names = cpd_data.get('state_names') or {var: cpd_data['states']}
        if var == variable:
            n_states = len(cpd_data['states'])
            values = [[1.0 if i == value else 0.0] for i in range(n_states)]
            cpd = TabularCPD(var, n_states, values, state_names={var: cpd_data['states']})
        else:
            cpd = TabularCPD(
                var, len(cpd_data['states']),
                cpd_data['values'],
                evidence=cpd_data.get('evidence') or None,
                evidence_card=cpd_data.get('evidence_card') or None,
                state_names=state_names,
            )
        bn.add_cpds(cpd)
    return bn


def do_intervention(model, variable, value, evidence=None, query_var='accident'):
    """层次 1: do(X=x) 截断入边 (Pearl 2009 Ch.3, truncated factorization)。

    输入:
      model: {edges, cpds} BN 结构
      variable: 干预变量名
      value: 干预值
      evidence: 额外观测证据 dict
      query_var: 查询变量

    返回: dict 含 posteriors / intervened_risk / baseline_risk / source='scm' / method / citation。
    """
    from pgmpy.inference import VariableElimination

    evidence = dict(evidence or {})
    # do-operator 下 variable 由干预设定, 不能作为观测证据
    evidence.pop(variable, None)

    bn_obs = _build_bn(model)
    bn_intervened = _build_intervened_bn(model, variable, value)

    infer_obs = VariableElimination(bn_obs)
    infer_int = VariableElimination(bn_intervened)

    # 基线 P(query_var | evidence)
    res_base = infer_obs.query(variables=[query_var], evidence=evidence, show_progress=False)
    baseline_dist = {
        s: float(p) for s, p in zip(res_base.state_names[query_var], res_base.values)
    }

    # 干预后 P(query_var | do(variable=value), evidence)
    res_int = infer_int.query(variables=[query_var], evidence=evidence, show_progress=False)
    intervened_dist = {
        s: float(p) for s, p in zip(res_int.state_names[query_var], res_int.values)
    }

    # 二元结果时取 state=1 作为 "事件发生" 概率
    baseline_p = baseline_dist.get(1, baseline_dist.get('1', 0.0))
    intervened_p = intervened_dist.get(1, intervened_dist.get('1', 0.0))

    return {
        'status': 'ok',
        'posteriors': intervened_dist,
        'baseline_posteriors': baseline_dist,
        'intervened_risk': intervened_p,
        'baseline_risk': baseline_p,
        'reduction_pct': round((baseline_p - intervened_p) * 100 / baseline_p, 2) if baseline_p > 0 else 0.0,
        'query_var': query_var,
        'intervention': {'variable': variable, 'value': value},
        'method': 'do-operator',
        'citation': 'Pearl 2009 Ch.3 (do-calculus, truncated factorization)',
        'source': 'scm',
    }


def backdoor_adjustment(model, treatment, outcome, confounders, evidence=None, treatment_value=1):
    """层次 2: 后门调整 P(Y|do(X=x)) = Σ_z P(Y|X=x, Z=z) P(Z=z) (Pearl 2009 Ch.3)。

    若提供额外证据 E, 则计算 P(Y|do(X=x), E) = Σ_z P(Y|X=x, Z=z, E) P(Z=z | E)。
    同时计算 ATE = E[Y|do(X=1)] - E[Y|do(X=0)] (二元结果时)。
    """
    from pgmpy.inference import VariableElimination
    import numpy as np

    evidence = dict(evidence or {})
    confounders = list(confounders or [])
    # 后门证据中不应包含 treatment (由 do 设定)
    evidence.pop(treatment, None)

    bn = _build_bn(model)
    infer = VariableElimination(bn)

    cpds = model.get('cpds', {})
    if treatment not in cpds:
        raise ValueError(f"Treatment {treatment} not found in model")
    if outcome not in cpds:
        raise ValueError(f"Outcome {outcome} not found in model")
    for z in confounders:
        if z not in cpds:
            raise ValueError(f"Confounder {z} not found in model")

    conf_states = [cpds[z]['states'] for z in confounders]
    outcome_states = cpds[outcome]['states']

    # 预计算 P(Z | E) 一次
    if confounders:
        res_z = infer.query(variables=confounders, evidence=evidence, show_progress=False)
        z_arr = np.asarray(res_z.values)
        z_state_names = [res_z.state_names[z] for z in confounders]
    else:
        z_arr = None
        z_state_names = None

    combos = list(itertools.product(*conf_states)) if conf_states else [()]

    def _compute_effect(t_val):
        effect_dist = {s: 0.0 for s in outcome_states}
        failed = 0
        for combo in combos:
            z_evidence = dict(evidence)
            z_evidence[treatment] = t_val
            for z_var, z_val in zip(confounders, combo):
                z_evidence[z_var] = z_val

            if confounders:
                idx = tuple(
                    z_state_names[i].index(combo[i]) for i in range(len(confounders))
                )
                p_z = float(z_arr[idx])
            else:
                p_z = 1.0

            try:
                res_y = infer.query(variables=[outcome], evidence=z_evidence, show_progress=False)
                y_dist = {
                    s: float(p) for s, p in zip(res_y.state_names[outcome], res_y.values)
                }
            except Exception:
                failed += 1
                continue

            for s in outcome_states:
                effect_dist[s] += p_z * y_dist.get(s, 0.0)

        if failed == 0:
            total = sum(effect_dist.values())
            if total > 0:
                effect_dist = {s: p / total for s, p in effect_dist.items()}
        return effect_dist, failed

    effect_dist, failed_primary = _compute_effect(treatment_value)

    # ATE: E[Y|do(X=1)] - E[Y|do(X=0)] (二元结果时计算)
    ate = None
    failed_other = 0
    if len(outcome_states) == 2:
        other_val = 0 if treatment_value == 1 else 1
        effect_other, failed_other = _compute_effect(other_val)
        if treatment_value == 1:
            d1, d0 = effect_dist, effect_other
        else:
            d1, d0 = effect_other, effect_dist
        p_y_do_1 = d1.get(1, d1.get('1', 0.0))
        p_y_do_0 = d0.get(1, d0.get('1', 0.0))
        ate = p_y_do_1 - p_y_do_0

    failed_strata = failed_primary + failed_other
    return {
        'status': 'degraded' if failed_strata else 'ok',
        'effect': effect_dist,
        'ate': ate,
        'failedStrata': failed_strata,
        'treatment': treatment,
        'outcome': outcome,
        'confounders': confounders,
        'treatment_value': treatment_value,
        'method': 'backdoor-adjustment',
        'citation': 'Pearl 2009 Ch.3 (backdoor criterion, adjustment formula)',
        'source': 'scm-partial' if failed_strata else 'scm',
    }


def twin_network_counterfactual(model, variable, observed_value, counterfactual_value,
                                outcome, evidence=None):
    """未接入对外入口。只对根节点做 abduction，不能当作完整 Twin Network。

    层次 3 草稿: Twin Network 反事实 (Balke & Pearl 1994)。

    Pearl 三步法:
      1. Abduction: P(U | X=x_obs, E) 对外生变量 U
      2. Action: 在反事实世界截断 variable 入边, 设为 counterfactual_value
      3. Prediction: P(Y_{X=x_cf} | X=x_obs, E)

    Twin Network 构造:
      - World 1 (观察世界): 原始 BN + 证据 {X=x_obs, E} → 推断外生变量后验
      - World 2 (反事实世界): 截断 BN + do(X=x_cf) + 外生节点 CPD 替换为 World 1 后验
      - 共享外生变量实现 Twin Network 的耦合
    """
    from pgmpy.inference import VariableElimination
    from pgmpy.models import DiscreteBayesianNetwork
    from pgmpy.factors.discrete import TabularCPD

    evidence = dict(evidence or {})
    cpds_data = model.get('cpds', {})
    edges = [tuple(e) for e in model.get('edges', [])]

    if variable not in cpds_data:
        raise ValueError(f"Variable {variable} not found in model")
    if outcome not in cpds_data:
        raise ValueError(f"Outcome {outcome} not found in model")

    # === World 1: 观察世界 (abduction) ===
    bn_obs = _build_bn(model)
    infer_obs = VariableElimination(bn_obs)

    abduction_evidence = dict(evidence)
    abduction_evidence[variable] = observed_value

    # 基线 P(Y | X=x_obs, E)
    res_baseline = infer_obs.query(
        variables=[outcome], evidence=abduction_evidence, show_progress=False
    )
    baseline_dist = {
        s: float(p) for s, p in zip(res_baseline.state_names[outcome], res_baseline.values)
    }

    # 识别外生节点 (无入边)
    incoming = {e[1] for e in edges}
    root_nodes = [n for n in cpds_data if n not in incoming]

    # Abduction: P(U | X=x_obs, E)
    abducted = {}
    abduction_fallbacks = []
    for root in root_nodes:
        states = cpds_data[root]['states']
        if root in abduction_evidence:
            val = abduction_evidence[root]
            abducted[root] = {s: (1.0 if s == val else 0.0) for s in states}
        else:
            try:
                res = infer_obs.query(
                    variables=[root], evidence=abduction_evidence, show_progress=False
                )
                abducted[root] = {
                    s: float(p) for s, p in zip(res.state_names[root], res.values)
                }
            except Exception:
                abducted[root] = {s: 1.0 / len(states) for s in states}
                abduction_fallbacks.append(root)

    # === World 2: 反事实世界 (action + prediction) ===
    cf_edges = [e for e in edges if e[1] != variable]
    bn_cf = DiscreteBayesianNetwork(cf_edges)
    bn_cf.add_nodes_from(list(cpds_data.keys()))
    for var, cpd_data in cpds_data.items():
        state_names = cpd_data.get('state_names') or {var: cpd_data['states']}
        states = cpd_data['states']
        if var == variable:
            # do(X=x_cf): point mass at counterfactual value
            n_states = len(states)
            values = [[1.0 if i == counterfactual_value else 0.0] for i in range(n_states)]
            cpd = TabularCPD(var, n_states, values, state_names={var: states})
        elif var in abducted:
            # 外生节点: 用 World 1 abduction 后验替换 CPD (共享外生变量)
            n_states = len(states)
            values = [[abducted[var][s]] for s in states]
            cpd = TabularCPD(var, n_states, values, state_names={var: states})
        else:
            cpd = TabularCPD(
                var, len(states),
                cpd_data['values'],
                evidence=cpd_data.get('evidence') or None,
                evidence_card=cpd_data.get('evidence_card') or None,
                state_names=state_names,
            )
        bn_cf.add_cpds(cpd)

    infer_cf = VariableElimination(bn_cf)

    # 反事实世界证据: 排除 do-variable (已由 point mass 固定)
    cf_evidence = {k: v for k, v in evidence.items() if k != variable}

    # P(Y_{X=x_cf} | X=x_obs, E)
    res_cf = infer_cf.query(variables=[outcome], evidence=cf_evidence, show_progress=False)
    intervened_dist = {
        s: float(p) for s, p in zip(res_cf.state_names[outcome], res_cf.values)
    }

    # 二元结果时 reduction = (baseline - intervened) / baseline
    baseline_p = baseline_dist.get(1, baseline_dist.get('1', 0.0))
    intervened_p = intervened_dist.get(1, intervened_dist.get('1', 0.0))
    reduction = (baseline_p - intervened_p) / baseline_p if baseline_p > 0 else 0.0

    return {
        'status': 'degraded' if abduction_fallbacks else 'ok',
        'baseline': baseline_dist,
        'intervened': intervened_dist,
        'baseline_risk': baseline_p,
        'intervened_risk': intervened_p,
        'reduction': reduction,
        'reduction_pct': round(reduction * 100, 2),
        'abducted_roots': list(abducted.keys()),
        'abductionFallbacks': abduction_fallbacks,
        'variable': variable,
        'observed_value': observed_value,
        'counterfactual_value': counterfactual_value,
        'outcome': outcome,
        'method': 'twin-network',
        'citation': 'Balke & Pearl 1994',
        'source': 'scm-partial' if abduction_fallbacks else 'scm',
    }


# ============ Legacy 接口 (向后兼容 traceService.js) ============

def counterfactual_do(model, variable, observed_value, counterfactual_value, outcome, evidence=None):
    """Public counterfactual: truncated factorization, with the claim attached."""
    evidence = dict(evidence or {})
    evidence.pop(variable, None)
    result = do_intervention(model, variable, counterfactual_value, evidence, outcome)
    result.update(_do_claim())
    result['baseline'] = result.get('baseline_posteriors')
    result['intervened'] = result.get('posteriors')
    result['outcome'] = outcome
    result['variable'] = variable
    result['observed_value'] = observed_value
    result['counterfactual_value'] = counterfactual_value
    baseline = result.get('baseline_risk') or 0.0
    intervened = result.get('intervened_risk') or 0.0
    result['reduction'] = (baseline - intervened) / baseline if baseline > 0 else 0.0
    return result


def counterfactual(model, intervention, evidence, query_var='accident', baseline_risk=None):
    """Legacy 入口: do(intervention['variable']=intervention['value'])。

    保留以兼容 server/traceService.js 的 calculateScmScenario 调用约定
    (传入 model/intervention/evidence/query_var/baseline_risk)。
    """
    result = do_intervention(
        model,
        intervention['variable'],
        intervention['value'],
        evidence,
        query_var,
    )
    # 调用方提供的 baseline_risk 来自实际事故数据, 优先用于 reduction 计算
    if baseline_risk is not None:
        br = float(baseline_risk)
        result['baseline_risk'] = br
        ip = result['intervened_risk']
        result['reduction_pct'] = round((br - ip) * 100 / br, 2) if br > 0 else 0.0
    return result


# ============ 主入口 ============

def _dispatch_heuristic(payload, action):
    """统一启发式降级分发。"""
    if action == 'do':
        return heuristic_do_response(
            payload.get('variable'),
            payload.get('value'),
            payload.get('query_var', 'accident'),
            payload.get('evidence'),
        )
    if action == 'backdoor':
        return heuristic_backdoor(
            payload.get('treatment'),
            payload.get('outcome'),
            payload.get('confounders', []),
        )
    if action == 'counterfactual':
        return heuristic_twin_network(
            payload.get('variable'),
            payload.get('observed_value'),
            payload.get('counterfactual_value'),
            payload.get('outcome', 'accident'),
            payload.get('evidence'),
        )
    if action is None and 'intervention' in payload:
        intervention = payload['intervention']
        result = heuristic_do_response(
            intervention.get('variable'),
            intervention.get('value'),
            payload.get('query_var', 'accident'),
            payload.get('evidence'),
        )
        # 调用方提供的 baseline_risk 覆盖启发式估计 (用于 reduction)
        if payload.get('baseline_risk') is not None:
            br = float(payload['baseline_risk'])
            ip = result['intervened_risk']
            # 若变量不在链上 (无效应), 用 baseline 作为 intervened 使 reduction=0
            if result.get('reduction_pct') == 0.0:
                result['intervened_risk'] = br
                result['reduction_pct'] = 0.0
            else:
                result['baseline_risk'] = br
                result['reduction_pct'] = round((br - ip) * 100 / br, 2) if br > 0 else 0.0
        return result
    return {
        'status': 'error',
        'error': f'Unknown action: {action}',
        'method': 'none',
        'citation': '',
        'source': 'heuristic-fallback',
    }


def _dispatch_scm(payload, action):
    """pgmpy SCM 路径分发。"""
    model = payload.get('model', {})
    if action == 'do':
        return do_intervention(
            model,
            payload['variable'],
            payload['value'],
            payload.get('evidence', {}),
            payload.get('query_var', 'accident'),
        )
    if action == 'backdoor':
        return backdoor_adjustment(
            model,
            payload['treatment'],
            payload['outcome'],
            payload.get('confounders', []),
            payload.get('evidence'),
            payload.get('treatment_value', 1),
        )
    if action == 'counterfactual':
        return counterfactual_do(
            model,
            payload['variable'],
            payload.get('observed_value'),
            payload['counterfactual_value'],
            payload.get('outcome', 'accident'),
            payload.get('evidence', {}),
        )
    if action is None and 'intervention' in payload:
        return counterfactual(
            model,
            payload['intervention'],
            payload.get('evidence', {}),
            payload.get('query_var', 'accident'),
            payload.get('baseline_risk'),
        )
    raise ValueError(f'Unknown action: {action}')


def handle_payload(payload):
    action = payload.get('action')
    if check_deps():
        result = _dispatch_heuristic(payload, action)
        result['status'] = result.get('status') or 'degraded'
        result['degraded'] = True
        return result
    try:
        return _dispatch_scm(payload, action)
    except Exception as error:
        try:
            fallback = _dispatch_heuristic(payload, action)
            fallback['scm_error'] = str(error)
            fallback['status'] = 'degraded'
            fallback['degraded'] = True
            return fallback
        except Exception as fallback_error:
            return {
                'status': 'error',
                'error': f'{error}; fallback also failed: {fallback_error}',
                'method': 'none',
                'citation': '',
                'source': 'heuristic-fallback',
            }


def main():
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError as error:
            result = {
                'status': 'error',
                'error': f'Invalid JSON input: {error}',
                'method': 'none',
                'citation': '',
                'source': 'heuristic-fallback',
            }
        else:
            result = handle_payload(payload)
        print(json.dumps(result, ensure_ascii=False))
        sys.stdout.flush()


if __name__ == '__main__':
    main()
