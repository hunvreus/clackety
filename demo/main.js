import { clackety, switches } from '../dist/index.js'

const target = document.querySelector('textarea')
const select = document.querySelector('select')
const volume = document.querySelector('#volume')
const toggle = document.querySelector('#toggle')
const status = document.querySelector('output')
const keyboard = clackety({ target, stereo: 0.6 })

for (const name of switches) {
  const label = name.replaceAll('-', ' ').replace(/\b\w/g, letter => letter.toUpperCase())
  select.add(new Option(label.replace('Ibm', 'IBM').replace('Skcm', 'SKCM'), name))
}
select.value = 'novelkeys-cream'

async function update(action) {
  status.value = 'Loading…'
  try {
    await action()
    status.value = keyboard.enabled ? 'Sound on' : 'Sound off'
    target.focus()
  } catch (error) {
    status.value = error.message
  }
  toggle.textContent = keyboard.enabled ? 'Mute' : 'Enable sound'
}

toggle.onclick = () => update(() => keyboard.enabled ? keyboard.disable() : keyboard.enable())
select.onchange = () => update(() => keyboard.setSwitch(select.value))
volume.oninput = () => keyboard.setVolume(volume.valueAsNumber / 100)
document.querySelector('#preview').onclick = () => update(() => keyboard.play('Enter'))
