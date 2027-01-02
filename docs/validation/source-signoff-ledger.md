# 特气来源原件核验台账

本台账只记录人工对照正版现行原件后的签字。代理不得代签，也不得把未核验来源标成 `verified`。

状态约定：

- `candidate`：尚未完成原件核对。
- `verified`：必须同时具备核验人、核验日期、精确条文/表号，以及非泛首页 URL。

## P1 优先 9 条

| 来源 ID | 原件 | 精确条文/表号 | 核验人 | 核验日期 | 状态 |
| --- | --- | --- | --- | --- | --- |
| nist-silane | NIST Chemistry WebBook: Silane | 待人工填写 |  |  | candidate |
| nist-h2 | NIST Chemistry WebBook: Hydrogen | 待人工填写 |  |  | candidate |
| nist-chlorine | NIST Chemistry WebBook: Chlorine | 待人工填写 |  |  | candidate |
| niosh-npg | NIOSH Pocket Guide / IDLH | 待人工填写 |  |  | candidate |
| epa-aegl-tsds | EPA AEGL TSD / 数值表 | 待人工填写 |  |  | candidate |
| osha-hydrogen | OSHA 29 CFR 1910.103 | 待人工填写 |  |  | candidate |
| gb-50646-2020 | GB 50646-2020 及住建部后续强制规范替代效力 | 待人工填写 |  |  | candidate |
| gb-t-50493-2019 | GB/T 50493-2019 | 待人工填写 |  |  | candidate |
| gbz-2-1-2019 | GBZ 2.1-2019 表1 | 待人工填写 |  |  | candidate |

## P2 新增候选来源（未签字前一律 candidate）

| 来源 ID | 原件 | 精确条文/表号 | 核验人 | 核验日期 | 状态 |
| --- | --- | --- | --- | --- | --- |
| nist-phosphine | NIST Chemistry WebBook: Phosphine | 待人工填写 |  |  | candidate |
| nist-arsine | NIST Chemistry WebBook: Arsine | 待人工填写 |  |  | candidate |
| nist-ammonia | NIST Chemistry WebBook: Ammonia | 待人工填写 |  |  | candidate |
| tno-probit | TNO Green Book / Probit 系数原件 | 待人工填写 |  |  | candidate |

## 商业标准（未签字前一律 candidate）

| 来源 ID | 状态 |
| --- | --- |
| semi-s2 | candidate |
| cga-g13 | candidate |
| nfpa-318 | candidate |
| nfpa-silane | candidate |
| iec-61511 | candidate |
| isa-84 | candidate |
| aiha-chlorine | candidate |

## 经典事故种子

| ID | 案例 | 状态 |
| --- | --- | --- |
| 517 | 大阪大学硅烷相关气体燃爆（日期待核） | candidate |
| 518 | 台湾硅烷换瓶泄漏（日期待核） | candidate |
| 519 | 挪威 Sandvika 氢气燃爆 | candidate |
| 520 | DPC Enterprises 氯气泄漏 | candidate |
| 521 | 重庆天原氯气泄漏爆炸 | candidate |

## 待人工核验后补录的数值数据（代理未填写）

以下数值需要人工对照正版原件/官方数值表并签字后，才能从 `candidate` 升级为 `verified`；代理不得代签，也不得凭记忆或二手转述补填：

| 数据项 | 涉及物质 | 当前状态 | 核验所需原件 |
| --- | --- | --- | --- |
| `properties.probit`（a、b、n、concentrationUnit） | silane / hydrogen / chlorine / phosphine / arsine / ammonia（6 种全部缺失） | Probit 始终返回 `data-insufficient` | TNO Green Book / Purple Book 对应物质的 Probit 系数表原件，需记录表号、页码与浓度单位（ppm 或 mg/m³） |
| `aeglTables` 的 10 / 30 / 240 / 480 min 值 | silane-v1、chlorine-v1 仅有 60 min 已声明值 | 缺失时长按保守更长时长（60 min）替代 | US EPA AEGL 终版数值表原件对应时长数值 |
| 20 条来源的精确定位 | 全部来源 | `candidate`（`source-signoff-ledger.md` 上表待人工填写） | 官方标准/法规/手册正版原件 |

补录时请同时填写：核验人、核验日期、精确条文/表号；完成后方可把对应来源或数值的核验状态升级为 `verified`。

## 合规规则口径复核记录（代理复核，待人工签字）

以下为实现与规则标题的对应关系复核，供人工核对原件时逐条确认；规则条文核验状态仍保持 `candidate`：

| 规则 | 实现口径（复核后） | 复核备注 |
| --- | --- | --- |
| SG-R01 | 局部排风可用且排风量 > 0 | — |
| SG-R02 | 探测阈值不得高于 `min(25% LEL, 最低正值毒性参考)`，同时覆盖可燃与毒性限值 | 原标题只提 AEGL-2，已改为与实现一致的表述；最低毒性参考含 REL-TWA/AEGL/MAC/IDLH/PEL 等，偏保守 |
| SG-R03 | 毒性或自燃物质必须有可用紧急切断 | — |
| SG-R04 | 上游压力 ≥ 0.5 MPa 时必须声明 RFO 孔径 | 压力按 SI 换算 |
| SG-R05 | 表决逻辑所需的探测器数量与声明一致（1oo1=1，1oo2/2oo2=2，2oo3=3） | — |
| SG-R06 | 洗涤塔可用且尾气去除效率 > 0 | — |
| SG-R07 | VMB 模板须声明探测与切断屏障，且当前场景两者均可用 | 原标题只提“隔离与泄漏探测”，已改为与实现一致的表述 |
| SG-R08 | PH3/AsH3 的 AEGL-1 必须保持 NR，不得出现数值 | — |
| SG-R09 | 声明为液化/两相储存时，释放模式必须为两相闪蒸；气相储存不强制 | 与两相状态校验及回退限制联动 |
| SG-R10 | 保护层存在缺失或重复独立分组时判 fail，除非显式声明共因（含表单共因开关、`commonCause: true`） | — |
