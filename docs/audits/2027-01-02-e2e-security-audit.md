# S4J 2.1.0 关键路径 E2E 与安全审计报告

> 审计日期：2027-01-02　|　审计范围：任务包 4（E2E + 安全审计，只修真缺陷）
> 环境：Windows 11、Node.js 24.22.1、本地 `.venv_runtime` Python 3.12.16、Chrome headless（Playwright 1.66.1）
> 数据：全部使用 `scripts/demo/demoDataset.mjs` 的**合成演示数据**，临时独立库与临时数据目录；未读取或写入真实事故快照、正式运行库、标注文件。

## 1. 关键路径 E2E 检查表

| 路径 | 结果 | 证据（实际运行） |
| --- | --- | --- |
| 启动（合成演示数据） | ✅ 通 | `npm run demo:seed` 写入 16 事故/32 措施/5 会话/6 5-Why；`npm run demo:start` 启动后 `/api/health` 200；`/api/bootstrap` 返回 16 条合成事故 |
| 事故档案查看 | ✅ 通 | `GET /api/accidents/9001` 200；返回事故、2 条措施、5 条 5-Why、1 条分析会话 |
| 事故档案修订 | ✅ 通 | `PUT /api/accidents/9001 {所在车间:"储运车间（审计核验）"}` 200，再查已持久化；空 patch 返回 400「未提供可更新字段。」；5000 字超长直接原因被 1MB 请求体上限约束并正常存储/回读 |
| AcciMap 展示 | ✅ 通 | `POST /api/workbench/analysis {accidentId:"9001"}` → 状态 bundle `trace.accimapLayers` 6 层、6 节点、8 条相似案例；浏览器打开「事故检索列表 → 事故 9001 → 事故溯源 → 全屏查看」正常显示 6 层（含 9002 完整六层） |
| 贝叶斯推断 | ✅ 通 | `POST /api/bn/infer {accidentId:9001}` 200：`accidentProbability=0.5127`、`nodePosteriors=6`；无 Python 时 pgmpy 路径 `/api/bn/inference` 返回 503 `{status:"fallback", degraded:true, message:"spawn python ENOENT"}`，不崩溃 |
| 相似案例检索 | ✅ 通 | `POST /api/gnn/similar {accidentId:9001, limit:5}` 200：`method:"accimap-cause-overlap"`，Top3 = 9002(1)、9003(0.5215)、9013(0.3881)，梯度清晰；UI「事故溯源」显示相似案例与「排序分不是发生概率，也不是已部署的 GNN 推理」说明 |
| 整改闭环 | ✅ 通 | 新增措施 200；未填验证方式直接置「已闭环」→ 400「闭环前需要填写验证方式。」；补验证方式后 → 200「已闭环」 |
| 报告 DOCX/PDF 导出 | ✅ 通 | 调查报告 DOCX 200 / 11,568 字节，PDF 200 / 111,775 字节（`%PDF`）；工作台分析报告 DOCX 200 / 13,602 字节；特气报告 DOCX 200 / 20,076 字节、PDF 200 / 112,506 字节（`%PDF`） |
| 特气模块打开与计算 | ✅ 通 | 浏览器打开特气工作台 → 点击预设 `SiH4 微漏` → 保存场景 → 自动进入后果分析（显示当前工况、质量流率 8.58e-5 kg/s、峰值浓度、`运行 LHS/Sobol 不确定性` 按钮）；API 链路：物质 6/设备 3，创建场景 201，启动运行 202 → `complete`，`result.status:"research"`、compliance `pass`；不确定性 200 `lhs-sobol` |
| 缺失 Python 运行时降级 | ✅ 通（修复后） | 隐藏 `.venv_runtime` 与 `_runtime/python` 并把 PATH 限制为无 Python：`/api/health` 200 且 `pythonSidecar.state:"unavailable"`；分析仍返回基础 bundle（Node 降级）并如实标记 `deepVerification.status:"partial"`、`source:"node"`、消息「Python 语义检索不可用或未启用，已降级为词面与结构化检索…」；工作台报告仍可导出 200；特气分析运行变为 `failed` 且返回可读错误「Python 算法运行时不可用，特气计算未能完成…」；后端进程存活，后续请求正常。修复前同一场景会导致后端退出（见缺陷 D2） |
| 空字段/错误格式导入文件 | ✅ 通（修复后） | `POST /api/reports/parse {}` → 400 `REPORT_PARSE_FAILED` 中文提示；非法 PDF base64 → 400 中文提示；非法 JSON → 400 `INVALID_JSON`；超过 1MB 请求体 → 413 `BODY_TOO_LARGE`（修复前为 500/连接重置，见 D3/D4） |

