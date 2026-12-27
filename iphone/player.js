// The player. One video element is kept for good: a phone lets it play with sound only after a tap has touched that very element.
import * as api from './api.js'
import { tr, prefs, setPref, note, resumeAt, familyFor, setFamilyFor } from './store.js'
import { h, icon, button, clock, explain, sheet } from './ui.js'

const box = document.getElementById('player')
const video = h('video', { playsInline: true, preload: 'auto', 'x-webkit-airplay': 'allow' })
video.setAttribute('webkit-playsinline', '')
const phone = matchMedia('(pointer: coarse)').matches
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
const label = n => n >= 2160 ? '4K' : n + 'p'

let isOpen = false, now = null, info = null, files = [], height = 0, episodes = [], turn = 0
let wanted = 0 // Quality picked in the player. It holds for the following episodes too, until the player is left.
let last = 0 // The second reached, kept here because a failed file forgets it.
let start = 0, begun = false, shown = false, lastSeek = 0, stalls = [], heavy = 0, relinked = 0, waitTimer, hideTimer, saveAt = 0, closed = () => {}
let cues = [], cueAt = -1, native = null, held = null
export const onclose = f => { closed = f }

// ---- what is on the screen ----

const words = h('div.words', { dir: 'auto' }), spin = h('div.spin', { role: 'status', 'aria-label': tr('جارٍ التحميل', 'Loading') }), hint = button('.hint', null, '', () => {}, { hidden: true }), jump = h('div.jump', { hidden: true }), wrong = h('div.wrong', { hidden: true })
const name = h('b.any'), sub = h('span.small.muted')
const playing = button('.play', 'play', null, () => toggle())
const was = h('span', null, '0:00'), all = h('span', null, '0:00'), loaded = h('i.loaded'), done = h('i.played'), knob = h('b')
const seek = h('div.seek', { role: 'slider', tabIndex: 0, 'aria-label': tr('موضع التشغيل', 'Position'), 'aria-valuemin': 0 }, h('i'), loaded, done, knob)
const tools = h('div.tools')
const cast = button('', 'cast', null, () => video.webkitShowPlaybackTargetPicker(), { 'aria-label': 'AirPlay', hidden: true })
const ui = h('div.ui', null,
  h('div.above', null, button('.leave', 'back', null, () => leaveByButton(), { 'aria-label': tr('رجوع', 'Back') }), h('div', null, name, sub), cast),
  h('div.middle', null, button('', 'replay', null, () => by(-10), { 'aria-label': tr('رجوع 10 ثوانٍ', 'Back 10 seconds') }), playing, button('', 'forward', null, () => by(10), { 'aria-label': tr('تقديم 10 ثوانٍ', 'Forward 10 seconds') })),
  h('div.below', null, h('div.time', null, was, seek, all), tools))
box.append(video, words, spin, ui, hint, jump, wrong)

const showing = () => box.classList.contains('show')
function show() { box.classList.add('show'); clearTimeout(hideTimer); hideTimer = setTimeout(() => { if (!video.paused && !held && !box.querySelector('.sheet')) hide() }, 4000) }
function hide() { box.classList.remove('show') }
const neighbour = step => { const i = episodes.findIndex(e => e.id === now?.id); return i < 0 ? null : episodes[i + step] || null }

function paintTools() {
  const family = familyFor(now.root), before = neighbour(-1), after = neighbour(1)
  const tool = (pic, text, act, on, more) => button(on ? '.on' : '', pic, text, act, more)
  tools.replaceChildren(...[
    tool('subtitles', tr('الترجمة', 'Subtitles'), pickWords), tool('tune', tr('الجودة ', 'Quality ') + (height ? label(height) : ''), pickQuality),
    info?.scenes.length > 0 && tool(family ? 'check' : 'family', tr('المشاهدة العائلية', 'Family viewing'), () => { setFamilyFor(now.root, !family); paintTools(); leaveScene() }, family, { 'aria-pressed': String(family) }),
    // Like the timeline above them, these run left to right in every language.
    (before || after) && h('span', { dir: 'ltr' }, before && tool('previous', tr('السابقة', 'Previous'), () => goTo(before)), after && tool('next', tr('التالية', 'Next'), () => goTo(after))),
    tool('full', null, expand, false, { className: 'end', 'aria-label': tr('ملء الشاشة', 'Full screen') }),
  ].filter(Boolean))
}
function paintTime() {
  const len = video.duration || 0, at = held ?? video.currentTime, p = len ? at / len * 100 : 0
  was.textContent = clock(at); all.textContent = clock(len)
  done.style.width = knob.style.left = p + '%'
  const b = video.buffered
  let end = 0; for (let i = 0; i < b.length; i++) if (b.start(i) <= at + 1) end = Math.max(end, b.end(i))
  loaded.style.width = (len ? end / len * 100 : 0) + '%'
  seek.setAttribute('aria-valuemax', Math.floor(len)); seek.setAttribute('aria-valuenow', Math.floor(at)); seek.setAttribute('aria-valuetext', clock(at))
}

