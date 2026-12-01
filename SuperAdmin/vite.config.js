import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { fileURLToPath } from 'node:url'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.VITE_API_URL || 'http://127.0.0.1:3000'

  return {
    plugins: [react()],
    base: '/', // Ensure base path is set correctly for asset resolution
    resolve: {
      alias: {
        "@": path.resolve(path.dirname(fileURLToPath(import.meta.url)), "./src"),
      },
    },
    build: {
      assetsDir: 'assets',
      // Production: no sourcemaps to avoid exposing stack traces (sourcemap: false below).
      // Do not enable verbose error overlay or dev-only features in production build.
      rollupOptions: {
        output: {
          assetFileNames: 'assets/[name]-[hash][extname]',
          chunkFileNames: 'assets/[name]-[hash].js',
          entryFileNames: 'assets/[name]-[hash].js',
          // Manual chunk splitting for better caching
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-ui': ['framer-motion', 'lucide-react', 'react-hot-toast'],
          },
        },
      },
      // Increase chunk size warning limit
      chunkSizeWarningLimit: 1000,
      // Ensure sourcemaps are generated for better error tracking
      sourcemap: false, // Disable in production for smaller bundle
    },
    server: {
      port: 5001,
      proxy: {
        // Browser talks to same origin (CSP 'self'); Vite forwards to the API.
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
        '/socket.io': {
          target: apiTarget,
          changeOrigin: true,
          ws: true,
          secure: false,
        },
      },
    },
  }
})
