// Everything that knows about the Cinemana service lives in this file, so a server change is fixed here only.
import { tr, prefs } from './store.js'
import { translated } from './names.js'

const HOSTS = ['shabakaty.com', 'shabakaty.cc']
let host = HOSTS[0]

export class HttpError extends Error { constructor(code) { super('HTTP ' + code); this.code = code } }

/** Tries the current domain, then the other one if the network (not the server's answer) failed. */
async function call(path, init = {}) {
  let last
  for (const h of [host, ...HOSTS.filter(x => x !== host)]) {
    let r, text
    try {
      r = await fetch(`https://cinemana.${h}/api/android/${path}`, { ...init, signal: AbortSignal.timeout(20000) })
      text = await r.text()
    } catch (e) { last = e; continue }
    if (!r.ok) throw new HttpError(r.status)
    host = h
    return text
  }
  throw last
}

const list = v => Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v).find(Array.isArray) || [] : []
const s = v => v == null ? '' : String(v).trim()
const image = v => { v = s(v); return v.startsWith('http') ? v : v.startsWith('vascin') ? `https://cnth2.${host}/${v}` : '' }

export function video(o) {
  const cats = list(o.categories), full = image(o.imgObjUrl)
  const cover = full.includes('cover') ? full : ''
  const poster = image(o.imgMediumThumbObjUrl) || full
  return {
    id: s(o.nb), ar: s(o.ar_title), en: s(o.en_title), stars: s(o.stars) === '0' ? '' : s(o.stars), year: s(o.year), series: s(o.kind) === '2',
    season: parseInt(o.season) || 0, episode: parseInt(o.episodeNummer) || 0, poster, large: (cover ? '' : full) || poster, cover,
    arStory: s(o.ar_content), enStory: s(o.en_content), sec: Math.floor(parseFloat(o.duration)) || 0,
    arGenres: cats.map(c => s(c.ar_title)).filter(Boolean), enGenres: cats.map(c => s(c.en_title)).filter(Boolean),
    root: s(o.rootSeries) && s(o.rootSeries) !== '0' ? s(o.rootSeries) : s(o.nb),
  }
}
const videos = text => list(JSON.parse(text)).map(video).filter(v => v.id)

export const title = v => tr(v.ar || v.en, v.en || v.ar)
export const story = v => tr(v.arStory || v.enStory, v.enStory || v.arStory)
export const genres = v => tr(v.arGenres, v.enGenres)

export const banner = async () => videos(await call('banner/level/0'))
export async function groups() {
  return list(JSON.parse(await call(`videoGroups/lang/${prefs.lang}/level/0`))).map(g => ({ id: s(g.groupsID), title: s(g.title), items: list(g.content).map(video).filter(v => v.id) })).filter(g => g.items.length)
}
export const groupPage = async (id, page) => videos(await call(`videoListPagination/groupID/${id}/level/0/itemsPerPage/12/page/${page}`))
export const latest = async (series, page) => videos(await call(`latest${series ? 'Series' : 'Movies'}/level/0/itemsPerPage/24/page/${page}/`))
export const byCategory = async (id, series, page) => videos(await call(`videosByCategory?categoryID=${id}&orderby=r_desc&videoKind=${series ? 2 : 1}&offset=${page * 30}&level=0`))
export const categories = async () => list(JSON.parse(await call(`mainCategories?lang=${prefs.lang}`))).map(c => ({ id: s(c.nb), title: s(c.title) }))
export const related = async v => videos(await call(`relatedVideos/id/${v.id}/kind/${v.series ? 2 : 1}/level/0`))
export const episodes = async id => videos(await call(`videoSeason/id/${id}`)).sort((a, b) => a.season - b.season || a.episode - b.episode)

/** The parts Cinemana leaves out in family viewing, in seconds, in order and without overlaps. */
function scenes(marks) {
  const from = marks?.start, to = marks?.end, out = []
  if (!Array.isArray(from) || !Array.isArray(to)) return out
  from.map((a, i) => [parseFloat(a), parseFloat(to[i])]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]).forEach(r => {
    const last = out[out.length - 1]
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]); else out.push(r)
  })
  return out
}

function kept(ms, load) {
  const cache = new Map()
  return id => {
    const old = cache.get(id)
    if (old && Date.now() - old.at < ms) return old.value
    if (cache.size > 100) cache.clear()
    const value = load(id)
    cache.set(id, { at: Date.now(), value })
    value.catch(() => cache.delete(id))
    return value
  }
}

export const details = kept(600000, async id => {
  const text = await call(`allVideoInfo/id/${id}`)
  let o
  if (text.trim()) o = JSON.parse(text)
  else { // For some episodes the server's full answer is empty, though the video is there. The same facts are then collected one by one.
    const part = path => call(path).then(JSON.parse).catch(() => null)
    const [found, words, marks] = await Promise.all([
      call('getVideosByIds', { method: 'POST', body: new URLSearchParams({ ids: `[${id}]` }) }).then(t => list(JSON.parse(t))[0]),
      part(`translationFiles/id/${id}`), part(`skippingDurations/id/${id}`)])
    if (!found) throw new Error('no such title')
    o = { ...found, translations: words?.translations, skippingDurations: marks }
  }
  const subs = {}
  for (const t of list(o.translations)) {
    const kind = s(t.extention), file = s(t.file), lang = s(t.type)
    if (file.startsWith('http') && (kind === 'vtt' || kind === 'srt' && !subs[lang])) subs[lang] = file
  }
  const intro = list(o.introSkipping)[0]
  return {
    video: video(o), subs, intro: [parseFloat(intro?.start) || 0, parseFloat(intro?.end) || 0], scenes: scenes(o.skippingDurations),
    actors: list(o.actorsInfo).map(a => s(a.name)).filter(n => n && n !== 'nostaff'),
  }
})

