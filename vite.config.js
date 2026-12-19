// FILE: vite.config.js

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'path'


// https://vitejs.dev/config/
export default defineConfig({
  server: {
    watch: {
      // .venv_runtime 是 Python 虚拟环境（约 4.7 万个文件），chokidar 递归扫描会占满
      // libuv 线程池，导致 dev server 接受连接却迟迟不返回 index.html。
      // _runtime 下是运行日志，被监听会因日志追加触发无意义的整页刷新。
      ignored: ['**/.venv_runtime/**', '**/_runtime/**', '**/.opencode/**', '**/server/assets/**', '**/*.otf', '**/*.ttf']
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
