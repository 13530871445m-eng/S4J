# 第1章：系统概览与架构

> **本章目标**：让你像认识一家餐厅一样，认识 S4J 平台的整体结构。读完这一章，你会清楚地知道：当你打开网页时，有哪些“工作人员”在为你服务，它们各自负责什么，以及它们之间是如何传递消息的。

---

## 1.1 一个比喻：S4J 是一家餐厅

想象你走进一家名叫 **S4J** 的餐厅。这家餐厅有点特别——它不是给你做菜的，而是帮你**分析化工事故**的。

- **你（用户）**：坐在大堂里，看着菜单（网页），点点按钮，上传一份事故 Excel 表格，然后等着看分析结果。
- **大堂服务员（前端）**：穿着 Vue 3 的制服，用 Quasar 装饰的大堂，负责把后厨做好的“菜”（分析结果）漂亮地摆盘端到你面前。大堂里还有很多可视化组件，比如 `vis-network` 负责画图谱，就像服务员在墙上挂了一幅巨大的关系网地图。
- **传菜员（后端）**：一个叫 Node.js 的小伙子，站在大堂和后厨之间。他不亲自炒菜，但负责接单、把订单递给后厨、再把炒好的菜端出来。他手里还拿着一本小账本（SQLite 数据库），记录着所有事故的档案。
- **大厨团队（Python 算法引擎）**：藏在后厨的一群数学天才。他们各自擅长不同的菜系：
  - 贝叶斯网络大厨（`bn_service.py`）：擅长根据症状推断病因；
  - 图神经网络大厨（`gnn_train_bridge.py`）：擅长分析关系网里谁的影响力最大；
  - 语义相似度大厨（`similarity_service.py`）：擅长理解两段话的意思有多接近；
  - 时间序列大厨（`trend_service.py`）：擅长根据过去预测未来；
  - 因果推断大厨（`causal_service.py`）：擅长做“平行宇宙”的假设实验。
- **冰箱（SQLite）**：存着所有历史事故数据、风险点记录、用户配置。传菜员随时可以从冰箱里取出食材交给大厨。

**整个点餐流程是这样的**：

```
你（点击按钮）
  ↓
大堂服务员（前端 Vue 组件）
  ↓
传菜员（Node.js 后端 /api/xxx）
  ↓
大厨（Python 子进程）←→ 冰箱（SQLite）
  ↓
传菜员把结果打包成 JSON
  ↓
大堂服务员把结果渲染成图表/文字
  ↓
你看到了风险评分、因果树、相似事故……
```

这就是 S4J 的完整数据流动路线。**前端负责好看和交互，后端负责传话和存数据，Python 负责真正烧脑的数学计算。**

---

## 1.2 技术栈一览（不用背，混个脸熟）

### 前端大堂的技术装备

| 技术 | 作用 | 生活中的类比 |
|------|------|-------------|
| **Vue 3** | 前端框架，管理页面和组件 | 餐厅的装修蓝图，决定哪里放桌子、哪里放吧台 |
| **Vite** | 构建工具和开发服务器 | 快递小哥，把后厨的食材快速送到大堂 |
| **Quasar** | UI 组件库（按钮、表格、弹窗） | 餐厅的桌椅、餐具、灯光装饰 |
| **vis-network** | 关系图谱可视化引擎 | 墙上那幅巨大的社交网络地图 |
| **Pinia** | 状态管理，存当前选中事故、筛选条件等 | 服务员手里的小本本，记录你现在点了什么菜、有什么特殊要求 |
| **原生 fetch** | 向前端发 HTTP 请求 | 服务员用对讲机喊后厨 |

前端的入口文件是 [`src/main.js`](../../src/main.js)，它就相当于餐厅每天早上开门时的“启动仪式”：