// ---- opening ----

let warmed = {}
/** Asks for the links while the film's page is being read, so that a tap finds them there. */
export function warm(id) { if (warmed.id !== id) warmed = { id }; api.streams(id).then(l => { if (warmed.id === id) warmed.files = l }).catch(() => {}); api.details(id).catch(() => {}) }

/** Must run inside the tap itself: that is what allows sound. */
export { begin as start }
function begin(v, list, from) {
  episodes = list; wanted = 0; heavy = 0
  if (!isOpen) {
    isOpen = true; box.hidden = false
    history.pushState({ deep: (history.state?.deep || 0) + 1, player: true }, '', location.hash)
    // Where a page can't take the whole screen, the film is laid along the phone instead.
    if (phone && document.fullscreenEnabled) takeScreen()
    else if (phone && standalone && innerHeight > innerWidth) box.classList.add('turned')
    size()
  }
  open(v, from)
}

async function open(v, from) {
  const mine = ++turn
  now = v; info = null; files = []; start = last = from; begun = shown = false; stalls = []; relinked = 0; cues = []; cueAt = -1; words.replaceChildren(); hint.hidden = wrong.hidden = true
  if (native) { native.remove(); native = null }
  name.textContent = api.title(v); sub.textContent = v.series && v.episode ? tr(`الموسم ${v.season}، الحلقة ${v.episode}`, `Season ${v.season}, episode ${v.episode}`) : ''
  busy(true); height = 0; paintTools(); show()
  video.pause()
  const ready = warmed.id === v.id && warmed.files
  if (ready?.length) { files = ready; load(from) } else { video.removeAttribute('src'); video.load() }
  try {
    const [d, l] = await Promise.all([api.details(v.id), ready || api.streams(v.id)])
    if (mine !== turn) return
    info = d
    if (!files.length) { files = l; if (!l.length) throw Object.assign(new Error(), { said: tr('لا يتوفر ملف فيديو لهذا العنوان على سينمانا حالياً.', 'Cinemana has no playable file for this title.') }); load(from) }
    paintTools(); loadWords(mine)
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: api.title(v), artist: sub.textContent || 'Cinemana', artwork: v.poster ? [{ src: v.poster }] : [] })
  } catch (e) { if (mine === turn) fail(e.said || explain(e)) }
}

/** What was chosen, or for automatic what a phone's screen can show; never above what this connection has just failed at. */
function choose() {
  const limit = wanted || prefs.height || Math.min(1080, heavy || 1080)
  return (files.filter(f => f.height <= limit).at(-1) || files[0]).height
}
function load(at) {
  height = files.some(f => f.height === height) ? height : choose()
  start = last = at; begun = shown = false; lastSeek = Date.now()
  busy(true); paintTools()
  video.src = files.find(f => f.height === height).url
  video.load()
  play()
}
const play = () => video.play().catch(e => { if (e.name === 'NotAllowedError') { busy(false); show() } })
const toggle = () => { video.paused ? play() : video.pause(); show() }
const busy = on => { spin.hidden = !on; box.classList.toggle('busy', on) }
function fail(text) { busy(false); hide(); wrong.hidden = false; wrong.replaceChildren(h('p', null, text), h('div.actions', null, button('.pill.primary', null, tr('حاول مرة أخرى', 'Try again'), () => open(now, last)), button('.pill', null, tr('رجوع', 'Back'), leaveByButton))) }
function goTo(v) { if (v) { save(); open(v, resumeAt(v.id)) } }

