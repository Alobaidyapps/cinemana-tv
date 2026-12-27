import { tr, part } from './store.js'
import { title, genres, HttpError } from './api.js'

/** h('div.cls', { onclick }, ...children): text always arrives as text, never as markup. */
export function h(what, props, ...children) {
  const [tag, ...classes] = what.split('.')
  const el = document.createElement(tag || 'div')
  if (classes.length) el.className = classes.join(' ')
  for (const [k, v] of Object.entries(props || {})) { if (v == null || v === false) continue; if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v === true ? '' : v) }
  el.append(...children.flat().filter(c => c != null && c !== false && c !== ''))
  return el
}

const PATHS = {
  home: 'M10,20v-6h4v6h5v-8h3L12,3 2,12h3v8z', search: 'M15.5,14h-0.79l-0.28,-0.27C15.41,12.59 16,11.11 16,9.5 16,5.91 13.09,3 9.5,3S3,5.91 3,9.5 5.91,16 9.5,16c1.61,0 3.09,-0.59 4.23,-1.57l0.27,0.28v0.79l5,4.99L20.49,19l-4.99,-5zM9.5,14C7.01,14 5,11.99 5,9.5S7.01,5 9.5,5 14,7.01 14,9.5 11.99,14 9.5,14z',
  movie: 'M18,4l2,4h-3l-2,-4h-2l2,4h-3l-2,-4H8l2,4H7L5,4H4c-1.1,0 -1.99,0.9 -1.99,2L2,18c0,1.1 0.9,2 2,2h16c1.1,0 2,-0.9 2,-2V4h-4z', person: 'M12,12c2.21,0 4,-1.79 4,-4s-1.79,-4 -4,-4 -4,1.79 -4,4 1.79,4 4,4zM12,14c-2.67,0 -8,1.34 -8,4v2h16v-2c0,-2.66 -5.33,-4 -8,-4z',
  play: 'M8,5v14l11,-7z', pause: 'M6,19h4V5H6v14zM14,5v14h4V5h-4z', star: 'M12,17.27L18.18,21l-1.64,-7.03L22,9.24l-7.19,-0.61L12,2 9.19,8.63 2,9.24l5.46,4.73L5.82,21z', add: 'M19,13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z', check: 'M9,16.17L4.83,12l-1.42,1.41L9,19 21,7l-1.41,-1.41z',
  subtitles: 'M20,4L4,4c-1.1,0 -2,0.9 -2,2v12c0,1.1 0.9,2 2,2h16c1.1,0 2,-0.9 2,-2L22,6c0,-1.1 -0.9,-2 -2,-2zM4,12h4v2L4,14v-2zM14,18L4,18v-2h10v2zM20,18h-4v-2h4v2zM20,14L10,14v-2h10v2z', tune: 'M3,17v2h6v-2H3zM3,5v2h10V5H3zM13,21v-2h8v-2h-8v-2h-2v6h2zM7,9v2H3v2h4v2h2V9H7zM21,13v-2H11v2h10zM15,9h2V7h4V5h-4V3h-2v6z',
  family: 'M16,11c1.66,0 2.99,-1.34 2.99,-3S17.66,5 16,5c-1.66,0 -3,1.34 -3,3s1.34,3 3,3zM8,11c1.66,0 2.99,-1.34 2.99,-3S9.66,5 8,5C6.34,5 5,6.34 5,8s1.34,3 3,3zM8,13c-2.33,0 -7,1.17 -7,3.5V19h14v-2.5C15,14.17 10.33,13 8,13zM16,13c-0.29,0 -0.62,0.02 -0.97,0.05 1.16,0.84 1.97,1.97 1.97,3.45V19h6v-2.5c0,-2.33 -4.67,-3.5 -7,-3.5z',
  trophy: 'M19,5h-2V3H7v2H5c-1.1,0 -2,0.9 -2,2v1c0,2.55 1.92,4.63 4.39,4.94 0.63,1.5 1.98,2.63 3.61,2.96V19H7v2h10v-2h-4v-3.1c1.63,-0.33 2.98,-1.46 3.61,-2.96C19.08,12.63 21,10.55 21,8V7c0,-1.1 -0.9,-2 -2,-2zM5,8V7h2v3.82C5.84,10.4 5,9.3 5,8zM19,8c0,1.3 -0.84,2.4 -2,2.82V7h2v1z', previous: 'M6,6h2v12H6zM9.5,12l8.5,6V6z', next: 'M6,18l8.5,-6L6,6v12zM16,6v12h2V6h-2z',
  back: 'M20,11H7.83l5.59-5.59L12,4l-8,8 8,8 1.41-1.41L7.83,13H20v-2z', close: 'M19,6.41L17.59,5 12,10.59 6.41,5 5,6.41 10.59,12 5,17.59 6.41,19 12,13.41 17.59,19 19,17.59 13.41,12z', full: 'M7,14H5v5h5v-2H7v-3zM5,10h2V7h3V5H5v5zM17,17h-3v2h5v-5h-2v3zM14,5v2h3v3h2V5h-5z', small: 'M5,16h3v3h2v-5H5v2zM8,8H5v2h5V5H8v3zM14,19h2v-3h3v-2h-5v5zM16,8V5h-2v5h5V8h-3z',
  replay: 'M12,5V1L7,6l5,5V7c3.31,0 6,2.69 6,6s-2.69,6 -6,6 -6,-2.69 -6,-6H4c0,4.42 3.58,8 8,8s8,-3.58 8,-8 -3.58,-8 -8,-8z', forward: 'M12,5V1l5,5 -5,5V7c-3.31,0 -6,2.69 -6,6s2.69,6 6,6 6,-2.69 6,-6h2c0,4.42 -3.58,8 -8,8s-8,-3.58 -8,-8 3.58,-8 8,-8z',
  cast: 'M6,22h12l-6,-6zM21,3H3c-1.1,0 -2,0.9 -2,2v12c0,1.1 0.9,2 2,2h4v-2H3V5h18v12h-4v2h4c1.1,0 2,-0.9 2,-2V5c0,-1.1 -0.9,-2 -2,-2z', share: 'M12,2l4,4 -1.4,1.4L13,5.8V15h-2V5.8L9.4,7.4 8,6zM6,9h3v2H7v9h10v-9h-2V9h3c0.6,0 1,0.4 1,1v11c0,0.6 -0.4,1 -1,1H6c-0.6,0 -1,-0.4 -1,-1V10c0,-0.6 0.4,-1 1,-1z',
}
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', PATHS[name]); svg.append(path)
  return svg
}
export const button = (cls, name, text, onclick, props) => h('button' + cls, { type: 'button', onclick, ...props }, name && icon(name), text)
export const bar = value => h('span.bar', null, h('i', { style: `width:${Math.max(2, value * 100)}%` }))
export const picture = (src, eager) => { const i = h('img', { alt: '', decoding: 'async', loading: eager ? 'eager' : 'lazy' }); i.onerror = () => i.remove(); i.src = src; return i }

