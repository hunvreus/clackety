import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const development = join(homedir(), 'Library/Application Support/Clackety/Development')

// Ad-hoc signatures bind Input Monitoring to just one build. Keep a local
// identity outside the repository and never install it as a trusted root.
export function signDesktop(app, release = false) {
  const identity = process.env.CLACKETY_SIGN_IDENTITY
  if (identity) {
    const options = release ? ['--options', 'runtime', '--timestamp'] : []
    execFileSync('codesign', ['--force', ...options, '--sign', identity, app], { stdio: 'inherit' })
  } else {
    const localTool = join(development, 'rcodesign')
    const signer = existsSync(localTool) ? localTool : 'rcodesign'
    try {
      execFileSync(signer, ['--version'])
    } catch {
      throw Error('Install rcodesign or set CLACKETY_SIGN_IDENTITY. See desktop/README.md.')
    }
    const folder = join(development, 'identity')
    const key = join(folder, 'key.pem')
    const cert = join(folder, 'cert.pem')
    if (!existsSync(folder)) {
      mkdirSync(development, { recursive: true, mode: 0o700 })
      const dir = mkdtempSync(join(development, 'new-'))
      execFileSync('/usr/bin/openssl', ['req', '-newkey', 'rsa:2048', '-x509', '-nodes',
        '-days', '3650', '-config', 'desktop/local-signing.conf',
        '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'pipe' })
      chmodSync(join(dir, 'key.pem'), 0o600)
      renameSync(dir, folder)
    }
    execFileSync(signer, ['sign', '--timestamp-url', 'none', '--pem-source', cert, '--pem-source', key, app])
  }
  execFileSync('codesign', ['--verify', '--strict', app], { stdio: 'inherit' })
}
