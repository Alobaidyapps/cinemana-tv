// Settings, watch history and the saved list. All of it stays on this phone.
const read = (key, otherwise) => { try { return JSON.parse(localStorage.getItem(key)) ?? otherwise } catch { return otherwise } }
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* Full or private: the app works on without remembering. */ } }

/** height 0 means automatic; sub is "ar", "en" or "" for off; size is 0 to 2. */
export const prefs = { lang: 'ar', height: 0, sub: 'ar', size: 1, family: false, hint: true, ...read('prefs', {}) }
export const setPref = (key, value) => { prefs[key] = value; write('prefs', prefs) }
export const tr = (ar, en) => prefs.lang === 'ar' ? ar : en

const slim = v => ({ id: v.id, ar: v.ar, en: v.en, series: v.series, season: v.season, episode: v.episode, poster: v.poster, large: v.large, root: v.root, year: v.year, stars: v.stars, sec: v.sec, cover: '', arStory: '', enStory: '', arGenres: v.arGenres || [], enGenres: v.enGenres || [] })

let seen = read('seen', {})
export const watched = id => seen[id]
export const recent = () => Object.values(seen).sort((a, b) => b.at - a.at)
export function note(v, pos, len) {
  // Opening a finished film for a moment doesn't make it unfinished.
  const done = len > 0 && pos > len * 0.95 || !!seen[v.id]?.done && pos < 60
  seen[v.id] = { v: slim(v), pos: Math.floor(pos), len: Math.floor(len), at: Date.now(), done }
  const all = recent()
  if (all.length > 500) seen = Object.fromEntries(all.slice(0, 500).map(x => [x.v.id, x]))
  write('seen', seen)
}
export const clearSeen = () => { seen = {}; write('seen', seen) }
export const part = id => { const x = seen[id]; return !x ? 0 : x.done ? 1 : x.len ? Math.min(1, x.pos / x.len) : 0 }
/** Where to go on, or 0 when it was barely begun or is finished. */
export const resumeAt = id => { const x = seen[id]; return x && !x.done && x.pos > 30 ? x.pos : 0 }
/** One entry for each film or series that was begun and not finished. */
export function going() {
  const roots = new Set()
  return recent().filter(x => { if (roots.has(x.v.root)) return false; roots.add(x.v.root); return !x.done && x.pos > 30 }).slice(0, 20)
}

let later = read('later', [])
export const saved = () => later
export const isSaved = id => later.some(v => v.id === id)
export const toggleSaved = v => { later = isSaved(v.id) ? later.filter(x => x.id !== v.id) : [slim(v), ...later]; write('later', later) }

let own = read('family', {})
export const familyFor = root => own[root] ?? prefs.family
export const setFamilyFor = (root, on) => { own[root] = on; write('family', own) }
/** Changing the general choice applies to every title again. */
export const setFamily = on => { own = {}; write('family', own); setPref('family', on) }