/** Signed links that expire, so they are only kept for a few minutes. */
const links = async id => list(JSON.parse(await call(`transcoddedFiles/id/${id}`)))
  .map(x => ({ height: parseInt(s(x.resolution).replace(/\D/g, '')) || 0, url: s(x.videoUrl) })).filter(x => x.height && x.url.startsWith('http')).sort((a, b) => a.height - b.height)
export const streams = kept(240000, links)
export const freshStreams = links

// ---- search: finds a title the way people say it ----

const norm = t => t.toLowerCase().replace(/[\u064B-\u0652\u0640'’`]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const known = new Map(Object.entries(translated).map(([a, e]) => [norm(a), e]))
const isArabic = t => /[\u0600-\u06FF]/.test(t)
function near(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const up = [i]
    for (let j = 1; j <= b.length; j++) up[j] = Math.min(up[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = up
  }
  return 1 - row[b.length] / Math.max(a.length, b.length)
}
function alike(said, name) {
  const a = norm(said).replace(/^the /, ''), b = norm(name).replace(/^the /, '')
  if (!a || !b) return 0
  if (a === b) return 1
  const y = b.split(' '), within = a.split(' ').every(w => y.includes(w)) ? 0.7 + 0.25 * a.length / Math.max(a.length, b.length) : 0
  return Math.max(within, 0.95 * near(a.replace(/ /g, ''), b.replace(/ /g, '')))
}
const best = (said, v) => Math.max(alike(said, v.ar), alike(said, v.en))

/** The consonants as they sound, the same for "بريكنج باد" and "Breaking Bad". */
const SOUNDS = [['b', 'bpبپ'], ['f', 'fvفڤ'], ['k', 'gjkcqجغقكخگ'], ['s', 'szسزصثذظ'], ['t', 'dtدتطض'], ['x', 'xشچ'], ['l', 'lل'], ['m', 'mم'], ['n', 'nن'], ['r', 'rر']]
const SOUND = new Map(SOUNDS.flatMap(([k, l]) => [...l].map(c => [c, k])))
function sound(t) {
  t = norm(t).replace(/تش/g, 'ش').replace(/sch|sh|ch/g, 'x').replace(/ph/g, 'f').replace(/th/g, 's').replace(/gh|ck/g, 'k').replace(/c(?=[eiy])/g, 's')
  let out = ''
  for (const c of t) { const k = SOUND.get(c) || (/\d/.test(c) ? c : ''); if (k && out[out.length - 1] !== k) out += k }
  return out
}
let shapes
async function english(said) {
  if (!isArabic(said)) return null
  if (known.has(norm(said))) return known.get(norm(said))
  const a = sound(said)
  if (a.length < 4) return null
  shapes ||= (await top()).items.map(x => s(x.o.en_title)).filter(t => t && !isArabic(t)).flatMap(t => [t, t.split(':')[0].trim()]).filter((t, i, l) => t.length > 3 && l.indexOf(t) === i).map(t => [t, sound(t.replace(/^The /, ''))])
  let found = null, score = 0.8
  for (const [t, b] of shapes) { if (b.length * 5 < a.length * 4 || a.length * 5 < b.length * 4) continue; const n = near(a, b); if (n >= score) { score = n; found = t } }
  return found
}

const look = async (text, series) => videos(await call(`AdvancedSearch?level=0&videoTitle=${encodeURIComponent(text)}&staffTitle=${encodeURIComponent(text)}&page=0&type=${series ? 'series' : 'movies'}`))
/** Cinemana's own search, with the English name tried as well when an Arabic one was given. */
export async function find(text, series) {
  const other = english(text).catch(() => null).then(async e => e ? (await look(e, series).catch(() => [])).filter(v => best(e, v) >= 0.6) : [])
  const own = await look(text, series), more = await other
  const seen = new Set()
  return [...own.filter(v => best(text, v) >= 0.8), ...more, ...own].filter(v => !seen.has(v.id) && seen.add(v.id))
}

// ---- the best, by IMDb's ratings: the list that comes with the TV app ----

let topData
const top = () => topData ||= fetch('top.json').then(r => { if (!r.ok) throw new HttpError(r.status); return r.json() }).catch(e => { topData = null; throw e })
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate() }
/** period: "month", "year" or "all". Few votes pull a title towards the average, as in IMDb's Top 250. */
export async function best100(series, period) {
  const { items } = await top()
  const [few, m, c, from] = { month: [100, 300, 6, daysAgo(30)], year: [1000, 2000, 6.5, daysAgo(365)], all: [25000, 25000, 7, 0] }[period]
  const weight = x => (x.v * x.r / 10 + m * c) / (x.v + m)
  return items.filter(x => (s(x.o.kind) === '2') === series && x.v >= few && (period === 'all' ? x.a : (x.d || 0) >= from))
    .sort((a, b) => weight(b) - weight(a)).slice(0, 100).map((x, i) => ({ rank: i + 1, rating: (x.r / 10).toFixed(1), votes: x.v, video: video(x.o) }))
}
