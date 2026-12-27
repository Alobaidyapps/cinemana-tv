import * as api from './api.js'
import { tr, prefs, setPref, setFamily, familyFor, setFamilyFor, watched, recent, clearSeen, part, resumeAt, going, saved, isSaved, toggleSaved } from './store.js'
import { h, icon, button, bar, picture, poster, meta, clock, duration, explain, message, waiting, endless, sheet } from './ui.js'
import * as player from './player.js'

const { title, story } = api
document.documentElement.lang = prefs.lang
document.documentElement.dir = tr('rtl', 'ltr')

const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches
const apple = /iPhone|iPod|iPad/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
const open = v => go('title/' + v.id)

// ---- pages: each stays as it was left, so going back returns to the same place ----

const TABS = { home: [tr('الرئيسية', 'Home'), 'home', homePage], best: [tr('الأفضل', 'Top 100'), 'trophy', bestPage], browse: [tr('الأقسام', 'Browse'), 'movie', browsePage], search: [tr('بحث', 'Search'), 'search', searchPage], me: [tr('مكتبتي', 'My library'), 'person', mePage] }
const holder = document.getElementById('pages'), tabs = document.getElementById('tabs')
const pages = new Map()
let current = null, tab = 'home'

const route = () => { const r = decodeURIComponent(location.hash.slice(2)); return r in TABS || /^title\/\d+$/.test(r) ? r : 'home' }
function go(r) {
  if (r === route()) { current?.el.scrollTo({ top: 0, behavior: 'smooth' }); return }
  const swap = r in TABS && route() in TABS
  history[swap ? 'replaceState' : 'pushState'](swap ? history.state : { deep: (history.state?.deep || 0) + 1 }, '', '#/' + r)
  show()
}
const back = () => { if (history.state?.deep) history.back(); else { history.replaceState(null, '', '#/' + tab); show() } }

function show() {
  const r = route()
  if (current?.r === r) { current.el.refresh?.(); return }
  if (current) { current.top = current.el.scrollTop; current.el.hidden = true }
  let page = pages.get(r)
  if (!page) {
    page = { r, top: 0, el: h('section.page') }
    pages.set(r, page); holder.append(page.el)
    r in TABS ? TABS[r][2](page.el) : titlePage(page.el, r.slice(6))
    const old = [...pages.keys()].filter(k => !(k in TABS))
    if (old.length > 12) { pages.get(old[0]).el.remove(); pages.delete(old[0]) }
  } else { page.el.hidden = false; page.el.scrollTop = page.top; page.el.refresh?.() }
  current = page
  if (r in TABS) tab = r
  for (const b of tabs.children) b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')
}

function posterRow(name, items, more) {
  const line = h('div.scroll', null, ...items.map(v => poster(v, open)))
  const known = new Set(items.map(v => v.id))
  let page = 1
  const el = h('section.row', null, h('h2.any', null, name), line)
  if (more) queueMicrotask(() => endless(line, async mark => {
    const fresh = (await more(page++)).filter(v => !known.has(v.id) && known.add(v.id))
    fresh.forEach(v => mark.before(poster(v, open)))
    return fresh.length > 0
  }, true))
  return el
}

// ---- home ----

function homePage(el) {
  const top = h('div'), mine = h('div'), rows = h('div')
  el.append(top, mine, rows)
  let loaded = 0
  const load = async () => {
    try {
      const [picks, groups] = await Promise.all([api.banner().catch(() => []), api.groups()])
      loaded = Date.now()
      top.replaceChildren(...(picks.length ? hero(picks) : [h('div.head', null, h('h1', null, 'Cinemana'))]))
      rows.replaceChildren(...groups.map(g => posterRow(g.title, g.items, g.id && (p => api.groupPage(g.id, p)))))
    } catch (e) { if (!loaded) { top.replaceChildren(); rows.replaceChildren(message(explain(e), () => { rows.replaceChildren(waiting()); load() })) } }
  }
  el.refresh = () => {
    const list = going()
    mine.replaceChildren(...[ticket(), list.length && posterRow(tr('متابعة المشاهدة', 'Continue watching'), list.map(x => x.v))].filter(Boolean))
    // New films and changed titles appear by themselves.
    if (loaded && Date.now() - loaded > 600000 && el.scrollTop < 50) load()
  }
  top.append(h('div', { style: 'height:var(--top)' }), waiting())
  el.refresh(); load()
}

