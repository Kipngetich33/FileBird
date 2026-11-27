// Runs BridgeX on Ubuntu 24.04 from this Mac (Milestone 12), in a container on
// the Colima VM: a stand-in for an Ubuntu desktop with X (Xvfb), D-Bus and a
// Secret Service keyring (test/linux/Dockerfile, test/linux/desktop-session.sh).
//
//   npm run linux -- up         build the image, start the container, install, build
//   npm run linux -- sync       copy the working tree in again and rebuild (after edits)
//   npm run linux -- test       unit tests, integration tests and smoke, on Ubuntu
//   npm run linux -- package    the Linux build (npm run build:linux), made natively on Ubuntu → release/
//   npm run linux -- exec <cmd> any command inside the desktop session
//   npm run linux -- down       remove the container (and its volumes)
//
// The container shares the VM's network (the test SSH server binds the VM's
// 127.0.0.1) and its Docker socket (the tests start that server themselves).
// Its own node_modules are installed on Linux, never copied from this Mac.
// Needs `colima start fly`.
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const IMAGE = 'bridgex-ubuntu:24.04'
const NAME = 'bridgex-ubuntu'
const APP = '/home/tester/app'
const SESSION = 'test/linux/desktop-session.sh'

/** Runs a command, streaming its output; rejects on a non-zero exit. */
function sh(command, args, { allowFail = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 || allowFail ? resolve(code) : reject(new Error(`${command} ${args.slice(0, 4).join(' ')} … exited ${code}`))))
  })
}

const inside = (script, { root = false, allowFail = false } = {}) =>
  sh('docker', ['exec', ...(root ? [] : ['-u', 'tester']), '-w', APP, NAME, 'bash', '-lc', script], { allowFail })

async function sync() {
  // Source only: this Mac's node_modules, builds and planning notes stay out.
  await inside(
    `rsync -a --delete --exclude=/node_modules --exclude=/release --exclude=/out --exclude=/docs --exclude=/screenshots --exclude=/.git --exclude='*.tsbuildinfo' /src/ ${APP}/`
  )
}

async function install() {
  await inside('npm ci --no-audit --no-fund')
  // npm ci has been seen to skip Electron's download here; this is a no-op when it is present.
  await inside('test -x node_modules/electron/dist/electron || node node_modules/electron/install.js')
  // As the .deb installs it: Chromium's setuid sandbox helper, owned by root.
  await inside('chown root:root node_modules/electron/dist/chrome-sandbox && chmod 4755 node_modules/electron/dist/chrome-sandbox', { root: true })
}

async function up() {
  await sh('docker', ['build', '-t', IMAGE, join(ROOT, 'test/linux')])
  await sh('docker', ['rm', '-f', '-v', NAME], { allowFail: true })
  await sh('docker', [
    'run', '-d', '--name', NAME,
    '--network', 'host',
    // Chromium's sandbox needs user namespaces, which Docker's default seccomp
    // profile forbids; an Ubuntu desktop allows them. The app's sandbox stays on.
    '--security-opt', 'seccomp=unconfined',
    '--shm-size', '1g',
    '-v', '/var/run/docker.sock:/var/run/docker.sock',
    '-v', `${ROOT}:/src:ro`,
    IMAGE, 'sleep', 'infinity'
  ])
  await inside(`gid=$(stat -c %g /var/run/docker.sock); groupadd -o -g "$gid" dockerhost 2>/dev/null || true; usermod -aG dockerhost tester; chown tester ${APP}`, { root: true })
  await sync()
  await install()
  await inside('npm run build')
}

async function test() {
  const failures = []
  for (const [label, command] of [
    ['unit', 'npm test'],
    ['integration', `${SESSION} npm run test:integration`],
    ['smoke', `${SESSION} npm run smoke`]
  ]) {
    console.log(`\n=== ${label} (Ubuntu 24.04) ===`)
    if ((await inside(command, { allowFail: true })) !== 0) failures.push(label)
  }
  if (failures.length > 0) throw new Error(`Failed on Ubuntu: ${failures.join(', ')}`)
  console.log('\nAll passed on Ubuntu 24.04.')
}

async function packageLinux() {
  await inside('rm -rf release && npm run build:linux')
  await mkdir(join(ROOT, 'release'), { recursive: true })
  await sh('sh', ['-c', `docker exec ${NAME} sh -c 'cd ${APP}/release && tar -cf - $(ls *.deb *.AppImage 2>/dev/null)' | tar -xf - -C '${join(ROOT, 'release')}'`])
  await sh('sh', ['-c', `ls -l '${join(ROOT, 'release')}'/*linux*`])
}

const [command, ...rest] = process.argv.slice(2)
switch (command) {
  case 'up':
    await up()
    break
  case 'sync':
    await sync()
    await inside('npm run build')
    break
  case 'test':
    await test()
    break
  case 'package':
    await packageLinux()
    break
  case 'exec':
    await inside(`${SESSION} ${rest.join(' ')}`)
    break
  case 'down':
    await sh('docker', ['rm', '-f', '-v', NAME], { allowFail: true })
    break
  default:
    console.log('Usage: npm run linux -- up | sync | test | package | exec <command> | down')
    process.exitCode = 1
}