```javascript
// src/main.js（节选）
import { createApp } from 'vue'
import { Quasar, Notify } from 'quasar'
import { createPinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import './styles/design-tokens.css'
import './styles/z-index.css'
import quasarLang from 'quasar/lang/zh-CN'
import App from './App.vue'
import { resetMode } from '@shared/config/algorithmConfig.js'

const pinia = createPinia()
const myApp = createApp(App)

pinia.use(piniaPluginPersistedstate)   // 让部分状态可以持久化到 localStorage
myApp.use(pinia)
myApp.use(Quasar, {
  plugins: { Notify },
  lang: quasarLang
})

resetMode()          // 读取本地算法模式配置
myApp.mount('#app')  // 正式开门营业！
```

逐行解释一下：
1. `createApp(App)`：创建 Vue 应用实例，相当于把餐厅蓝图展开。
2. `use(pinia)` + `piniaPluginPersistedstate`：注册状态管理，并允许指定 store 持久化（比如登录态、导航折叠状态）。
3. `use(Quasar)`：注册 UI 组件库；`lang: quasarLang` 让内置文案显示中文。
4. `import './styles/design-tokens.css'`：先加载设计令牌，再加载 Quasar 样式和主题补丁，保证配色统一。
5. `mount('#app')`：把 Vue 应用挂载到 HTML 的 `<div id="app"></div>` 上，页面才真正显示出来。

### 后端传菜员的技术装备

| 技术 | 作用 | 生活中的类比 |
|------|------|-------------|
| **Node.js** | JavaScript 运行时，跑后端服务 | 传菜员本人 |
| **原生 HTTP 模块** | 不借助 Express 等框架，直接用 Node.js 内置能力建服务器 | 传菜员不用对讲机，直接靠嗓门喊（很轻量） |
| **node:sqlite** | SQLite 数据库，本地文件型 | 一本放在柜台上的账本，不需要另建数据库服务器 |
| **Python 子进程** | 用 `child_process.spawn` 启动 Python 脚本 | 传菜员把订单条塞进后厨窗口，大厨们在里面计算 |

后端的入口文件是 [`server/index.js`](../../server/index.js)。它本身很短，只调用 `startApplication()`；真正的启动逻辑在 `server/app/lifecycle.js`，路由按领域拆分在 [`server/routes/`](../../server/routes)。整体做这几件事：
1. 创建一个 HTTP 服务器，监听 `3030` 端口（可通过环境变量改）。
2. 注册一组路由（`/api/accidents/import`、`/api/bn/infer`、`/api/workbench/analysis`……），每个路由对应一种“订单类型”。
3. 当收到前端请求时，如果需要复杂计算，就把数据传给 Python 脚本；如果只是简单查询，就直接查 SQLite。
4. 把 Python 或 SQLite 的结果打包成 JSON，返回给前端。

### Python 大厨团队的技术装备

| 技术 | 作用 | 负责的大厨 |
|------|------|-----------|
| **pgmpy** | 贝叶斯网络建模与推理 | BN 大厨 |
| **PyTorch + PyTorch Geometric** | 图神经网络训练 | GNN 大厨 |
| **sentence-transformers** | 语义向量编码 | 相似度大厨 |
| **statsmodels** | 时间序列 ARIMA/Holt-Winters | 趋势预测大厨 |
| **scikit-learn** | 机器学习工具箱（k-NN、预处理等） | 因果推断大厨 |
| **pyswarm** | 粒子群优化（PSO） | GNN 大厨的调参机器人 |

---

## 1.3 一键启动：餐厅怎么开门？

你肯定好奇：这么复杂的餐厅，每天早上怎么开门？

答案在 [`scripts/dev-all.js`](../../scripts/dev-all.js) 里。这是一段 Node.js 脚本，它的作用就像餐厅的“总开关”——按一下，大堂和后厨同时开门。

```javascript
// scripts/dev-all.js（节选，已简化）
import { spawn } from 'node:child_process'

const backendEntry = path.join(rootDir, 'server', 'index.js')   // 传菜员的岗位
const viteEntry = path.join(rootDir, 'node_modules', 'vite', 'bin', 'vite.js') // 大堂的启动器

// ① 同时启动传菜员（青色前缀 [backend]）
startProcess('backend', backendEntry, [], '36')

// ② 同时启动大堂装修（紫色前缀 [frontend]）
startProcess('frontend', viteEntry, [], '35')

// ③ 按下 Ctrl+C 时，优雅地同时关门
process.on('SIGINT', () => shutdown(0))
```

