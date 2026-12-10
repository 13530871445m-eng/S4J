/**
 * server/routes/causal.js — 因果结构学习与 SCM 反事实推断路由
 *
 * 桥接两个 Python 脚本:
 *  - causal_structural_learning.py: PC 算法 + GES 学习 AcciMap DAG 结构
 *  - causal_service.py: SCM 反事实推断 (do-calculus / Twin Network)
 *
 * 两个端点在 Python 调用失败时均降级为 heuristic-fallback (HTTP 200),
 * 由前端 shared/services/accimapInference.js 的 computeScmPosterior 统一兜底。
 */
export default function register(router, { sendJson, readJsonBody, runPythonService }) {
  router.post('/api/causal/structural-learning', async (req, res, url) => {
    try {
      const body = await readJsonBody(req)
      const result = await runPythonService('causal_structural_learning.py', body)
      sendJson(res, 200, result)
    } catch (e) {
      sendJson(res, 200, {
        nodes: [],
        edges: [],
        method: 'heuristic-fallback',
        structure_source: 'expert-prior',
        source: 'heuristic-fallback',
        error: e?.message || 'causal_structural_learning.py unavailable'
      })
    }
  })

  router.post('/api/causal/counterfactual', async (req, res, url) => {
    try {
      const body = await readJsonBody(req)
      const result = await runPythonService('causal_service.py', body)
      sendJson(res, 200, result)
    } catch (e) {
      sendJson(res, 200, {
        source: 'heuristic-fallback',
        method: 'heuristic-fallback',
        error: e?.message || 'causal_service.py unavailable'
      })
    }
  })
}