## 2. 安全审计表

| 检查项 | 结果 | 证据 / 说明 |
| --- | --- | --- |
| 上传类型与大小限制 | ✅ 已限制（修复后提示可读） | `/api/reports/parse` 走 JSON，`readJsonBody` 默认上限 1MB；仅当提供 `fileBase64` 时交给 `server/report_extract_service.py` 在内存中按 PDF 解析（pypdf/pdfplumber），不改写磁盘、不使用 `fileName` 拼路径；非法格式返回 400 中文提示。特气知识包导入显式确认 `IMPORT_S4JPACK`，JSON 上限 12MB、单文件 4MB、总解压 8MB（`server/domains/specialGas/knowledgePack.js`） |
| zip 解压路径穿越 / zip bomb | ✅ 通过 | 知识包只读入内存并按固定白名单条目名读取，不解压到磁盘；`readZipEntryBounded` 对压缩流设置 `maxOutputLength` 硬上限；现有测试 `server/__tests__/specialGasP2Runtime.test.js` 覆盖 `S4JPACK_INVALID_PATH`、缺失文件、超限炸弹；本次全套测试通过 |
| 路径参数穿越 | ✅ 通过 | `GET /api/accidents/..%2F..%2Fserver%2Fworkspace%2Faccidents.json` → 400；`GET /api/accidents/%2e%2e%2fpackage.json` → 400；`GET /api/accidents/not-exist-id` → 404；`sanitizeRecordId` 拒绝 `/`、`\`、`..` 与非法字符。静态资源 `safeJoin` 阻止越出 dist/public，`GET /..%2fpackage.json` → 404 未泄露 |
| XSS（档案字段渲染） | ✅ 通过 | 源码 `v-html`/`innerHTML` 扫描仅见测试注释，无实际用法；Vue 模板默认转义，`SafeMarkdown` 使用纯文本 AST 渲染；浏览器导入含 `<img onerror>`、`<svg onload>`、`<iframe javascript:>`、`<script>` 的档案后打开列表/抽屉/档案闭环，`window.__xss` 为 `null`，恶意 `img/svg/iframe` DOM 数量均为 0，payload 仅以纯文本显示，无页面错误 |
| SQL 注入面 | ✅ 通过 | 查询均使用 `?` 参数绑定；动态表名/列名来自代码内固定常量或白名单（`special_gas_materials` / `special_gas_equipment_templates`、`sessionRepository` 固定表/列、`accidentCurationRepository` 固定条件片段），未发现请求参数拼入 SQL 文本 |
| 密钥与敏感信息暴露 | ✅ 修复后通过 | 修复前公开 `GET /api/health` 返回本机绝对 `databasePath`（缺陷 D1）；修复后仅返回 `databaseConfigured: true/false`。非本地模式未登录访问 `/api/bootstrap`、`/api/ai/config`、`POST /api/reports/parse` 均 401；`GET /.env` 仅命中 SPA 回退 HTML，不含任何环境变量内容；`/api/ai/config` 仅返回 `hasApiKey` / 脱敏预览；`/api/bootstrap` 的 `aiConfig` 不含密钥；`.env`、SQLite、标注文件在 `.gitignore` 中 |
| 后端默认绑定 | ✅ 通过 | `loadServerConfig({}).host === "127.0.0.1"`；本地模式强制 `127.0.0.1`（`server/app/config.js`）；当前进程监听地址验证一致 |
| 安全响应头 / CORS | ✅ 通过 | `/api/health` 与分析接口响应含 `Content-Security-Policy`（`script-src 'self'`、`frame-ancestors 'none'` 等）、`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`X-XSS-Protection`、HSTS；默认无 `Access-Control-Allow-Origin` 通配符（`server/__tests__/httpSecurityHeaders.test.js` 通过） |
| 依赖已知漏洞（npm 生产依赖） | ⚠️ 存在未修项（见 §4） | `npm audit --omit=dev --registry=https://registry.npmjs.org`：**5 项（4 high / 1 moderate）**：`adm-zip@0.5.18`（4 条 high，修复需升级至 `0.7.2`，semver major）、`fast-uri`（high，`ajv` 传递依赖）、`nanoid`（high，`docx` 传递依赖）、`ajv`（moderate）、`xlsx@0.18.5`（high，无修复版本）。缓解：知识包读取使用自研有界解压并校验路径与 manifest 哈希，不依赖 `AdmZip.extractAllTo`；应用默认本机 127.0.0.1 运行、无远程暴露。按任务包约束未做跨大版本升级 |
| 依赖已知漏洞（npm 全部含开发依赖） | ⚠️ 存在未修项（见 §4） | 全量审计 **28 项（2 critical / 14 high / 12 moderate）**，主要为开发依赖（vite/vitest/@vue/test-utils/happy-dom 等），不进入离线运行包的运行面；按任务要求不借审计升级大版本/换框架 |
| 依赖已知漏洞（Python 侧） | ⏸ 未完成扫描（环境限制） | 本机 `.venv_runtime` 未安装 `pip_audit`（`python -m pip_audit --version` → `No module named pip_audit`），且遵循本机 C 盘写入限制未联网安装新审计工具；已执行 `uv pip check`：91 个包全部兼容，`uv lock --check` 通过。建议有网络环境执行 `uvx pip-audit` 复核 |

