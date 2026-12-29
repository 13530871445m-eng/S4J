# 半导体特气柜专业验证手册 v1

本手册定义双轮盲标的输入边界、场景可用性、关键失效模式、HAZOP 偏差、屏障独立性、LOPA 可定量性、证据引用、确定性等级与不确定性原因字段。手册只作为协议元数据，不替代外部专业核验。

## 适用范围与上限

- 仅覆盖硅烷、氢气、氯气 × 气柜模板，共 24 例。
- 内部验证通过后的最高状态是 `internally-validated`。
- 未完成官方原件人工签字的来源必须保持 `candidate`，不得写成已核验。
- 仿真曲线不代表现场观测，也不构成设备控制指令。

## 盲标输入边界

标注人员只能看到案例编号、物质、场景类型和场景输入。禁止发放：

- 算法输出、参考答案、`reference_json`
- 另一轮标注结果
- 模型对比或自动评分

两轮文件哈希必须不同。手册哈希必须与项目冻结哈希一致。

## 操作性判级

### 场景可用性 `scenarioUsability`

- `usable`：输入完整，单位可换算，物质与设备模板匹配。
- `unclear`：关键边界缺失，但仍可识别工况类型。
- `unusable`：孔径、压力、温度或体积非法，或物质超出 P1 范围。

### 关键失效模式 `failureModes`

至少覆盖气柜 5 个核心部件：连接件泄漏、减压/RFO 失效、切断阀不可用、探测延迟、排风失效。使用设备模板中的失效模式原文，不自行改写。

### HAZOP 偏差 `hazopDeviation`

按 `引导词 + 参数` 记录，例如 `more pressure`、`none ventilation`。每条偏差必须能回溯到 `sourceRef + sourceLocator`。

### 屏障独立性 `barrierIndependence`

- `independent`：探测、切断、排风分属不同独立组。
- `shared-cause`：存在共因或共用独立组。
- `unclear`：独立组未声明。

### LOPA 可定量性 `lopaQuantifiability`

- `quantifiable`：启动频率与各 IPL 的 PFD、独立组齐全，且无独立性冲突。
- `not-quantifiable`：缺频率或缺独立组。
- `invalid-independence`：检出共用独立组，缓解后频率必须为空。

### 证据与确定性

- `evidenceRefs` 只能引用可见来源 ID。
- `certainty` 取 `high` / `medium` / `low`。
- `uncertaintyReasons` 记录候选来源、仿真边界、阈值未核验等原因。
- `rationale` 必须引用场景字段或来源定位，不得写“必然安全”“绝对准确”。

## 争议处理

两轮在任一必填字段不一致即记为争议。争议未清零前不得冻结。复核决定写入后不可覆盖。

## 晋级条件

同时满足以下条件才允许运行内部验证：

1. round-a 与 round-b 各 24 例且文件哈希不同。
2. 24 例均有不可变人工复核。
3. 争议全部 resolved。
4. 冻结快照哈希存在。
5. 九项指标全部达到 `benchmark-manifest.json` 门槛，且 `notEvaluableCount === 0`。