function hero(picks) {
  const slides = picks.map((v, i) => h('article.slide', null,
    h('div.art', null, picture(v.cover || v.large, i === 0)),
    h('h1.any.clamp', null, title(v)), meta(v), h('p.any.clamp', null, story(v)),
    h('div.actions', null, button('.pill.primary', 'play', tr('مشاهدة', 'Watch'), () => open(v)), saveButton(v))))
  const line = h('div.hero', { 'aria-label': tr('مختارات اليوم', "Today's picks") }, ...slides), dots = h('div.dots', { 'aria-hidden': 'true' }, ...picks.map((_, i) => h('i', { className: i ? '' : 'on' })))
  const eye = new IntersectionObserver(l => l.forEach(e => { if (e.isIntersecting) [...dots.children].forEach((d, i) => d.classList.toggle('on', slides[i] === e.target)) }), { root: line, threshold: 0.6 })
  slides.forEach(x => eye.observe(x))
  return [line, dots]
}

function saveButton(v) {
  const b = button('.pill', null, null, () => { toggleSaved(v); paint() })
  const paint = () => { const on = isSaved(v.id); b.replaceChildren(icon(on ? 'check' : 'add'), tr('مشاهدة لاحقاً', 'Watch later')); b.setAttribute('aria-pressed', on); b.classList.toggle('on', on) }
  paint()
  return b
}

/** How to put the app on the home screen. Only where that is possible and not yet done. */
function ticket(always) {
  if (standalone || !apple || !always && !prefs.hint) return null
  const el = h('aside.ticket', null, h('div', null, h('b', null, tr('ضعها على شاشة هاتفك', 'Put it on your home screen')),
    h('p', null, tr('في Safari اضغط زر المشاركة ', 'In Safari press Share '), icon('share'), tr('، ثم «إضافة إلى الشاشة الرئيسية». تفتح بعدها بملء الشاشة.', ', then “Add to Home Screen”. It then opens full screen.'))),
    !always && button('', 'close', null, () => { setPref('hint', false); el.remove() }, { 'aria-label': tr('إخفاء', 'Hide') }))
  return el
}

// ---- the best ----

