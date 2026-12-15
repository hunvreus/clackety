const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Wait for the first sound to load before starting the clock.
export async function playSequence(sound, current, animate, delay = wait) {
  await sound.play('ShiftRight')
  if (!current()) return
  animate?.('ShiftRight', 'down')
  await delay(85)
  for (const letter of 'Clackety') {
    if (!current()) return
    const code = 'Key' + letter.toUpperCase()
    animate?.(code, 'down')
    await sound.play(code)
    await delay(75)
    if (!current()) return
    animate?.(code, 'up')
    await sound.play(code, 'up')
    if (letter === 'C') {
      await delay(35)
      if (!current()) return
      animate?.('ShiftRight', 'up')
      await sound.play('ShiftRight', 'up')
    }
    await delay(55)
  }
}
