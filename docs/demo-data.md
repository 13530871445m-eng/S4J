# 合成演示数据与隔离演示库

本仓库不包含真实事故快照。为了让干净 clone 后能在 3 分钟内看到完整工作流，`npm run demo:seed` 会向**独立的演示库**写入 16 条合成演示事故记录及配套的整改措施、分析会话与 5-Why。

> **全部为虚构数据**：企业名、地点、人员、时间、事故经过和伤亡/损失数值均为合成示例，不代表任何真实事故或真实单位。每条记录都带有 `数据属性: "合成演示数据（全部内容虚构，非真实事故）"` 与 `是否合成演示: true` 标记，事故名称统一带 `【合成演示】` 前缀。

## 一键播种与启动

```bash
npm ci              # 首次 clone 后安装 Node 依赖（Node.js >= 22）
npm run demo:seed   # 写入 server/data/demo.sqlite（独立演示库）
npm run demo:start  # 仅以演示库启动前后端：http://127.0.0.1:5173
```

如需验证写入其他位置的空库（扩展名 `.sqlite` / `.sqlite3` / `.db`，已有数据会拒绝覆盖）：

```bash
npm run demo:seed -- --db server/data/demo-other.sqlite
```

`demo:start` 固定以默认演示库 `server/data/demo.sqlite` 启动，并同时使用独立的 `server/data/demo-runtime/` 作为数据目录（Python 缓存、本地会话与密钥文件等运行态），避免触碰正式数据目录。

## 演示数据内容

- 16 条虚构事故，覆盖火灾、容器爆炸、可燃液体蒸气爆炸、粉尘爆炸、可燃气体爆炸、中毒、窒息、高处坠落、触电等类型，对应 GB 6441-2025 多个基本事故类型。
- 10 条记录达到至少 4 层 AcciMap 覆盖，其中 1 条覆盖 6 个层级；其余记录为 2–3 层，可同时演示覆盖回填与补全队列。
- 32 条整改措施，状态覆盖「待办 / 整改中 / 已验证 / 已闭环」，已闭环措施带验证方式；可在「风险台账与整改 → 全局整改闭环」查看。
- 5 条 AcciMap 分析会话与 6 条完整 5-Why 记录，可用于事故档案修订、五问追问和六段式调查报告（DOCX / PDF）导出。
- 事故名称与叙述按类型形成若干相似簇，便于演示相似案例检索的排序梯度。

## 隔离与安全边界

- 演示数据只写入 `server/data/demo.sqlite`（`server/data/*` 已被 `.gitignore` 排除）；`demo:start` 同时设置：
  - `S4J_DB_PATH=server/data/demo.sqlite`
  - `S4J_WORKSPACE_SNAPSHOT_PATH=server/data/demo-workspace/accidents.json`
  - `S4J_DATA_DIR=server/data/demo-runtime`
  - `S4J_GOLD_CASE_*` / `S4J_SOURCE_BACKED_DRAFTS_PATH` 指向 `server/data/demo-workspace/` 下不存在的演示路径（不读取正式工作区标注/补档草稿）
  - `S4J_VALIDATION_*_ROOT` 指向 `server/data/demo-runtime/` 下的隔离目录
  - `S4J_LOCAL_MODE=true`
- `demo:seed` 不会读取或写入正式运行库 `server/data/s4j.sqlite`：路径检查会直接拒绝受保护的正式库文件名、正式快照目录和 `public/data` 目录。
- 若目标库已有任何数据且不是本种子生成的纯演示状态，`demo:seed` 会报错退出，不覆盖已有数据。重复执行 `npm run demo:seed` 对同一演示库是幂等的（返回「已存在且内容一致」，不修改数据）；如果演示数据被手工修改或补充过，再次播种会拒绝覆盖并提示先清理。
- `npm run data:sync` 与 `npm run data:export-snapshot` 的正式行为未改动；同时 `exportRuntimeAccidentsToSnapshot` 与 `syncAccidentSnapshot` 会拒绝含合成演示标记的记录，防止合成数据混入正式快照或 `public/data`。
- 在演示模式下从界面执行「回写快照」也只会写入 `server/data/demo-workspace/accidents.json`，不会触碰 `server/workspace/accidents.json`。

## 清除演示数据

```bash
npm run demo:clear
```

该命令只清理默认演示库 `server/data/demo.sqlite` 及其 `-wal` / `-shm` / `-journal` 文件，以及演示专用目录 `server/data/demo-workspace/` 与 `server/data/demo-runtime/`。如果目标库不是纯合成演示数据，会自动拒绝删除。也可以手动删除上述文件；演示库和正式运行库互相独立，删除演示库不会影响 `server/data/s4j.sqlite`。

## 边界说明

- 演示数据是合成数据，**不能**用于替代真实事故统计、正式快照覆盖率或任何验证指标；工作台中的历史风险矩阵、AcciMap 覆盖率与相似检索只是演示流程，不代表真实语料结论。
- 本演示不宣称已在企业部署，也不宣称 GNN 已部署；无本地训练模型时相似检索为 AcciMap 原因重叠 / 词面检索口径。