## 3. 缺陷清单与修复

### 已修复（均附回归测试）

| ID | 严重度 | 缺陷 / 复现 | 修复 | 回归测试 |
| --- | --- | --- | --- | --- |
| D1 | 中 | 公开接口 `GET /api/health` 返回本机绝对 `databasePath`（如 `E:\...\server\data\demo.sqlite`），未登录即可泄露本机目录结构 | `server/routes/meta.js` 改为仅返回 `databaseConfigured` 布尔值，不再输出路径 | `server/__tests__/securityAuditFixes.test.js`（健康响应脱敏 + HTTP 集成） |
| D2 | 高 | Python 运行时不可用时，特气分析运行的后台任务 Promise 被拒绝且无人消费（路由只返回 202 即结束），Node 因未处理拒绝退出，后续请求 `fetch failed`（服务崩溃） | `server/routes/specialGas.js` 对 `started.promise` 挂 `catch`；`server/routes/specialGasValidation.js` 同样处理验证运行 Promise；`service.js` 捕获处对运行时缺失生成可读中文错误；`SpecialGasWorkspace.vue` 在运行 `failed` 时显示「分析失败：…」 | `specialGasService.test.js`（可读错误文案）、`SpecialGasWorkspace.test.js`（失败提示可见）、`securityAuditFixes.test.js`（Promise rejection 被消费）、缺失 Python 实机审计 |
| D3 | 中 | 事故报告导入传入空内容 / 非法 PDF / 损坏 base64 时抛出未捕获异常，返回 500「服务器内部错误」+ traceId，用户无法知道是文件格式问题 | `server/routes/reports.js` 捕获报告解析异常并返回 400 `REPORT_PARSE_FAILED` + 中文可读提示；不泄露内部解析细节 | `securityAuditFixes.test.js`（单元 + HTTP 集成） |
| D4 | 中 | 请求体超过 1MB 时 `readJsonBody` 直接 `req.destroy()`，客户端得到连接重置/`fetch failed`；非法 JSON 也走 500 通用错误 | `server/httpUtils.js` 对超限返回 413 `BODY_TOO_LARGE`（移除监听、继续排空请求体，不再销毁 socket）、非法 JSON 返回 400 `INVALID_JSON`；`server/applicationRuntime.js` 统一输出带 `expose` 标记的 4xx 结构化错误（其余异常仍 500 脱敏 + traceId） | `securityAuditFixes.test.js`（单测 + HTTP 集成实测 413/400） |
| D5 | 中 | 缺失 Python 时深度校验仍显示「可用的 Python 语义检索分量已执行」且 `meta.source` 标为 `python-assisted`，降级状态与事实不符 | `server/services/workbench/analysisBundle.js` 以 `deepSemanticReady` 判定：未启用/不可用时 `deepVerification.status:"partial"`、`source:`/`meta.source:"node"`，消息改为「Python 语义检索不可用或未启用，已降级为词面与结构化检索…」 | `securityAuditFixes.test.js`（降级元数据单元测试）+ 缺失 Python 实机审计 |

