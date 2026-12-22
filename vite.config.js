// FILE: vite.config.js

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'path'


// https://vitejs.dev/config/
export default defineConfig({
  optimizeDeps: {
    // 仅从前端入口 index.html 扫描预构建依赖，避免默认扫描 **/*.html 遍历
    // .venv_runtime、_runtime、server/workspace 等非前端目录导致冷启动卡顿数十秒。
    entries: ['index.html'],
    include: ['vue', 'pinia', 'pinia-plugin-persistedstate']
  },
  server: {
    warmup: {
      clientFiles: ['./src/main.js', './src/App.vue', './src/views/WorkbenchPage.vue']
    },
    watch: {
      // 忽略 Python 虚拟环境、运行日志、后端数据/抓取目录与文档目录，避免 chokidar
      // 占满 libuv 线程池或因 SQLite/日志写入触发无意义刷新。
      ignored: [
        '**/.venv_runtime/**',
        '**/.venv/**',
        '**/_runtime/**',
        '**/.opencode/**',
        '**/.agents/**',
        '**/.claude/**',
        '**/.qoder/**',
        '**/.trae/**',
        '**/.workbuddy/**',
        '**/.demo-logs/**',
        '**/server/**',
        '**/tmp/**',
        '**/dist/**',
        '**/release/**',
        '**/docs/**',
        '**/documents/**',
        '**/papers/**',
        '**/projects/**',
        '**/sources/**',
        '**/bioazhun/**',
        '**/*.otf',
        '**/*.ttf'
      ]
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3030',
        changeOrigin: true
      }
    }
  },
  plugins: [
    vue()
  ],
  css: {
    preprocessorOptions: {
      sass: {
        silenceDeprecations: ['legacy-js-api', 'import', 'global-builtin']
      }
    }
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@shared': path.resolve(__dirname, 'shared')
    }
  },
  build: {
    manifest: true,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        // 注意：项目未安装 vue-router，切勿加入 manualChunks，否则 Rollup 会报
        // "Could not resolve module vue-router" 使 build 失败。
        // vis-network、xlsx 已通过 dynamic import() 懒加载为独立 async chunk。
        manualChunks: {
          'vue-vendor': ['vue', 'pinia']
        }
      }
    }
  },
  test: {
    include: [
      'src/**/*.test.{js,mjs,cjs}',
      'server/**/*.test.{js,mjs,cjs}',
      'shared/**/*.test.{js,mjs,cjs}',
      'scripts/**/*.test.{js,mjs,cjs}'
    ],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/tmp/**',
      '**/archives/**',
      '**/提交包_20260629/**',
      '**/提交包_20260629_最终版/**',
      '**/release/**'
    ]
  }
})
