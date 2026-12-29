import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  envDir: false,
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: [...configDefaults.exclude, 'tests/database/**'],
    setupFiles: ['./tests/setup.ts'],
    maxWorkers: 4,
  },
})