function jumpTo(at) { if (!video.duration) return; lastSeek = Date.now(); video.currentTime = Math.max(0, Math.min(at, video.duration - 2)); paintTime() }
let jumped = 0, jumpTimer
function by(sec, side) {
  jumpTo(video.currentTime + sec)
  jumped = Math.sign(jumped) === Math.sign(sec) ? jumped + sec : sec
  if (side) { jump.textContent = (jumped > 0 ? '+' : '−') + Math.abs(jumped); jump.style.left = sec > 0 ? '78%' : '22%'; jump.hidden = false }
  clearTimeout(jumpTimer); jumpTimer = setTimeout(() => { jump.hidden = true; jumped = 0 }, 700)
  if (showing()) show()
}

function save() {
  if (!begun || !video.readyState || !(video.duration > 0)) return
  note(now, video.currentTime, video.duration); saveAt = Date.now()
}

/** Closes the player when the page before it is returned to. */
export function leave() {
  if (!isOpen) return
  save(); isOpen = false; turn++
  clearTimeout(waitTimer); clearTimeout(hideTimer)
  video.pause(); video.removeAttribute('src'); video.load()
  if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen()
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  box.classList.remove('turned', 'fill', 'show', 'hinting'); box.hidden = true
  box.querySelectorAll('.sheet').forEach(s => s.remove())
  closed()
}
const leaveByButton = () => history.back()

// ---- full screen ----

const takeScreen = () => box.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape')).catch(() => {})
function expand() {
  if (document.fullscreenElement) document.exitFullscreen()
  else if (document.fullscreenEnabled) takeScreen()
  else if (standalone && phone) { if (innerHeight > innerWidth) box.classList.toggle('turned'); else box.classList.toggle('fill') } // Already across: fill the edges, or show the whole picture.
  else if (video.webkitEnterFullscreen && video.readyState) video.webkitEnterFullscreen() // A tab on an iPhone: only its own player gets the whole screen.
  size(); show()
}
/** The words follow the height of the picture, as on the TV. */
function size() {
  const w = box.clientWidth, t = box.clientHeight, picture = Math.min(t, w / (video.videoWidth / video.videoHeight || 16 / 9))
  box.style.setProperty('--words', Math.max(15, picture * [0.047, 0.06, 0.078][prefs.size]).toFixed(1))
}
addEventListener('resize', () => { if (innerWidth > innerHeight) box.classList.remove('turned'); if (isOpen) size() })
video.addEventListener('webkitbeginfullscreen', () => { if (native) native.track.mode = 'showing' })
video.addEventListener('webkitendfullscreen', () => { if (native) native.track.mode = 'disabled'; show() })
if ('WebKitPlaybackTargetAvailabilityEvent' in window) video.addEventListener('webkitplaybacktargetavailabilitychanged', e => { cast.hidden = e.availability !== 'available' })

// ---- subtitles: drawn here in the app's own type, and handed to the phone's player for when that is in charge ----

const seconds = t => t.replace(',', '.').split(':').reduce((n, x) => n * 60 + parseFloat(x), 0)
export function readWords(text) {
  return text.replace(/\r/g, '').split(/\n\s*\n/).map(block => {
    const lines = block.split('\n'), i = lines.findIndex(l => l.includes('-->'))
    if (i < 0) return null
    const [from, to] = lines[i].split('-->').map(x => seconds(x.trim().split(/\s/)[0]))
    const said = lines.slice(i + 1).join('\n').replace(/<[^>]*>|\{\\[^}]*\}/g, '').replace(/&lrm;|&rlm;/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()
    return to > from && said ? { from, to, said } : null
  }).filter(Boolean).sort((a, b) => a.from - b.from)
}
const stamp = t => new Date(t * 1000).toISOString().slice(11, 23)
async function loadWords(mine = turn) {
  cues = []; cueAt = -1; words.replaceChildren()
  if (native) { URL.revokeObjectURL(native.src); native.remove(); native = null }
  const file = info?.subs[prefs.sub]
  if (!file) return
  const lang = prefs.sub, text = await fetch(file).then(r => r.ok ? r.text() : '').catch(() => '')
  if (mine !== turn || lang !== prefs.sub) return
  cues = readWords(text)
  native = h('track', { kind: 'subtitles', srclang: lang, label: lang === 'ar' ? 'العربية' : 'English', src: URL.createObjectURL(new Blob(['WEBVTT\n\n' + cues.map(c => `${stamp(c.from)} --> ${stamp(c.to)}\n${c.said.replace(/&/g, '&amp;').replace(/</g, '&lt;')}\n`).join('\n')], { type: 'text/vtt' })) })
  video.append(native)
  native.track.mode = video.webkitDisplayingFullscreen ? 'showing' : 'disabled'
}
function paintWords() {
  const t = video.currentTime
  const i = cues.findIndex(c => t >= c.from && t < c.to)
  if (i === cueAt) return
  cueAt = i
  words.replaceChildren(...(i < 0 ? [] : cues.filter(c => t >= c.from && t < c.to).flatMap(c => c.said.split('\n')).map(l => h('span', null, l))))
}

