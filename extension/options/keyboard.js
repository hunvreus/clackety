import { mountKeyboard } from '../../assets/player.js'
import { updateSettings } from '../src/settings.js'
import { createEditor } from './editor.js'

mountKeyboard({
  createEditor,
  saveMix(target, level, stereo) {
    return updateSettings(settings => {
      if (target.id === 'volume') settings.volume = level
      else settings.stereo = stereo
    })
  },
})