function bestPage(el) {
  let series = false, period = 'all'
  el.classList.add('best')
  const glow = h('div.ambience'), body = h('div')
  const segments = (options, now, pick) => { const s = h('div.segments', null, ...options.map(([v, name]) => button(v === now ? '.on' : '', null, name, e => { [...s.children].forEach(b => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-pressed', b === e.currentTarget) }); pick(v) }, { 'aria-pressed': String(v === now) }))); return s }
  el.append(glow, h('div', { style: 'position:relative' }, h('div.head', null, icon('trophy'), h('h1', null, tr('الأفضل', 'The best'))),
    h('div.picks', null, segments([[false, tr('أفلام', 'Films')], [true, tr('مسلسلات', 'Series')]], false, v => { series = v; load() }), segments([['month', tr('الشهر', 'Month')], ['year', tr('السنة', 'Year')], ['all', tr('كل الأوقات', 'All time')]], 'all', v => { period = v; load() })), body))
  const votes = n => n >= 1e6 ? tr(`${(n / 1e6).toFixed(1)} مليون صوت`, `${(n / 1e6).toFixed(1)}M votes`) : tr(`${Math.floor(n / 1000)} ألف صوت`, `${Math.floor(n / 1000)}K votes`)
  const load = async () => {
    const mine = [series, period].join()
    let list
    try { list = await api.best100(series, period) } catch (e) { body.replaceChildren(message(explain(e), load)); return }
    if (mine !== [series, period].join()) return
    if (!list.length) { glow.replaceChildren(); body.replaceChildren(message(tr('لا توجد أعمال كافية في هذه الفترة بعد.', 'Not enough titles in this period yet.'))); return }
    const [one] = list
    glow.replaceChildren(picture(one.video.poster, true))
    body.replaceChildren(
      h('div.podium', null, ...[[1, 'second'], [0, 'first'], [2, 'third']].filter(([i]) => list[i]).map(([i, c]) => h('div.' + c, null, h('div', { dir: tr('rtl', 'ltr') }, poster(list[i].video, open)), h('div.step', null, String(i + 1))))),
      h('div.winner', null, h('h2', { dir: 'auto' }, title(one.video)), h('p', { dir: 'ltr' }, h('em', null, 'IMDb'), h('strong', null, one.rating), h('span.small.muted', { dir: 'auto' }, votes(one.votes)))),
      h('div.grid', { style: 'margin-top:16px' }, ...list.slice(3).map(x => { const p = poster(x.video, open); return h('div.place', null, p, h('p', null, h('strong', null, String(x.rank)), h('span', null, h('bdi', null, title(x.video)), 'IMDb ' + x.rating))) })),
      h('p.small.muted', { style: 'padding:12px var(--edge)' }, tr('الشهر والسنة: ما أُضيف إلى سينمانا من الإصدارات الجديدة. الترتيب حسب تقييمات IMDb.', 'Month and year: new releases added to Cinemana. Ranked by IMDb ratings.'), h('br'), h('bdi', null, 'Information courtesy of IMDb (https://www.imdb.com). Used with permission.')))
  }
  load()
}

// ---- films and series by category ----

function browsePage(el) {
  let series = false, category = ''
  const kinds = h('div.scroll', { style: 'padding-top:0' }), cats = h('div.scroll'), body = h('div')
  const pills = (into, options, now, pick) => into.replaceChildren(...options.map(([v, name]) => button('.pill' + (v === now ? '.on' : ''), null, name, e => { [...into.children].forEach(b => b.classList.toggle('on', b === e.currentTarget)); pick(v) })))
  el.append(h('div.head', null, h('h1', null, tr('الأقسام', 'Browse'))), kinds, cats, body)
  const load = async () => {
    const mine = {}, grid = h('div.grid'), known = new Set()
    let page = 0; load.mine = mine
    const more = async mark => {
      const fresh = (await (category ? api.byCategory(category, series, page) : api.latest(series, page))).filter(v => !known.has(v.id) && known.add(v.id))
      page++
      fresh.forEach(v => mark ? mark.before(poster(v, open)) : grid.append(poster(v, open)))
      return fresh.length > 0
    }
    body.replaceChildren(waiting())
    try {
      const any = await more()
      if (load.mine !== mine) return
      body.replaceChildren(any ? grid : message(tr('لا يوجد محتوى في هذا التصنيف.', 'Nothing in this category.')))
      if (any) endless(grid, more)
    } catch (e) { if (load.mine === mine) body.replaceChildren(message(explain(e), load)) }
  }
  pills(kinds, [[false, tr('أفلام', 'Movies')], [true, tr('مسلسلات', 'Series')]], false, v => { series = v; load() })
  const paint = list => pills(cats, [['', tr('الأحدث', 'Latest')], ...list.map(c => [c.id, c.title])], category, v => { category = v; load() })
  paint([]); api.categories().then(paint).catch(() => {})
  load()
}

// ---- search ----

function searchPage(el) {
  const input = h('input', { type: 'search', placeholder: tr('اسم فيلم أو مسلسل أو ممثل', 'Film, series or actor'), 'aria-label': tr('بحث', 'Search'), autocomplete: 'off', spellcheck: false, enterkeyhint: 'search', dir: 'auto' })
  input.setAttribute('autocorrect', 'off')
  const clear = button('', 'close', null, () => { input.value = ''; type(); input.focus() }, { 'aria-label': tr('مسح', 'Clear'), hidden: true }), body = h('div')
  const start = () => message(tr('ابدأ الكتابة وستظهر النتائج هنا. ويمكنك التحدث بزر الميكروفون في لوحة المفاتيح.', 'Start typing and results appear here. You can also speak, with the microphone key on the keyboard.'))
  let timer, last = ''
  const run = async () => {
    const q = input.value.trim()
    if (q === last) return
    last = q
    if (q.length < 2) { body.replaceChildren(start()); return }
    body.replaceChildren(waiting())
    try {
      const [films, series] = await Promise.all([api.find(q, false), api.find(q, true)])
      if (q !== last) return
      const rows = [[tr('أفلام', 'Movies'), films], [tr('مسلسلات', 'Series'), series]].filter(([, l]) => l.length)
      body.replaceChildren(...(rows.length ? rows.map(([n, l]) => posterRow(n, l)) : [message(tr('لا توجد نتائج بهذا الاسم. جرّب كتابته بطريقة أخرى أو بلغة أخرى.', 'No matches. Try another spelling.'))]))
    } catch (e) { if (q === last) { body.replaceChildren(message(explain(e), () => { last = ''; run() })) } }
  }
  const type = () => { clear.hidden = !input.value; clearTimeout(timer); timer = setTimeout(run, 450) }
  input.oninput = type
  input.onkeydown = e => { if (e.key === 'Enter') { clearTimeout(timer); run(); input.blur() } }
  el.append(h('div.find', null, h('label', null, icon('search'), input, clear)), body)
  body.append(start())
}

// ---- one film or series ----

function titlePage(el, id) {
  const leave = () => button('.back', 'back', null, back, { 'aria-label': tr('رجوع', 'Back') })
  const load = async () => {
    el.replaceChildren(leave(), message(tr('جارٍ التحميل', 'Loading')))
    try { draw(await api.details(id)) } catch (e) { el.replaceChildren(leave(), message(explain(e), load)) }
  }
  const draw = d => {
    const v = d.video, plays = h('div.actions'), eps = h('div'), more = h('div'), note = h('p.small.muted')
    let list = [], season = null, piece = null
    /** The episode to go on with: the last one played here, or the one after it once that is finished. */
    const next = () => {
      if (!v.series || v.id !== v.root && v.id !== list[0]?.id) return v
      const last = list.filter(e => watched(e.id)).sort((a, b) => watched(b.id).at - watched(a.id).at)[0]
      if (!last) return v
      return watched(last.id).done ? list[list.indexOf(last) + 1] || last : last
    }
    const play = (what, from) => player.start(what, list, from)
    const paintPlays = () => {
      const lead = next(), from = resumeAt(lead.id), family = familyFor(v.root)
      const what = v.series && lead.episode ? tr(` الحلقة ${lead.episode}`, ` episode ${lead.episode}`) : ''
      plays.replaceChildren(
        button('.pill.primary.wide', 'play', from ? tr(`متابعة${what} من ${clock(from)}`, `Resume${what} at ${clock(from)}`) : tr(`تشغيل${what}`, `Play${what}`), () => play(lead, from)),
        ...(from ? [button('.pill', null, tr('من البداية', 'Start over'), () => play(lead, 0))] : []), saveButton(v),
        button('.pill' + (family ? '.on' : ''), family ? 'check' : 'family', tr('المشاهدة العائلية', 'Family viewing'), () => { setFamilyFor(v.root, !family); paintPlays() }, { 'aria-pressed': String(family) }))
      note.hidden = !family
      note.textContent = d.scenes.length ? tr(`عدد اللقطات المحذوفة: ${d.scenes.length}، ومدتها ${clock(d.scenes.reduce((n, [a, b]) => n + b - a, 0))}.`, `Scenes left out: ${d.scenes.length}.`) : tr('لم يحدد سينمانا لقطات للحذف هنا، لذلك سيُعرض العمل كاملاً.', 'Cinemana marked no scenes here, so it plays in full.')
      player.warm(lead.id)
    }
    const paintEpisodes = () => {
      if (!list.length) return
      const lead = next(), seasons = [...new Set(list.map(e => e.season))]
      season ??= lead.season
      const shown = list.filter(e => e.season === season), long = shown.length > 15, all = l => l.every(e => part(e.id) === 1)
      const parts = shown.length > 60 ? Array.from({ length: Math.ceil(shown.length / 50) }, (_, i) => shown.slice(i * 50, i * 50 + 50)) : [shown]
      const at = Math.min(piece ?? Math.max(0, parts.findIndex(p => p.some(e => e.id === lead.id))), parts.length - 1)
      const pill = (name, on, done, act) => button('.pill' + (on ? '.on' : '') + (done ? '.done' : ''), done && 'check', name, act)
      const lines = []
      if (seasons.length > 1) lines.push(h('div.scroll', null, ...seasons.map(s => pill(tr(`الموسم ${s}`, `Season ${s}`), s === season, all(list.filter(e => e.season === s)), () => { season = s; piece = null; paintEpisodes() }))))
      if (parts.length > 1) lines.push(h('div.scroll', null, ...parts.map((p, i) => pill(tr(`${p[0].episode} إلى ${p.at(-1).episode}`, `${p[0].episode} to ${p.at(-1).episode}`), i === at, all(p), () => { piece = i; paintEpisodes() }))))
      eps.replaceChildren(h('div.split', null, h('h2', null, tr('الحلقات', 'Episodes')), h('span.small.muted', null, tr(`عدد الحلقات: ${shown.length}`, `Episodes: ${shown.length}`))), h('div', { style: 'margin-top:8px' }, ...lines),
        h('div.numbers' + (long ? '' : '.named'), null, ...parts[at].map(e => { const p = part(e.id), b = pill(long ? String(e.episode) : tr(`الحلقة ${e.episode}`, `Episode ${e.episode}`), false, p === 1, () => play(e, resumeAt(e.id))); if (e.id === lead.id) b.classList.add('next'); if (p > 0 && p < 1) b.append(bar(p)); b.setAttribute('aria-label', tr(`الحلقة ${e.episode}`, `Episode ${e.episode}`)); return b })))
      for (const l of lines) { const on = l.querySelector('.on'); if (on) l.scrollLeft = on.offsetLeft - l.offsetLeft - l.clientWidth / 2 + on.clientWidth / 2 }
    }
    const text = h('p.any.clamp', null, story(v)), read = button('.more', null, tr('قراءة المزيد', 'Read more'), () => { text.classList.add('open'); read.remove() }, { hidden: true })
    el.replaceChildren(leave(), h('div.cover', null, h('div.art', null, picture(v.cover || v.large, true))),
      h('div.about', null, h('h1.any', null, title(v)), meta(v), plays, note, h('div', { style: 'margin-top:16px' }, text, read), d.actors.length > 0 && h('p.small.muted', { style: 'margin-top:8px' }, tr('تمثيل: ', 'Cast: ') + d.actors.slice(0, 6).join(tr('، ', ', ')))), eps, more)
    note.style.marginTop = '12px'
    if (text.scrollHeight > text.clientHeight + 4) read.hidden = false
    paintPlays()
    if (v.series) {
      const get = () => api.episodes(id).then(l => { list = l; paintPlays(); paintEpisodes() })
      get().catch(() => new Promise(r => setTimeout(r, 2000)).then(get)).catch(e => eps.replaceChildren(message(explain(e), () => get().catch(() => {}))))
    }
    api.related(v).then(l => l.length && more.append(posterRow(tr('قد يعجبك أيضاً', 'You may also like'), l))).catch(() => {})
    el.refresh = () => { paintPlays(); paintEpisodes() }
  }
  load()
}

// ---- my page: saved, history and settings ----

function mePage(el) {
  const day = at => { const start = new Date().setHours(0, 0, 0, 0); return at >= start ? tr('اليوم', 'Today') : at >= start - 864e5 ? tr('أمس', 'Yesterday') : new Intl.DateTimeFormat(tr('ar-IQ-u-nu-latn', 'en-GB'), { weekday: 'long', day: 'numeric', month: 'long' }).format(at) }
  const span = sec => duration(sec) || tr('أقل من دقيقة', 'under a minute')
  let count = 20
  const history = () => {
    const all = recent(), out = []
    if (!all.length) return [h('p.muted', { style: 'padding:8px var(--edge)' }, tr('كل فيلم أو حلقة تشغّلها على هذا الهاتف تظهر هنا، مع مقدار ما شاهدته منها.', 'Every film or episode you play on this phone appears here.'))]
    let name, box
    for (const x of all.slice(0, count)) {
      if (day(x.at) !== name) { name = day(x.at); box = h('div.history'); out.push(h('p.small.muted', { style: 'padding:8px var(--edge) 0' }, name), box) }
      const p = part(x.v.id)
      box.append(h('button.seen', { type: 'button', onclick: () => open(x.v) }, h('span.poster', null, x.v.poster && picture(x.v.poster)), h('div', null, h('b.any', null, title(x.v)),
        x.v.series && x.v.episode > 0 && h('span.small', null, tr(`الموسم ${x.v.season}، الحلقة ${x.v.episode}`, `Season ${x.v.season}, episode ${x.v.episode}`)), bar(p),
        h('span.small', null, h('span', null, x.done ? tr('اكتملت المشاهدة', 'Finished') : tr(`شاهدت ${span(x.pos)} من ${span(x.len)}`, `Watched ${span(x.pos)} of ${span(x.len)}`)), h('span', null, Math.floor(p * 100) + '%')))))
    }
    if (all.length > count) out.push(h('div.setting', null, button('.pill', null, tr('عرض المزيد', 'Show more'), () => { count += 40; el.refresh() })))
    return out
  }
  const ask = () => { const s = sheet(document.body, tr('هل تريد مسح سجل المشاهدة؟', 'Clear the watch history?'), h('p.muted', null, tr('يُمسح السجل المحفوظ على هذا الهاتف فقط.', 'Only the history kept on this phone is cleared.')), button('.pill.primary.ask', null, tr('مسح السجل', 'Clear'), () => { clearSeen(); s.remove(); el.refresh() }), button('.pill.ask', null, tr('إلغاء', 'Cancel'), () => s.remove())) }
  const choice = (name, options, now, pick, text) => h('section.setting', null, h('h2', null, name), h('div', null, ...options.map(([v, n]) => button('.pill' + (v === now ? '.on' : ''), v === now && 'check', n, () => { pick(v); el.refresh() }, { 'aria-pressed': String(v === now) }))), text && h('p.small.muted', null, text))
  el.refresh = () => {
    const top = el.scrollTop, list = saved()
    el.replaceChildren(h('div.head', null, h('h1', null, tr('مكتبتي', 'My library'))), ...[
      ticket(true),
      list.length && posterRow(tr('مشاهدة لاحقاً', 'Watch later'), list),
      h('div.split', null, h('h2', null, tr('سجل المشاهدة', 'Watch history')), recent().length > 0 && button('.pill', null, tr('مسح السجل', 'Clear history'), ask)), ...history(),
      choice(tr('الجودة', 'Quality'), [[0, tr('تلقائي', 'Automatic')], [2160, '4K'], [1080, '1080p'], [720, '720p'], [480, '480p']], prefs.height, v => setPref('height', v), tr('التلقائي يخفض الجودة عندما يضعف الإنترنت. أما الجودة التي تختارها بنفسك فتبقى ثابتة.', 'Automatic lowers the quality when the connection is weak. A quality you choose yourself stays.')),
      choice(tr('الترجمة', 'Subtitles'), [['ar', 'العربية'], ['en', 'English'], ['', tr('بدون', 'Off')]], prefs.sub, v => setPref('sub', v)),
      choice(tr('حجم الترجمة', 'Subtitle size'), [[0, tr('صغير', 'Small')], [1, tr('متوسط', 'Medium')], [2, tr('كبير', 'Large')]], prefs.size, v => setPref('size', v)),
      choice(tr('المشاهدة العائلية', 'Family viewing'), [[true, tr('مفعّلة', 'On')], [false, tr('معطّلة', 'Off')]], prefs.family, setFamily, tr('تحذف اللقطات التي حددها سينمانا في جميع الأفلام والمسلسلات. ويمكنك تغييرها لكل عنوان من صفحته.', 'Leaves out the scenes Cinemana marked. You can change it for each title on its page.')),
      choice(tr('لغة التطبيق', 'App language'), [['ar', 'العربية'], ['en', 'English']], prefs.lang, v => { if (v !== prefs.lang) { setPref('lang', v); location.reload() } }),
      h('div.dev', null, h('div', null, h('span.small.muted', null, 'Developer'), h('b', null, 'Hassan Alobaidy')), h('div', null, h('span.small.muted', null, 'Telegram channel'), h('a', { href: 'https://t.me/alobaidyapps', target: '_blank', rel: 'noopener' }, '@alobaidyapps'))),
      h('p.small.muted', { style: 'padding:0 var(--edge)' }, tr('واجهة شخصية غير رسمية. المحتوى تابع لسينمانا من شبكتي. يُحفظ السجل والإعدادات على هذا الهاتف فقط.', 'Unofficial personal interface. Content belongs to Cinemana by Shabakaty. History and settings stay on this phone.')),
    ].filter(Boolean))
    el.scrollTop = top
  }
  el.refresh()
}

// ---- start ----

tabs.setAttribute('aria-label', tr('القائمة', 'Menu'))
for (const [key, [name, pic]] of Object.entries(TABS)) tabs.append(button('', pic, h('span', null, name), () => go(key), { 'data-tab': key }))
addEventListener('popstate', () => { player.leave(); show() })
player.onclose(() => current?.el.refresh?.())
show()
