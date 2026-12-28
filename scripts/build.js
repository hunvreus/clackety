// Never empty a running demo's lazy module directory. Compile first, replace
// changed files atomically, then remove stale compiler output after success.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
mkdirSync('dist', { recursive: true })
const staging = mkdtempSync('.clackety-build-')
try {
  execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '--outDir', staging], { stdio: 'inherit' })
  function publish(dir) {
    const source = join(staging, dir)
    const target = join('dist', dir)
    mkdirSync(target, { recursive: true })
    const fresh = new Set(readdirSync(source))
    for (const file of readdirSync(source, { withFileTypes: true })) {
      if (file.isDirectory()) {
        publish(join(dir, file.name))
        continue
      }
      const from = join(source, file.name), to = join(target, file.name)
      if (!existsSync(to) || !readFileSync(from).equals(readFileSync(to))) renameSync(from, to)
    }
    for (const file of readdirSync(target)) {
      if (!fresh.has(file) && /\.(?:js|d\.ts)$/.test(file)) rmSync(join(target, file))
    }
  }
  publish('')
} finally {
  rmSync(staging, { recursive: true, force: true })
}
