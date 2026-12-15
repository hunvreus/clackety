const button = document.getElementById('get-extension')
const local = location.origin === 'http://127.0.0.1:5199'

async function detect() {
  const runtime = window.chrome?.runtime
  let installed = false
  if (runtime?.sendMessage) {
    try {
      const id =
        button.dataset.storeId ||
        (local && (await fetch('/__clackety-local-id').then((res) => res.text())))
      if (id && /^[a-p]{32}$/.test(id)) {
        const result = await runtime.sendMessage(id, { type: 'clackety:installed' })
        installed = result?.installed === true
      }
    } catch {
      // Missing, disabled or blocked extensions leave the install link available.
    }
  }
  button.hidden = installed
  document.getElementById('installed').hidden = !installed
  document.getElementById('preview-help').hidden = installed || !!button.dataset.storeId
  document.getElementById('extension-help').hidden = !installed && !button.dataset.storeId
}
export function detectInstallation() {
  if (!button.dataset.storeId && !local) return
  void detect()
  window.addEventListener('focus', detect)
}
