# 公开静态事故副本

`public/data/accidents.json` 是 `server/workspace/accidents.json` 的同步副本，不是独立权威源。

本机这份公开副本目前可能含有 `_backfillSource: heuristic-*` 的启发式回填字段。这些字段：

- 不能当作正式 AcciMap 编码、间接原因、措施或 LEC；
- 不能合并进 `server/workspace/accidents.json`；
- 不能导入运行库 SQLite。

权威数据只来自正式快照和运行库中的人工修订。运行库修订不会自动改写正式快照。需要保留修订时，先执行显式回写，再执行：

```powershell
npm.cmd run data:sync
```

`data:sync` 只把正式快照复制到本目录，不会把这里的启发式回填写回正式库。