// ---- choices ----

function pick(heading, options) {
  const s = sheet(box, heading, ...options.map(([text, on, act]) => button('.pill' + (on ? '.on' : ''), on ? 'check' : null, text, () => { s.remove(); act(); paintTools(); show() }, { 'aria-pressed': String(on) })))
}
const pickQuality = () => pick(tr('الجودة', 'Quality'), [...files].reverse().map(f => [label(f.height), f.height === height, () => { const at = begun ? video.currentTime : start; wanted = height = f.height; load(at) }]))
const pickWords = () => pick(tr('الترجمة', 'Subtitles'), [
  ...Object.keys(info?.subs || {}).filter(l => l === 'ar' || l === 'en').map(l => [l === 'ar' ? 'العربية' : 'English', prefs.sub === l, () => { setPref('sub', l); loadWords() }]),
  [tr('بدون ترجمة', 'No subtitles'), !prefs.sub, () => { setPref('sub', ''); loadWords() }],
  ...[tr('خط صغير', 'Small text'), tr('خط متوسط', 'Medium text'), tr('خط كبير', 'Large text')].map((t, i) => [t, prefs.size === i, () => { setPref('size', i); size() }])])

// ---- while it plays ----

/** Jumps over a scene Cinemana marked, when family viewing is on. */
function leaveScene() {
  if (!info?.scenes.length || !begun || !familyFor(now.root)) return
  const t = video.currentTime, s = info.scenes.find(([a, b]) => t >= a - 0.25 && t < b)
  if (s) { lastSeek = Date.now(); video.currentTime = Math.min(s[1] + 0.05, video.duration || s[1]) }
}
function paintHint() {
  const t = video.currentTime, [a, b] = info?.intro || [0, 0], left = video.duration - t, after = neighbour(1)
  let act = null, text = ''
  if (begun && b - a > 5 && t >= a && t < b - 2) { text = tr('تخطي المقدمة', 'Skip the intro'); act = () => jumpTo(b) }
  else if (begun && after && left <= 25) { text = tr(`الحلقة التالية بعد ${Math.max(0, Math.floor(left))}`, `Next episode in ${Math.max(0, Math.floor(left))}`); act = () => goTo(after) }
  hint.hidden = !act; box.classList.toggle('hinting', !!act)
  if (act) { if (hint.textContent !== text) hint.textContent = text; hint.onclick = act }
  if (after && left < 120 && warmed.id !== after.id) warm(after.id)
}
setInterval(() => {
  if (!isOpen || !now) return
  if (begun && video.readyState) last = video.currentTime
  paintWords(); leaveScene(); paintHint()
  if (showing()) paintTime()
  if (begun && !video.paused && Date.now() - saveAt > 10000) save()
}, 100)