### 未修复（分级与理由）

| 严重度 | 发现 | 不修理由 / 缓解措施 |
| --- | --- | --- |
| high | `adm-zip@0.5.18` 4 条公告（解压路径跟随符号链接、内存分配 DoS、压缩炸弹、SUID/SGID 保留）；修复需升级 `<0.7.2` 的 major 版本 | 按任务包约束"不借审计之名升级大版本依赖"。实际代码不调用 `extractAllTo`，知识包只通过 `readZipEntryBounded` 在内存按白名单条目+硬上限读取并校验路径/哈希，规避解压落地与炸弹风险 |
| high | `fast-uri`（ajv 传递依赖）、`nanoid`（docx 传递依赖）high；`ajv` moderate | 同为依赖升级项；`npm audit fix` 会联动改写大量 lock 依赖并升级构建链，冻结前不做破坏性依赖变更；应用无远程暴露且默认 127.0.0.1 |
| high | `xlsx@0.18.5` 原型污染 / ReDoS，npm 侧无修复版本 | 无可用修复；Excel 导入仅在本机由用户主动选择文件触发，不接收远程上传；建议只在可信本机文件使用，后续评估迁移 SheetJS 官方新分发或替换解析库 |
| critical/high（dev） | 全量 `npm audit` 含 vite / cross-spawn / happy-dom / vue 等 28 项（开发依赖） | 不进入离线发布包运行面；升级涉及 Vite/Vitest 大版本，超出收尾范围 |
| 待确认 | Python 依赖漏洞未扫描 | 本机无 `pip-audit` 且未联网安装；已用 `uv pip check` 校验兼容性，建议外部 `uvx pip-audit` 补充 |

### 观察项（未构成缺陷）

- `GET /.env` 在静态托管模式下返回 SPA `index.html`（200），不包含 `.env` 文件内容；未泄露密钥，记录为现有 SPA 回退行为，不改动。
- `/api/health` 仍公开 `pythonSidecar.state / pid / rssMb` 以支撑本机健康检查；不含路径或密钥，本地绑定 127.0.0.1，保留。
- 事故档案超长文本（5000 字）被接受并回读，受 1MB 请求体限制；未设置单字段长度上限，后续可按需增加字段校验。

## 4. 复现命令

```bash
# 全量验收（本机结果见任务包 4 PR 描述）
npm test
npm run build
npm run audit:architecture
npm run audit:active-imports
npm run audit:workbench-build
npm run audit:special-gas-build
npm run audit:special-gas-ui
npm run audit:special-gas-sources
npm run check:utf8

# Python
python -B -m unittest discover -s server/python/tests -t server/python -p "test_*.py"
python -B -m unittest discover -s server/python/special_gas/tests -t server/python -p "test_*.py"
uv pip check
uv lock --check

# 依赖审计（需可访问 npm 官方 registry；npmmirror 不实现 audit 端点）
npm audit --omit=dev --registry=https://registry.npmjs.org
npm audit --registry=https://registry.npmjs.org
```

> 说明：依赖审计使用了官方 registry 与临时代理，仅用于只读查询，未执行 `npm audit fix`。
