import { bindSound } from './sound.js'
import { preferences } from '../src/rules.js'
import { board, readKeyboard } from '../src/layout-store.js'
import { updateSettings } from '../src/settings.js'
import { addKeyboard, importKeyboard, exportKeyboard, removeKeyboard, keyboardFile, limit } from './keyboard-files.js'

const ready = bindSound()
const $ = id => document.getElementById(id)
const pages = [...document.querySelectorAll('[data-page]')]
const links = [...document.querySelectorAll('nav a')]

function showPage() {
  const hash = location.hash || localStorage.getItem('settingsPane')
  const selected = links.find(link => link.hash === hash) ?? links[0]
  if (!location.hash) history.replaceState(null, '', selected.hash)
  localStorage.setItem('settingsPane', selected.hash)
  $('pane-title').textContent = selected.textContent
  for (const link of links) {
    if (link === selected) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  for (const page of pages) page.hidden = page.dataset.page !== selected.hash.slice(2)
  document.title = selected.textContent + ' · Clackety'
  $('status').textContent = ''
  if (selected.hash !== '#/keyboard' && $('play').classList.contains('playing')) $('play').click()
  if (selected.hash === '#/general') showShortcuts()
}

function showShortcuts() {
  chrome.commands.getAll().then(commands => {
    for (const { name, shortcut } of commands) {
      const row = $('command-' + name)
      if (row) row.textContent = shortcut || 'Not set'
    }
  })
}
$('shortcuts').onclick = () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })
window.addEventListener('focus', () => {
  if (location.hash === '#/general') showShortcuts()
})
$('version').textContent = 'Version ' + chrome.runtime.getManifest().version
window.addEventListener('hashchange', showPage)
showPage()

for (const button of document.querySelectorAll('[data-cycle]')) {
  button.onclick = () => {
    const menu = $(button.dataset.cycle)
    const direction = button.previousElementSibling ? 1 : -1
    menu.selectedIndex = (menu.selectedIndex + direction + menu.length) % menu.length
    menu.dispatchEvent(new Event('input'))
    menu.dispatchEvent(new Event('change'))
  }
}

$('import').onclick = () => $('pack').click()
$('pack').onchange = () => {
  const file = $('pack').files[0]
  $('pack').value = ''
  if (file) void changeKeyboard('import', file)
}
$('forget').onclick = () => changeKeyboard('remove')
$('export').onclick = () => changeKeyboard('export')

async function changeKeyboard(action, file) {
  const status = $('status')
  const controls = [$('import'), $('forget'), $('export')]
  for (const button of controls) button.disabled = true
  status.textContent = ''
  try {
    const saved = preferences((await chrome.storage.local.get('settings')).settings)
    const label = $('voice').selectedOptions[0]?.textContent
    if (action !== 'import' && (!label || $('voice').value !== saved.voice))
      throw Error('The selected keyboard changed. Choose a keyboard and try again.')
    if (action === 'export') {
      const current = await readKeyboard(saved)
      return await exportKeyboard(current?.layout ?? { base: saved.voice, overrides: {} }, label)
    }
    if (action === 'remove') {
      if (!board(saved)?.name || !confirm('Remove “' + label + '” and its key edits? The original file will stay on your computer.')) return
      return await updateSettings(settings => removeKeyboard(settings, saved))
    }
    const { clackety, switches } = await import('../../dist/index.js')
    const next = await importKeyboard(file, id => switches.includes(id))
    if (keyboardFile(next).size > limit) throw Error('Keep the saved keyboard under 8.5 MB.')
    const player = clackety({ switch: next })
    try { await player.preload() } finally { await player.destroy() }
    await updateSettings(settings => addKeyboard(settings, next, file.name.replace(/\.[^.]+$/, '').slice(0, 75)))
  } catch (error) {
    status.textContent = error.message
  } finally {
    for (const button of controls) button.disabled = false
  }
}

$('import-mouse').onclick = () => $('mouse-pack').click()
$('mouse-pack').onchange = () => {
  const file = $('mouse-pack').files[0]
  $('mouse-pack').value = ''
  if (file) void changeMouse(file)
}
$('forget-mouse').onclick = () => changeMouse(null)

async function changeMouse(file) {
  const controls = [$('import-mouse'), $('forget-mouse')]
  const selected = $('mouseSound').value
  for (const input of controls) input.disabled = true
  $('status').textContent = ''
  try {
    if (!file) {
      if (!confirm('Remove this imported mouse pack? The original file will stay on your computer.')) return
      await updateSettings(settings => {
        if (!settings.mousePacks?.some(pack => pack.id === selected)) return false
        settings.mousePacks = settings.mousePacks.filter(pack => pack.id !== selected)
        if (settings.mix?.mouseSound === selected) settings.mix.mouseSound = 'orochi'
        return { [selected]: null }
      })
      return
    }
    if (!file.size || file.size > 8_000_000 || !/\.zip$/i.test(file.name))
      throw Error('Choose a Mechvibes or Thock mouse ZIP under 8 MB.')
    const [{ readPack }, { clackety }] = await Promise.all([
      import('../../assets/import-pack.js'), import('../../dist/index.js'),
    ])
    const pack = readPack(new Uint8Array(await file.arrayBuffer()), true)
    const check = clackety({ mouse: true, mouseSound: async () => pack })
    try { await check.preloadMouse() } finally { await check.destroy() }
    const id = 'mouse:' + crypto.randomUUID()
    await updateSettings(settings => {
      settings.mousePacks = [...(settings.mousePacks ?? []), { id, name: pack.name }]
      settings.mix = { ...settings.mix, mouseSound: id }
      return { [id]: pack }
    })
  } catch (error) {
    $('status').textContent = error.message
  } finally {
    for (const input of controls) input.disabled = false
  }
}

// A missed drop must never navigate away from an open draft.
for (const type of ['dragover', 'drop']) {
  document.addEventListener(type, event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault()
  })
}

for (const name of ['mouse', 'keyboard']) {
  const page = document.querySelector('[data-page="' + name + '"]')
  page.ondragover = event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }
  page.ondrop = event => {
    event.preventDefault()
    const files = event.dataTransfer.files
    if (files.length !== 1) { $('status').textContent = 'Drop one file at a time.'; return }
    if (name === 'mouse' && !$('import-mouse').disabled) void changeMouse(files[0])
    if (name === 'keyboard' && !$('import').disabled) void changeKeyboard('import', files[0])
  }
}

async function customize() {
  $('customize').disabled = true
  $('status').textContent = ''
  if ($('play').classList.contains('playing')) $('play').click()
  try {
    const { openEditor } = await import('./editor.js')
    await openEditor()
  } catch (error) { $('status').textContent = error.message }
  finally { $('customize').disabled = false }
}
$('customize').onclick = customize
if (location.hash === '#/keyboard/edit') {
  history.replaceState(null, '', '#/keyboard')
  void ready.then(customize)
}