/** The connection can't keep up. A quality someone chose stays; automatic goes on lighter. */
function tooHeavy() {
  const lower = files.filter(f => f.height < height).at(-1)
  if (wanted || prefs.height || !lower) return
  const at = video.currentTime
  stalls = []; heavy = height = lower.height; load(at)
}
video.addEventListener('loadedmetadata', () => {
  // The start is set here, not before: a phone ignores it while it knows nothing of the file.
  if (start > 0 && start < video.duration - 5) video.currentTime = start
  for (const t of video.textTracks) if (t !== native?.track) t.mode = 'disabled'
  begun = true; lastSeek = Date.now(); size(); paintTime()
})
video.addEventListener('playing', () => { clearTimeout(waitTimer); shown = true; busy(false); show(); save() })
video.addEventListener('canplay', () => { if (video.paused) busy(false) })
video.addEventListener('waiting', () => {
  const at = Date.now()
  clearTimeout(waitTimer); waitTimer = setTimeout(() => busy(true), 300)
  if (!shown || at - lastSeek < 8000) return
  stalls = [...stalls.filter(t => at - t < 90000), at]
  if (stalls.length >= 2) tooHeavy()
  else { const here = video.currentTime; setTimeout(() => { if (isOpen && !video.paused && video.currentTime === here && video.readyState < 3) tooHeavy() }, 4000) }
})
video.addEventListener('timeupdate', () => { if (!video.paused && video.readyState > 2) { clearTimeout(waitTimer); busy(false) } })
const paintPlay = () => { playing.replaceChildren(icon(video.paused ? 'play' : 'pause')); playing.setAttribute('aria-label', video.paused ? tr('تشغيل', 'Play') : tr('إيقاف مؤقت', 'Pause')) }
video.addEventListener('play', paintPlay); video.addEventListener('pause', () => { paintPlay(); if (isOpen) { save(); show() } }); paintPlay()
video.addEventListener('ended', () => { save(); const after = neighbour(1); after ? goTo(after) : leaveByButton() })
video.addEventListener('error', async () => {
  if (!isOpen || !video.getAttribute('src')) return
  const at = last, mine = turn
  // The signed link may have expired: ask for a new one and go on from the same second. After a long pause that happens again.
  if (Date.now() - relinked < 60000) { fail(tr('توقف الفيديو وتعذر إكماله.', "Playback stopped and couldn't continue.")); return }
  relinked = Date.now(); busy(true)
  try { const l = await api.freshStreams(now.id); if (mine === turn) { files = l; load(at) } } catch (e) { if (mine === turn) fail(explain(e)) }
})
addEventListener('pagehide', save)
document.addEventListener('visibilitychange', () => { if (document.hidden && isOpen) save() })
if ('mediaSession' in navigator) for (const [k, f] of Object.entries({ play, pause: () => video.pause(), seekbackward: () => by(-10), seekforward: () => by(10), nexttrack: () => goTo(neighbour(1)), previoustrack: () => goTo(neighbour(-1)) })) try { navigator.mediaSession.setActionHandler(k, f) } catch { /* Not known to this browser. */ }

// ---- fingers ----

/** Where along an element a finger is, from 0 to 1. A turned player lies on its side, so there it is measured downwards. */
function along(el, e) {
  const r = el.getBoundingClientRect(), p = box.classList.contains('turned') ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width
  return Math.max(0, Math.min(1, p))
}
seek.addEventListener('pointerdown', e => { if (!video.duration) return; seek.setPointerCapture(e.pointerId); seek.classList.add('held'); held = along(seek, e) * video.duration; paintTime(); show() })
seek.addEventListener('pointermove', e => { if (held == null) return; held = along(seek, e) * video.duration; paintTime() })
const drop = keep => () => { if (held == null) return; const at = held; held = null; seek.classList.remove('held'); if (keep) jumpTo(at); show() }
seek.addEventListener('pointerup', drop(true)); seek.addEventListener('pointercancel', drop(false))
seek.addEventListener('keydown', e => { const d = { ArrowRight: 10, ArrowLeft: -10 }[e.key]; if (d) { e.preventDefault(); by(d) } })

let tapped = 0, tapTimer
box.addEventListener('click', e => {
  if (e.target.closest('button, .seek, .sheet, .wrong')) { if (showing() && !e.target.closest('.sheet')) show(); return }
  const p = along(box, e), side = p < 0.35 ? -10 : p > 0.65 ? 10 : 0, at = Date.now()
  if (side && at - tapped < 320) { clearTimeout(tapTimer); tapped = at; by(side, true); return }
  tapped = at
  clearTimeout(tapTimer); tapTimer = setTimeout(() => showing() ? hide() : show(), side ? 230 : 0)
})
addEventListener('keydown', e => {
  if (!isOpen || e.target === seek) return
  const act = { ' ': toggle, ArrowRight: () => by(10, true), ArrowLeft: () => by(-10, true), Escape: leaveByButton }[e.key]
  if (act) { e.preventDefault(); act() }
})
