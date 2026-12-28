import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

function output(tool, args) {
  return execFileSync(tool, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
}
function run(tool, args, env = process.env) {
  execFileSync(tool, args, { stdio: 'inherit', env })
}

export function developerID(list, requested) {
  const identities = [...list.matchAll(/\b([A-F0-9]{40}) "(Developer ID Application: .+ \(([A-Z0-9]{10})\))"/gi)]
    .map(([, hash, name, team]) => ({ hash, name, team }))
    .filter(({ hash, name }) => !requested || requested === name || requested.toUpperCase() === hash.toUpperCase())
  if (!identities.length) throw Error('No matching Developer ID Application certificate and private key. Ask the Account Holder to issue a certificate for this Mac or import an existing signing identity. See desktop/README.md.')
  if (identities.length > 1) throw Error('Multiple Developer ID Application certificates. Set CLACKETY_SIGN_IDENTITY to the certificate hash shown by security find-identity -v -p codesigning.')
  return identities[0]
}

function digest(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

async function setup(profile, team) {
  if (!process.stdin.isTTY) throw Error('Run pnpm setup:mac in Terminal to enter your Apple ID privately.')
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  let account
  try {
    account = (await prompt.question('Apple Account email for team ' + team + ' > ')).trim()
  } finally {
    prompt.close()
  }
  if (!account) throw Error('Setup cancelled.')
  console.log('At https://account.apple.com/ open Sign-In and Security → App-Specific Passwords.')
  console.log('Generate a password for Clackety and paste it only into the secure Apple prompt below.')
  run('xcrun', ['notarytool', 'store-credentials', profile, '--apple-id', account, '--team-id', team])
}

export function accepted(result, id) {
  if (result.id !== id || result.status !== 'Accepted')
    throw Error('Apple returned ' + result.status + ' for ' + id + '. Inspect the notarization log before retrying.')
}

// Keep the pre-submission archive for a retry after a lost connection. A ticket
// is only attached to the exact bytes that were submitted to Apple.
function finish(archive, destination, team, version, build, fromXcode = false) {
  const stage = mkdtempSync('desktop/dist/.staple-')
  try {
    const app = stage + '/Clackety.app'
    const final = stage + '/final'
    mkdirSync(final)
    const zip = final + '/Clackety.zip'
    if (fromXcode) run('ditto', [archive, app])
    else run('ditto', ['-x', '-k', archive, stage])
    const requirement = 'anchor apple generic and identifier "dev.clackety.mac" and certificate leaf[subject.OU] = "' + team +
      '" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
    const verify = path => {
      run('codesign', ['--verify', '--strict', '--all-architectures', '-R=' + requirement, path])
      run('lipo', [path + '/Contents/MacOS/Clackety', '-verify_arch', 'arm64', 'x86_64'])
      if (plist(path, 'CFBundleShortVersionString') !== version || plist(path, 'CFBundleVersion') !== build)
        throw Error('Archive version does not match desktop/Info.plist.')
    }
    if (fromXcode) verify(app)
    run('xcrun', ['stapler', 'staple', app])
    run('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip])
    run('ditto', ['-x', '-k', zip, stage + '/verify'])
    const check = stage + '/verify/Clackety.app'
    verify(check)
    run('xcrun', ['stapler', 'validate', check])
    run('spctl', ['--assess', '--type', 'execute', '--verbose', check])
    writeFileSync(final + '/SHA256SUMS', digest(zip) + '  Clackety.zip\n')
    renameSync(final, destination)
    console.log('Verified ' + destination + '/Clackety.zip. Nothing published.')
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

function plist(app, key) {
  return output('plutil', ['-extract', key, 'raw', app ? app + '/Contents/Info.plist' : 'desktop/Info.plist'])
}

async function main() {
  const [mode, ...extra] = process.argv.slice(2)
  const fromXcode = mode === '--from-xcode'
  if (fromXcode ? extra.length !== 1 || !/^(.*\/)?Clackety\.app\/?$/.test(extra[0])
    : extra.length || ![undefined, '--check', '--setup', '--resume'].includes(mode))
    throw Error('Usage: node scripts/release-mac.js [--check | --setup | --resume | --from-xcode path/to/Clackety.app]')
  if (process.platform !== 'darwin') throw Error('Use a Mac with Xcode installed.')
  const identities = () => output('security', ['find-identity', '-v', '-p', 'codesigning'])
  let list = identities()
  if (mode === '--setup' && process.stdin.isTTY && !list.includes('Developer ID Application:')) {
    console.log('Only the Account Holder can issue a local Developer ID Application certificate.')
    console.log('Have them upload a certificate request from this Mac at https://developer.apple.com/account/resources/certificates/add')
    console.log('Open the resulting .cer on this Mac, or import an existing signing identity from a trusted .p12 in Keychain Access.')
    console.log('See desktop/README.md for instructions.')
    const prompt = createInterface({ input: process.stdin, output: process.stdout })
    try {
      await prompt.question('After the certificate is installed, press Return to check it. ')
    } finally {
      prompt.close()
    }
    list = identities()
  }
  const signer = developerID(list, process.env.CLACKETY_SIGN_IDENTITY)
  console.log('Signing with ' + signer.name)
  const profile = process.env.CLACKETY_NOTARY_PROFILE || 'clackety'
  const credentials = ['--keychain-profile', profile, '--output-format', 'json']
  if (mode === '--setup') await setup(profile, signer.team)
  if (!fromXcode) output('xcrun', ['notarytool', 'history', ...credentials])
  if (mode === '--check' || mode === '--setup') {
    console.log('Developer ID and Apple notarization credentials available. No app submitted.')
    return
  }

  const version = plist(null, 'CFBundleShortVersionString')
  const build = plist(null, 'CFBundleVersion')
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[1-9]\d*$/.test(build)) throw Error('Invalid Mac version or build number.')
  const destination = 'desktop/dist/mac-v' + version
  const receipt = destination + '-' + build + '.json'
  const archive = 'desktop/dist/Clackety-for-notarization.zip'
  if (existsSync(destination)) throw Error('A verified archive already exists at ' + destination)
  if (fromXcode) {
    mkdirSync('desktop/dist', { recursive: true })
    return finish(extra[0], destination, signer.team, version, build, true)
  }
  if (mode !== '--resume') {
    if (existsSync(receipt)) throw Error('Already submitted. Use pnpm release:mac --resume or increment CFBundleVersion for a new build.')
    run('pnpm', ['build'])
    run(process.execPath, ['scripts/desktop.js', '--release'], { ...process.env, CLACKETY_SIGN_IDENTITY: signer.hash })
    const sha256 = digest(archive)
    const { id } = JSON.parse(output('xcrun', ['notarytool', 'submit', archive, ...credentials]))
    if (!id) throw Error('No Apple submission ID. Check notarytool history before retrying.')
    console.log('Apple submission ' + id)
    writeFileSync(receipt, JSON.stringify({ id, sha256, team: signer.team }) + '\n', { flag: 'wx' })
  }
  const { id, sha256, team } = JSON.parse(readFileSync(receipt))
  if (team !== signer.team || sha256 !== digest(archive)) throw Error('Team or archive differs from the original submission.')
  console.log('Waiting for Apple. To continue later, run pnpm release:mac --resume')
  const result = JSON.parse(output('xcrun', ['notarytool', 'wait', id, '--timeout', '30m', ...credentials]))
  accepted(result, id)
  finish(archive, destination, team, version, build)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1 })
}
