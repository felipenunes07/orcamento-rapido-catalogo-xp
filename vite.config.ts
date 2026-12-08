import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'
import path from 'path'
import { componentTagger } from 'lovable-tagger'

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: '::',
    port: 8080,
    proxy: {
      '/api/catalog-auth/': {
        target: 'https://gxvxgpwdgkeskttasrfz.supabase.co',
        changeOrigin: true,
        headers: { origin: 'https://orcamento-rapido-catalogo-xp.vercel.app' },
        rewrite: requestPath => requestPath.replace(/^\/api\/catalog-auth/, ''),
      },
    },
  },
  plugins: [react(), mode === 'development' && componentTagger()].filter(
    Boolean
  ),
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
}))
