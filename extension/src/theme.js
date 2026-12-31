// Run before first paint on every extension page.
const palette = matchMedia('(prefers-color-scheme: dark)')
function syncTheme() {
  document.documentElement.dataset.theme = palette.matches ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]').content = palette.matches ? '#26282c' : '#f5f5f7'
}
syncTheme()
palette.addEventListener('change', syncTheme)
