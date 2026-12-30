import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'path'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        external: ['better-sqlite3']
      }
    },
    plugins: [externalizeDepsPlugin({ exclude: ['@ai-history-migrator/core', 'electron-store'] })]
  },
  preload: {
    build: {
      rollupOptions: {
        external: ['better-sqlite3']
      }
    },
    plugins: [externalizeDepsPlugin({ exclude: ['@ai-history-migrator/core', 'electron-store'] })]
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/renderer/index.html')
      }
    },
    plugins: [
      react(),
      tailwindcss()
    ],
    resolve: {
      alias: {
        '@renderer': resolve(__dirname, 'src/renderer')
      }
    }
  }
})
