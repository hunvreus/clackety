// The strip scrolls natively for touch, trackpads and keyboard navigation.
// Use actual card positions so a resize never changes which items are available.
export function carousel(strip, previous, next) {
  function sync() {
    previous.disabled = strip.scrollLeft <= 1
    next.disabled = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1
  }
  function move(direction) {
    if (strip.children.length < 2) return
    const step = strip.children[1].offsetLeft - strip.children[0].offsetLeft
    const visible = Math.max(1, Math.floor(strip.clientWidth / step))
    strip.scrollBy({ left: direction * visible * step, behavior: 'auto' })
  }
  previous.onclick = () => move(-1)
  next.onclick = () => move(1)
  strip.addEventListener('scroll', sync)
  new ResizeObserver(sync).observe(strip)

  // Support a vertical mouse wheel too. Return scrolling to the page at either end.
  let timer
  strip.addEventListener('wheel', event => {
    if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY) return
    const max = strip.scrollWidth - strip.clientWidth
    if (event.deltaY < 0 ? strip.scrollLeft <= 0 : strip.scrollLeft >= max - 1) return
    event.preventDefault()
    strip.classList.add('wheeling')
    strip.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? strip.clientWidth : 1)
    clearTimeout(timer)
    timer = setTimeout(() => strip.classList.remove('wheeling'), 140)
  }, { passive: false })

  // Capture only after a drag starts. A regular click still reaches the card.
  let drag
  strip.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button === 0)
      drag = { x: e.clientX, left: strip.scrollLeft }
  })
  strip.addEventListener('pointermove', e => {
    if (!drag || !(e.buttons & 1)) return
    const delta = e.clientX - drag.x
    if (Math.abs(delta) < 6 && !strip.hasPointerCapture(e.pointerId)) return
    strip.setPointerCapture(e.pointerId)
    strip.classList.add('dragging')
    strip.scrollLeft = drag.left - delta
  })
  function end() {
    drag = undefined
    strip.classList.remove('dragging')
  }
  strip.addEventListener('pointerup', end)
  strip.addEventListener('lostpointercapture', end)
  strip.addEventListener('pointercancel', end)
  strip.addEventListener('pointerleave', e => { if (!strip.hasPointerCapture(e.pointerId)) end() })
  return sync
}