`spawn` 是 Node.js 的“分身术”，它能同时启动两个独立的进程：
- **Backend 进程**：运行 `server/index.js`，监听 `3030` 端口，负责数据存储和 Python 调度。
- **Frontend 进程**：运行 Vite 开发服务器，监听 `5173` 端口，负责把 Vue 代码实时编译成浏览器能看的网页。

当你运行 `npm run dev` 时，实际上就是在执行 `node scripts/dev-all.js`。你会在终端里看到两色日志：

```
[backend]  Server listening on port 3030
[frontend]  Vite v5.3.1  ready in 420 ms
```

这表示餐厅正式营业了！

---

## 1.4 前端和后端怎么“对讲”？

前面说过，前端用 `fetch` 发请求。具体代码封装在 [`src/services/backendApi.js`](../../src/services/backendApi.js) 里：

```javascript
// src/services/backendApi.js（核心封装）
const API_PREFIX = '/api'

async function request(path, options = {}) {
  let response
  try {
    response = await fetch(`${API_PREFIX}${path}`, {   // ① 拼接成 /api/xxx
      headers: {
        'Content-Type': 'application/json',            // ② 告诉后端：我发的是 JSON
        ...(options.headers || {})
      },
      ...options
    })
  } catch {
    throw new Error('无法连接后端服务，请确认后端已启动。')  // ③ 传菜员不在岗
  }

  const data = await response.json().catch(() => ({}))   // ④ 把返回的 JSON 解析成对象
  if (!response.ok) {
    throw new Error(data.message || `请求失败：${response.status}`)
  }
  return data
}

// 举个例子：导入事故数据
export async function importAccidents(items, sourceName = 'manual-import') {
  return request('/accidents/import', {
    method: 'POST',                          // POST = "我要提交数据"
    body: JSON.stringify({ items, sourceName })  // 把事故数组转成 JSON 字符串
  })
}

// 再举个例子：调用 BN 推理
export async function inferByBn(payload) {
  return request('/bn/infer', {
    method: 'POST',
    body: JSON.stringify(payload)
  })
}
```

这段代码的精髓在于：
1. **统一前缀**：所有请求都以 `/api` 开头，后端在 `server/routes/` 里一听到 `/api` 就知道“哦，是前端来的订单”。
2. **统一错误处理**：如果后端没开机、或者返回了 500 错误，这里会抛出友好的中文提示。
3. **复用**：所有具体的 API（导入事故、BN 推理、GNN 训练……）都基于这个 `request` 函数，不用每次都重写一遍 `fetch` 逻辑。

在开发模式下，Vite 配置了一个“代理”：当前端发请求到 `/api/xxx` 时，Vite 会自动转发给 `http://127.0.0.1:3030`。所以你虽然浏览器地址栏看到的是 `5173` 端口，但 `/api` 的请求其实偷偷去了 `3030`。

---

## 1.5 小结

现在你应该对整个 S4J 的运作方式有了大体的画面：

| 层级 | 角色 | 核心文件 | 职责 |
|------|------|---------|------|
| **前端** | 大堂服务员 | `src/main.js`, `src/views/WorkbenchPage.vue`, `src/components/*.vue` | 展示界面、接收用户操作、调用 API、渲染结果 |
| **通信层** | 对讲机 | `src/services/backendApi.js`, Vite 代理 | 封装 HTTP 请求，前后端传话 |
| **后端** | 传菜员 | `server/index.js` → `server/app/lifecycle.js`、`server/routes/` | REST API 路由、SQLite 读写、Python 子进程调度 |
| **算法层** | 大厨团队 | `server/*.py`（bn_service.py, gnn_train_bridge.py 等） | 真正的数学计算与模型推理 |
| **数据层** | 冰箱 | `server/data/s4j.sqlite` | 持久化存储事故记录、配置、训练日志 |

**下一章**，我们将走进大堂，看看用户上传的 Excel 文件是怎么变成网页上那些漂亮的节点和连线的。
