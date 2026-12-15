// Multiple injections share one isolated world. Allow a later retry if loading fails.
globalThis.clacketyPage ??= import(chrome.runtime.getURL('page.js'))
  .then((module) => module.attach())
  .catch((error) => {
    delete globalThis.clacketyPage
    console.error('Clackety could not start', error)
  })