export function poster(v, open, progress = part(v.id)) {
  return h('button.poster', { type: 'button', onclick: () => open(v), 'aria-label': title(v) }, h('span.any', null, title(v)), v.poster && picture(v.poster), progress > 0 && bar(progress))
}
export const duration = sec => { const m = Math.floor(sec / 60), hh = Math.floor(m / 60); return m < 1 ? '' : hh ? tr(`${hh} س ${m % 60} د`, `${hh}h ${m % 60}m`) : tr(`${m} د`, `${m} min`) }
export const clock = sec => { sec = Math.max(0, Math.floor(sec || 0)); const two = n => String(n).padStart(2, '0'), hh = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60; return hh ? `${hh}:${two(m)}:${two(sec % 60)}` : `${m}:${two(sec % 60)}` }
export function meta(v) {
  const parts = [v.year, v.series ? tr('مسلسل', 'Series') : duration(v.sec), genres(v).slice(0, 3).join(tr('، ', ', '))].filter(Boolean)
  return h('p.meta', null, v.stars && h('b', null, icon('star'), v.stars), ...parts.map(p => h('span', null, p)))
}
export const explain = e => e instanceof HttpError ? tr(`أعاد خادم سينمانا خطأ (${e.code}). حاول بعد قليل.`, `Cinemana's server returned an error (${e.code}). Try again shortly.`)
  : tr('تعذر الوصول إلى سينمانا. تحقق من الإنترنت ثم حاول مرة أخرى.', "Can't reach Cinemana. Check the internet and try again.")
export const message = (text, retry) => h('div.message', { role: 'status' }, h('p', null, text), retry && button('.pill', null, tr('حاول مرة أخرى', 'Try again'), retry))
export const waiting = () => h('div.grid.wait', { 'aria-label': tr('جارٍ التحميل', 'Loading') }, ...Array.from({ length: 12 }, () => h('div.poster')))

/** Calls more() whenever the end of a list comes near. more() answers false when there is nothing left. */
export function endless(el, more, sideways) {
  const mark = h('i', { 'aria-hidden': 'true', style: 'width:1px;height:1px' }); el.append(mark)
  let busy = false
  const eye = new IntersectionObserver(async e => {
    if (!e.some(x => x.isIntersecting) || busy) return
    busy = true
    const go = await more(mark).catch(() => null)
    busy = false
    if (go === false) { eye.disconnect(); mark.remove() } else if (go) { eye.unobserve(mark); eye.observe(mark) }
  }, { root: sideways ? el : el.closest('.page'), rootMargin: sideways ? '0px 400px' : '700px 0px' })
  eye.observe(mark)
}

/** A panel from the bottom. Tapping outside closes it. */
export function sheet(parent, heading, ...content) {
  const el = h('div.sheet', { role: 'dialog', 'aria-label': heading, onclick: e => { if (e.target === el) el.remove() } }, h('div', null, h('h2', null, heading), ...content))
  parent.append(el)
  return el
}
