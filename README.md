# S4J 层链化工事故系统安全分析平台

S4J 2.1.0 是 Vue 3 + Vite + Pinia、自研 S4j 界面组件、Node.js 原生 HTTP + SQLite、Python 算法运行时组成的安全分析工作台。界面已去掉 Quasar。事故档案支持单条查看、修订、整改措施、5-Why、分析会话和六段式调查报告（DOCX / PDF）。未完成冻结验证的指标显示“未验证”。`/api/gnn/similar` 在本机存在已训练模型和 GNN 源码时才会走节点分数推理；否则保持 AcciMap 原因重叠检索，不宣称已部署 GNN。

根目录可生成可离线运行的 **S4J 运行工作台包**。

## 唯一源码

根目录是唯一长期维护的开发源。活动入口固定为：

- `src/App.vue` 异步加载 `src/views/WorkbenchPage.vue`。
- `server/index.js` 调用 `startApplication()` 启动统一后端。
- `server/app/`、`server/routes/`、`server/domains/` 提供分层后端。
- `src/features/specialGas/` 提供特气安全模块。
- `src/stores/workbench*.js` 提供工作台状态管理。

根目录之外的源码快照、历史提交包、发布产物均不参与启动和构建，也不进入版本库。

## 文档

| 文档 | 内容 |
|------|------|
| [算法小白教程](docs/tutorial/README.md) | 11 章，从架构到 BN、因果推断、风险评分、Bow-tie、检索、趋势预测、GNN、监测数据与 AI，逐章对照源码 |
| [项目概括总结介绍](documents/项目概括总结介绍.md) | 项目定位、功能模块与实现边界 |
| [算法方法论与文献依据](documents/算法方法论与文献依据.md) | 各算法的方法出处、适用条件与局限 |
| [项目说明书](documents/项目说明书.md) | 完整项目说明 |
| [软件说明书 v2.1](documents/S4J_软件说明书_v2.1.md) | 功能规格与操作流程 |
| [用户使用手册（大众版）](documents/S4J_用户使用手册_大众版.md) | 面向非技术用户的操作指引 |
| [源码与提交包边界](docs/源码与提交包边界.md) | 版本库内容边界与发布物区分 |

## 开发与运行

在根目录执行（Windows 下可将 `npm` 写作 `npm.cmd`）：

```bash
npm ci
npm run dev
```

浏览器访问 `http://127.0.0.1:5173`。停止服务可执行 `Stop-S4J-Workspace.bat`，或使用 `scripts/stop-workspace.ps1`。离线一键启动使用 `Start-S4J-Workspace.bat`，会优先使用 `_runtime/node` 和 `.venv_runtime`，缺少 Python 高级依赖时保留可见的本地降级模式。

首次启动使用新的 SQLite 文件初始化 schema。若本机存在 `server/workspace/accidents.json`，会用它给空库做种子；仓库里不包含这份事故快照。已有事故记录的运行库在重启时不会被正式快照覆盖。删除或替换 `server/data/s4j.sqlite` 后，运行库里尚未导出的档案修订会丢失，空库会重新按正式快照播种。Excel 导入按事故 ID 覆盖运行库记录。不要复制历史 `s4j.sqlite`、WAL/SHM 文件或验证缓存。管理员初始化：

```powershell
npm.cmd run auth:create-admin
```

支持的运行环境变量：`S4J_DB_PATH`、`S4J_PYTHON_PATH`、`S4J_BACKEND_PORT`、`S4J_HOST`、`S4J_LOCAL_MODE`、`S4J_WORKSPACE_SNAPSHOT_PATH`、`VITE_BACKEND_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL`、`S4J_MASTER_KEY`、`S4J_TELEMETRY_TRANSPORT`、`S4J_TELEMETRY_ENDPOINT`。后端默认只绑定 `127.0.0.1`。`S4J_DB_PATH` 不能指向事故快照、`.env` 或 `public/data/`。现场遥测只有同时配置传输协议和端点后才会连接。复制 `.env.example` 后只在本机填写，不要把 `.env` 或密钥提交到仓库。写库验证请把 `S4J_DB_PATH` 指到独立测试库。

## 数据边界

事故快照、标注案例、SQLite 和原始表格只留在本机，不进入版本库。本地正式数据源仍是 `server/workspace/accidents.json`；`npm.cmd run data:sync` 会把它同步到 `public/data/accidents.json`。两份文件需要保持相同的事故 ID 和 payload。字段形状见 `server/workspace/accidents.example.json`，那是一条虚构示例。`server/data/workbenchModels.json` 和 `server/data/workbenchSources.json` 是方法与文献元数据，可以入库。

运行库中的档案修订默认只写 SQLite。工作台驾驶舱按运行库统计 AcciMap 覆盖率，正式快照数字不会因为运行库回写自动变化。要把修订保留进正式快照，需显式执行 `npm.cmd run data:export-snapshot -- --confirm EXPORT_RUNTIME_SNAPSHOT`，或在补全队列中确认回写，然后再执行 `data:sync`。`public/data` 中带 `_backfillSource: heuristic-*` 的记录是非权威启发式回填，不能合并进正式快照或运行库。金标案例队列用 `npm.cmd run data:gold-queue` 生成。待复核草稿保存在本机 `server/workspace/gold-case-labels.json`，可在高级工具“金标案例复核”中对照原文确认后回写运行库。金标队列以外、已对照官方摘要的补档草稿保存在本机 `server/workspace/source-backed-drafts.json`，可在“原文补档复核”中确认后回写运行库。标注流程见 [docs/gold-case-labeling.md](docs/gold-case-labeling.md)。

SQLite、WAL/SHM、日志、Python 模型缓存、GNN 历史和验证运行目录属于运行态，不直接合并进源码，也不进入发布包。本地 `release/` 仍可由你自己的事故快照生成，该目录同样不进入版本库。

## 统一发布

离线交付包只能从根目录生成：

```powershell
npm.cmd run release:build
npm.cmd run release:verify
```

输出位于 `release/提交包_统一版_YYYYMMDD`（`release/` 不进入版本库），其中 `01程序/项目文件` 是自动生成的不可编辑快照，`02项目介绍与材料`、`03视频与截图`、`04数据` 在本地存在历史材料时一并复制，否则生成空目录。发布校验会检查版本、数据 ID、静态数据哈希、路径卫生、SQLite/缓存排除项、启动运行时和 SHA-256 清单。

不要在发布包内直接修改“项目文件”；修改必须回到根目录并重新执行 `release:build`。

## 验收

```bash
npm test
npm run build
npm run audit:architecture
npm run audit:active-imports
npm run audit:workbench-build
npm run audit:special-gas-build
npm run audit:special-gas-ui
npm run audit:special-gas-sources
npm run check:utf8
```

Python 专项使用 `.venv_runtime\Scripts\python.exe` 执行 `server/python/special_gas/tests` 下的单元测试。
