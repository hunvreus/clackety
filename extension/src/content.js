// Rich text editors commonly use a same-origin frame. Do not attach to
// embedded cross-origin sites, even if they have a separate grant.
if (window === top || (window.origin !== 'null' && location.ancestorOrigins.length &&
    Array.from(location.ancestorOrigins).every(origin => origin === window.origin))) {
  globalThis.clacketyPage ??= import(chrome.runtime.getURL('page.js'))
    .then(module => module.attach())
    .catch(error => {
      delete globalThis.clacketyPage
      console.error('Clackety could not start', error)
    })
}
