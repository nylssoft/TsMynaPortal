import { resolve } from 'path'
import { readFileSync } from 'fs'
import { createHash } from 'crypto'
import pkg from './package.json'

const workerSource = readFileSync(resolve(__dirname, 'src/service-worker.js'), 'utf8')

export default {
  plugins: [{
    name: 'portal-service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const getPageAssets = pageName => {
        const page = bundle[pageName]
        if (!page || page.type !== 'asset') throw new Error(`${pageName} missing from build`)
        const assets = new Set()
        const addAsset = name => {
          if (assets.has(name)) return
          const item = bundle[name]
          if (!item) throw new Error(`${pageName} asset missing from build: ${name}`)
          assets.add(name)
          if (item.type === 'chunk') {
            for (const dependency of [...item.imports, ...item.dynamicImports, ...item.referencedFiles,
            ...(item.viteMetadata?.importedCss || []), ...(item.viteMetadata?.importedAssets || [])]) addAsset(dependency)
          }
        }
        for (const match of String(page.source).matchAll(/(?:src|href)="\.\/(assets\/[^"]+)"/g)) addAsset(match[1])
        if (![...assets].some(name => name.endsWith('.js'))) throw new Error(`${pageName} script missing from build`)
        return assets
      }
      const readerAssets = getPageAssets('password-backup.html')
      const offlineAssets = getPageAssets('offline.html')
      if (![...readerAssets].some(name => name.endsWith('.css'))) {
        throw new Error('Password backup styles missing from build')
      }
      if (![...offlineAssets].some(name => name.endsWith('.css'))) {
        throw new Error('Offline page styles missing from build')
      }
      const hash = createHash('sha256').update(workerSource)
      for (const name of ['index.html', 'offline.html', 'password-backup.html', 'manual.html', 'public/manifest.webmanifest', 'public/icons/icon-192.png', 'public/icons/icon-512.png', 'public/icons/icon-maskable-512.png']) {
        hash.update(readFileSync(resolve(__dirname, 'src', name)))
      }
      Object.keys(bundle).sort().forEach(name => {
        const item = bundle[name]
        hash.update(name).update(item.type === 'chunk' ? item.code : item.source)
      })
      const source = workerSource
        .replace('__PWA_BUILD_ID__', hash.digest('hex').slice(0, 16))
        .replace('__READER_ASSETS__', JSON.stringify([...readerAssets].sort()))
        .replace('__OFFLINE_ASSETS__', JSON.stringify([...offlineAssets].sort()))
      this.emitFile({ type: 'asset', fileName: 'service-worker.js', source })
    },
  }],
  root: resolve(__dirname, 'src'),
  base: '',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        portal: resolve(__dirname, 'src', 'index.html'),
        offline: resolve(__dirname, 'src', 'offline.html'),
        passwordBackup: resolve(__dirname, 'src', 'password-backup.html'),
        manual: resolve(__dirname, 'src', 'manual.html'),
      },
    },
  },
  server: {
    port: 8080,
    proxy: {
      '/api': 'http://localhost:5000',
      '/locale/de.json': 'http://localhost:5000',
      '/locale/en.json': 'http://localhost:5000',
      '/images/sample/': 'http://localhost:5000',
      '/skat': {
        target: 'http://localhost:8081',
        ws: true,
      },
    },
  },
  // Optional: Silence Sass deprecation warnings. See note below.
  css: {
    preprocessorOptions: {
      scss: {
        silenceDeprecations: [
          'import',
          'mixed-decls',
          'color-functions',
          'global-builtin',
        ],
      },
    },
  },
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __PWA_ENABLED__: JSON.stringify(process.env.NODE_ENV === 'production')
  }
}