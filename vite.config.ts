import { defineConfig } from 'vite'
import type { PluginOption } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { sitePort } from './src/server/config/site-port.ts'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * TanStack Start copies `.env` into the process's environment, where it wins
 * over the settings file the app was told to read (`LEMONIFY_ENV_FILE`): the
 * end-to-end server would use development's bucket. The app reads its own
 * settings (`src/server/config/environment.ts`), so that part is left out.
 */
const COPIES_ENV_FILE = 'tanstack-start-core:load-env'

function withoutEnvFile(plugin: PluginOption): PluginOption {
  if (Array.isArray(plugin)) return plugin.map(withoutEnvFile)
  const isNamed = plugin && 'name' in plugin
  return isNamed && plugin.name === COPIES_ENV_FILE ? null : plugin
}

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    devtools(),
    tailwindcss(),
    withoutEnvFile(tanstackStart()),
    viteReact(),
  ],
  server: {
    port: sitePort(process.env),
    strictPort: true,
    // The app's data, the end-to-end runs and the editor's settings are
    // written to all the time and are never source; watching them only makes
    // the dev server busy.
    watch: {
      ignored: [
        '**/.data/**',
        '**/e2e/.data/**',
        '**/e2e/.run/**',
        '**/.claude/**',
      ],
    },
  },
})

export default config
