export function bindTheme() {
  const $ = (selector) => document.querySelector(selector)
  const theme = $('#theme')
  const systemTheme = matchMedia('(prefers-color-scheme: dark)')
  const root = document.documentElement

  function applyTheme(darkMode) {
    root.dataset.theme = darkMode ? 'dark' : 'light'
    theme.setAttribute('aria-checked', String(darkMode))
    theme.title = darkMode ? 'Switch to light mode' : 'Switch to dark mode'
    $('meta[name="theme-color"]').content = darkMode ? '#1c1b19' : '#f7f2e8'
  }

  applyTheme(root.dataset.theme === 'dark')
  systemTheme.addEventListener('change', (event) => {
    if (root.hasAttribute('data-auto-theme')) applyTheme(event.matches)
  })
  theme.onclick = () => {
    const next = root.dataset.theme !== 'dark'
    applyTheme(next)
    root.removeAttribute('data-auto-theme')
    try {
      localStorage.setItem('clackety-theme', next ? 'dark' : 'light')
    } catch {
      // Storage can be disabled. Keep the selection for this page.
    }
  }
}
