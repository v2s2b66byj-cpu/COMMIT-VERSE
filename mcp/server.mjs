#!/usr/bin/env node
// COMMIT-VERSE 的 MCP 伺服器：讓 AI 用工具查詢與寫入筆記 repo，寫入規則與網站一致（節點與紀錄只增不改；任務紀錄可以修改）。
// 不需要安裝任何套件。用法見 README「用 MCP 讓 AI 讀寫筆記」。
//   node mcp/server.mjs --setup   設定筆記 repo 與 Token（只需一次）
//   node mcp/server.mjs --check   測試連線
//   node mcp/server.mjs           由 AI 工具啟動（stdio）
//   node mcp/server.mjs call <工具名稱> '<JSON 參數>'   從命令列直接呼叫一個工具（例如 list_links、add_link）
//   node mcp/server.mjs tools     列出所有工具
import fs from 'node:fs'
import {homedir} from 'node:os'
import path from 'node:path'
import {createInterface} from 'node:readline'

const HOME = process.env.COMMIT_VERSE_HOME || path.join(homedir(), '.commit-verse')
const CONFIG = path.join(HOME, 'config.json'), CACHE = path.join(HOME, 'cache')
const API = (process.env.COMMIT_VERSE_API || 'https://api.github.com').replace(/\/+$/, '')
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const LOG_TYPES = ['detail', 'param', 'research', 'resource', 'log']
const BODY_LIMIT = 100000
// 案件與辭典的狀態只由擁有者的裁決（type: ruling）決定；關聯（type: link）可以從節點或單一筆紀錄出發。
const CASE_STATUS = {pending: '待裁決', active: '有效', closed: '結案', on_hold: '暫緩', void: '廢案'}
const TERM_STATUS = {current: '現行', pending: '待裁決', retired: '停用'}
const RECORD_TYPES = ['revision', 'ruling', 'link']
const CASE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/, EXT_RE = /^([A-Za-z0-9][A-Za-z0-9-]{0,39}):([^\s,\[\]"']+)$/

function readConfig() {
  let file = {}
  try { file = JSON.parse(fs.readFileSync(CONFIG, 'utf8').replace(/^\uFEFF/, '')) } catch {}
  const env = process.env
  const cfg = {
    owner: env.COMMIT_VERSE_OWNER || file.owner || '', repo: env.COMMIT_VERSE_REPO || file.repo || '',
    branch: env.COMMIT_VERSE_BRANCH || file.branch || 'main', token: env.COMMIT_VERSE_TOKEN || file.token || ''
  }
  if (!cfg.owner || !cfg.repo || !cfg.token) throw new Error('尚未設定筆記 repo。請在電腦執行：node mcp/server.mjs --setup')
  return cfg
}

// ---- GitHub ----
function ghError(status, data) {
  if (status === 401) return 'Token 無效或已過期'
  if (status === 403) return 'Token 權限不足，或暫時超過 GitHub 的請求上限'
  if (status === 404) return '找不到 repo、分支或檔案（也可能是 Token 沒有這個 repo 的權限）'
  if (status === 409) return '檔案剛被別處改過（版本衝突）'
  if (status === 422) return '同名檔案已存在'
  return (data && data.message) || `GitHub API 錯誤 (${status})`
}
async function gh(cfg, route, {method = 'GET', body} = {}) {
  let res
  try {
    res = await fetch(`${API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}${route}`, {
      method, body: body ? JSON.stringify(body) : undefined,
      headers: {Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'commit-verse-mcp', ...body && {'Content-Type': 'application/json'}}
    })
  } catch { throw new Error('連不上 GitHub（可能離線）') }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw Object.assign(new Error(ghError(res.status, data)), {status: res.status})
  return data
}
const encodePath = p => p.split('/').map(encodeURIComponent).join('/')

// ---- 檔案格式（與 index.html 的 parsePastedMarkdown、buildNodeMarkdown、buildLogMarkdown 相同） ----
function scalar(raw) {
  const val = String(raw).trim(), quoted = val.match(/^(["'])(.*)\1\s*(?:#.*)?$/)
  if (!quoted) return val.replace(/\s+#.*$/, '').trim()
  if (quoted[1] === '"') try { return JSON.parse(`"${quoted[2]}"`) } catch {}
  return quoted[2].replace(/\\"/g, '"')
}
function parseFile(raw) {
  const lines = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  const start = lines.findIndex(l => l.trim() !== '')
  if (start < 0 || lines[start].trim() !== '---') throw new Error('缺少 frontmatter')
  const end = lines.findIndex((l, i) => i > start && l.trim() === '---')
  if (end < 0) throw new Error('frontmatter 沒有結尾')
  const meta = {}, items = s => s.slice(1, -1).split(',').map(x => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
  let listKey = null
  for (const line of lines.slice(start + 1, end)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const item = line.match(/^\s*-\s+(.+)$/)
    if (item && listKey) {
      const v = item[1].trim().replace(/\s+#.*$/, '').trim()
      meta[listKey].push(v.startsWith('[') && v.endsWith(']') ? items(v) : scalar(item[1]))
      continue
    }
    const kv = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/)
    if (!kv) continue
    const rawVal = kv[2].trim(), val = /^["']/.test(rawVal) ? rawVal : rawVal.replace(/\s+#.*$/, '').trim()
    listKey = val === '' ? kv[1] : null
    meta[kv[1]] = val === '' || val === '[]' ? [] : val.startsWith('[') && val.endsWith(']') ? items(val)
      : val === 'null' || val === '~' ? null : val === 'true' ? true : val === 'false' ? false : scalar(val)
  }
  return {meta, body: lines.slice(end + 1).join('\n').trim()}
}
const idList = v => (Array.isArray(v) ? v : v && v !== 'null' ? [v] : []).map(x => String(x).trim()).filter(x => ID_RE.test(x))
const text = (v, d = '') => v === null || v === undefined || Array.isArray(v) ? d : String(v)
function authorOf(item) {
  const low = String(item.author || item.author_ai || 'ai').trim().toLowerCase()
  return low === 'owner' || low === 'human' ? 'me' : low === 'gpt' || low === 'openai' ? 'chatgpt' : low
}
function readItem(file, raw) {
  const {meta, body} = parseFile(raw), id = String(meta.id || file.split('/').pop().replace(/\.md$/, '')).trim()
  if (!ID_RE.test(id)) throw new Error('id 不合規則')
  const common = {id, title: text(meta.title, id), author: authorOf(meta), tags: Array.isArray(meta.tags) ? meta.tags.map(String) : [], body}
  if (file.startsWith('nodes/')) {
    const parents = idList(meta.parents)
    const caseId = text(meta.case_id).trim(), term = text(meta.term).replace(/\s+/g, ' ').trim()
    return {...common, parents, kind: !parents.length ? 'project' : meta.kind === 'approach' ? 'approach' : 'topic',
      status: ['active', 'exploring', 'adopted', 'parked'].includes(meta.status) ? meta.status : 'exploring', summary: text(meta.summary),
      caseId: CASE_ID_RE.test(caseId) ? caseId : '', term, suggestKeep: !!term && text(meta.suggest).trim() === 'keep', series: term ? text(meta.series).trim() : '', scope: term ? text(meta.scope).trim() : '',
      defBy: term ? [text(meta.def_by) || (text(meta.def_lib) && text(meta.def_lib) + ' 文件'), text(meta.def_at)].map(x => String(x || '').trim()).filter(Boolean).join('，') : '',
      sources: term && Array.isArray(meta.sources) ? meta.sources.map(x => String(x).trim()).filter(Boolean).slice(0, 20) : []}
  }
  const target = text(meta.target_node_id).trim()
  if (!ID_RE.test(target)) throw new Error('缺少 target_node_id')
  const from = text(meta.from).trim()
  return {...common, target, type: [...LOG_TYPES, ...RECORD_TYPES].includes(meta.type) ? meta.type : 'detail',
    summary: text(meta.summary).trim(), nodeTitle: text(meta.node_title).trim(), respondsTo: idList(meta.responds_to), supersedes: idList(meta.supersedes),
    scope: text(meta.scope).trim(), rulingStatus: text(meta.ruling_status).trim(), label: text(meta.label).trim(), from: ID_RE.test(from) ? from : '',
    to: (Array.isArray(meta.to) ? meta.to : meta.to ? [meta.to] : []).map(x => String(x).trim()).filter(Boolean).slice(0, 20),
    relation: text(meta.relation).trim(), stale: meta.stale === true || meta.stale === 'true', quote: text(meta.quote).trim()}
}
const quote = v => JSON.stringify(String(v ?? ''))
const tagList = tags => `[${(tags || []).map(t => String(t).replace(/[\[\],"']/g, ' ').replace(/(^|\s)#+/g, '$1').replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ')}]`
const nodeMarkdown = n => ['---', `id: ${n.id}`, `kind: ${n.kind}`, 'parents:' + (n.parents.length ? '\n' + n.parents.map(p => `  - ${p}`).join('\n') : ' []'),
  `title: ${quote(n.title)}`, ...n.caseId || n.term ? [] : ['status: exploring'], ...n.caseId ? [`case_id: ${quote(n.caseId)}`] : [],
  ...n.term ? [`term: ${quote(n.term)}`, `series: ${quote(n.series)}`, `scope: ${quote(n.scope)}`] : [],
  ...n.term && n.proposed ? ['suggest: "keep"', ...n.proposedNote ? [`suggest_note: ${quote(n.proposedNote)}`] : []] : [], `author: ${n.author}`, `summary: ${quote(n.summary)}`, `tags: ${tagList(n.tags)}`, '---', n.body].join('\n').trim() + '\n'
const logMarkdown = l => ['---', `id: ${l.id}`, `target_node_id: ${l.target}`, `type: ${l.type}`, `title: ${quote(l.title)}`,
  ...l.type === 'revision' && l.nodeTitle ? [`node_title: ${quote(l.nodeTitle)}`] : [], ...l.type === 'revision' ? [`summary: ${quote(l.summary)}`] : [],
  ...l.type === 'revision' && l.scope ? [`scope: ${quote(l.scope)}`] : [],
  ...l.type === 'link' ? [...l.from ? [`from: ${l.from}`] : [], 'to:' + (l.to.length ? '' : ' []'), ...l.to.map(t => `  - ${quote(t)}`), `relation: ${quote(l.relation)}`,
    ...l.stale ? ['stale: true'] : [], ...l.quote ? [`quote: ${quote(l.quote)}`] : []] : [],
  `author: ${l.author}`, ...l.respondsTo.length ? [`responds_to: [${l.respondsTo.join(', ')}]`] : [], `supersedes: [${l.supersedes.join(', ')}]`, `tags: ${tagList(l.tags)}`, '---', l.body].join('\n').trim() + '\n'

// ---- 任務紀錄（tasks/<id>.md）。和節點、紀錄不同，任務紀錄可以直接修改：它只放現況，原因與證據仍寫成紀錄。
// 兩個標記之間的規則和 index.html 的同名函式相同，改其中一邊時請一併檢查另一邊。
// <task-core>
const TASK_STATES = {todo: '待辦', doing: '進行中', done: '完成', cancelled: '取消'}
const TASK_CONFIRMABLE = {goal: '目標', deliverable: '交付物', acceptance: '驗收條件'}
const TASK_KEYS = ['id', 'title', 'node', 'state', 'hard_deps', 'after', 'related', 'optional', 'paused', 'goal', 'deliverable', 'acceptance', 'confirmed', 'updated_by', 'updated_at']
function taskFromMeta(id, meta, body) {
  const txt = v => v === null || v === undefined || Array.isArray(v) ? '' : String(v)
  const list = v => [...new Set((Array.isArray(v) ? v : v === null || v === undefined || v === '' ? [] : [v]).map(x => String(x).trim()).filter(x => ID_RE.test(x)))]
  const who = txt(meta.updated_by || meta.author).trim().toLowerCase(), node = txt(meta.node).trim()
  return {id, title: txt(meta.title).trim() || id, node: ID_RE.test(node) ? node : '', state: Object.hasOwn(TASK_STATES, txt(meta.state)) ? txt(meta.state) : 'todo',
    hard_deps: list(meta.hard_deps), after: list(meta.after), related: list(meta.related), optional: meta.optional === true, paused: meta.paused === true,
    goal: txt(meta.goal), deliverable: txt(meta.deliverable), acceptance: txt(meta.acceptance), confirmed: list(meta.confirmed).filter(k => Object.hasOwn(TASK_CONFIRMABLE, k)),
    updated_by: who || 'ai', updated_at: txt(meta.updated_at).trim(), author: who || 'ai',
    extra: Object.keys(meta).filter(k => !TASK_KEYS.includes(k) && k !== 'author').map(k => [k, Array.isArray(meta[k]) ? meta[k].join(', ') : txt(meta[k])]), body: body || ''}
}
function taskYamlLine(key, v) {
  const q = x => JSON.stringify(String(x ?? ''))
  if (['hard_deps', 'after', 'related', 'confirmed'].includes(key)) return `${key}: [${(v || []).join(', ')}]`
  if (key === 'optional' || key === 'paused') return v ? `${key}: true` : null
  if (key === 'node' || key === 'updated_by') return v ? `${key}: ${v}` : null
  if (key === 'id' || key === 'state') return `${key}: ${v}`
  if (key === 'deliverable' || key === 'updated_at') return v ? `${key}: ${q(v)}` : null
  return `${key}: ${q(v)}`
}
function buildTaskMarkdown(t) {
  const lines = TASK_KEYS.map(k => taskYamlLine(k, t[k])).filter(l => l !== null)
  for (const [k, v] of t.extra || []) lines.push(`${k}: ${JSON.stringify(String(v))}`)
  return ['---', ...lines, '---', String(t.body || '').trim()].join('\n').trim() + '\n'
}
// 只改寫 changes 裡的欄位，檔案其他每一行都原樣保留。
function patchTaskMarkdown(raw, changes) {
  const lines = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n'), start = lines.findIndex(l => l.trim() !== '')
  if (start < 0 || lines[start].trim() !== '---') throw new Error('檔案缺少 Frontmatter，無法更新')
  const end = lines.findIndex((l, i) => i > start && l.trim() === '---')
  if (end < 0) throw new Error('檔案的 Frontmatter 沒有結尾，無法更新')
  const fm = lines.slice(start + 1, end), at = key => fm.findIndex(l => l.startsWith(key + ':')), has = key => Object.hasOwn(changes, key)
  const blockEnd = i => { let j = i + 1; while (j < fm.length && (/^\s+\S/.test(fm[j]) || /^-\s/.test(fm[j]))) j++; return j }
  TASK_KEYS.forEach((key, order) => {
    if (key === 'id' || !has(key)) return
    const line = taskYamlLine(key, changes[key])
    let pos = at(key)
    if (pos >= 0) fm.splice(pos, blockEnd(pos) - pos)
    else {
      pos = fm.length
      for (let k = order - 1; k >= 0; k--) { const a = at(TASK_KEYS[k]); if (a >= 0) { pos = blockEnd(a); break } }
    }
    if (line !== null) fm.splice(pos, 0, line)
  })
  const tail = has('body') ? ['---', String(changes.body || '').trim()] : lines.slice(end)
  return [...lines.slice(0, start + 1), ...fm, ...tail].join('\n').replace(/\s*$/, '') + '\n'
}
// 只有硬依賴會擋住任務；after 只影響建議順序。「被阻塞」不存檔，每次從硬依賴算出來。
function analyzeTasks(tasks) {
  const byId = new Map(), ids = []
  for (const t of tasks) if (!byId.has(t.id)) { byId.set(t.id, t); ids.push(t.id) }
  const index = new Map(ids.map((id, i) => [id, i])), hard = new Map(), missing = new Map()
  for (const id of ids) {
    const have = [], gone = []
    for (const d of new Set(byId.get(id).hard_deps || [])) (byId.has(d) ? have : gone).push(d)
    hard.set(id, have); missing.set(id, gone)
  }
  const cycles = [], cycleOf = new Map(), num = new Map(), low = new Map(), stack = [], onStack = new Set()
  let counter = 0
  const visit = v => {
    num.set(v, counter); low.set(v, counter); counter += 1; stack.push(v); onStack.add(v)
    for (const w of hard.get(v)) {
      if (!num.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))) }
      else if (onStack.has(w)) low.set(v, Math.min(low.get(v), num.get(w)))
    }
    if (low.get(v) !== num.get(v)) return
    const group = []
    let w
    do { w = stack.pop(); onStack.delete(w); group.push(w) } while (w !== v)
    if (group.length > 1 || hard.get(v).includes(v)) {
      group.sort((a, b) => index.get(a) - index.get(b))
      for (const x of group) cycleOf.set(x, cycles.length)
      cycles.push(group)
    }
  }
  for (const id of ids) if (!num.has(id)) visit(id)
  const dependents = new Map(ids.map(id => [id, []]))
  for (const id of ids) for (const d of hard.get(id)) if (d !== id) dependents.get(d).push(id)
  const stateOf = id => byId.get(id).state, open = id => stateOf(id) !== 'done' && stateOf(id) !== 'cancelled', byIndex = (a, b) => index.get(a) - index.get(b)
  const info = new Map()
  for (const id of ids) {
    const t = byId.get(id), waitingOn = hard.get(id).filter(d => stateOf(d) !== 'done'), inCycle = cycleOf.has(id)
    const stuck = inCycle || waitingOn.length > 0 || missing.get(id).length > 0
    info.set(id, {status: !open(id) ? t.state : t.paused ? 'paused' : stuck ? 'blocked' : t.state === 'doing' ? 'doing' : 'ready', waitingOn, missing: missing.get(id), inCycle,
      cycle: inCycle ? cycles[cycleOf.get(id)] : null, early: t.state === 'done' && stuck,
      softWaiting: [...new Set(t.after || [])].filter(a => a !== id && byId.has(a) && open(a) && !byId.get(a).paused), dependents: dependents.get(id), roots: [], deadEnds: [], unlocks: 0})
  }
  for (const id of ids) {
    const me = info.get(id), seen = new Set([id]), queue = [...me.dependents]
    while (queue.length) {
      const d = queue.pop()
      if (seen.has(d)) continue
      seen.add(d)
      if (open(d)) me.unlocks += 1
      queue.push(...info.get(d).dependents)
    }
    if (me.status !== 'blocked') continue
    const roots = [], dead = [], note = (x, why) => { if (!dead.some(e => e.id === x && e.why === why)) dead.push({id: x, why}) }
    for (const m of me.missing) note(m, 'missing')
    if (me.inCycle) note(id, 'cycle')
    const walked = new Set([id]), todo = [...me.waitingOn]
    while (todo.length) {
      const d = todo.pop()
      if (walked.has(d)) continue
      walked.add(d)
      const di = info.get(d)
      if (di.status === 'ready' || di.status === 'doing') roots.push(d)
      else if (di.status === 'cancelled') note(d, 'cancelled')
      else if (di.status === 'paused') note(d, 'paused')
      else if (di.status === 'blocked') {
        for (const m of di.missing) note(m, 'missing')
        if (di.inCycle) note(d, 'cycle')
        todo.push(...di.waitingOn)
      }
    }
    me.roots = roots.sort(byIndex)
    me.deadEnds = dead
  }
  const freeIds = ids.filter(id => !cycleOf.has(id)), free = new Set(freeIds), edges = new Map(ids.map(id => [id, new Set()])), indeg = new Map(ids.map(id => [id, 0]))
  const addEdge = (a, b) => { if (!edges.get(a).has(b)) { edges.get(a).add(b); indeg.set(b, indeg.get(b) + 1) } }
  const reaches = (from, to) => {
    const seen = new Set(), todo = [from]
    while (todo.length) {
      const x = todo.pop()
      if (x === to) return true
      if (seen.has(x)) continue
      seen.add(x)
      for (const y of edges.get(x)) todo.push(y)
    }
    return false
  }
  for (const id of freeIds) for (const d of hard.get(id)) if (free.has(d)) addEdge(d, id)
  for (const id of freeIds) for (const a of byId.get(id).after || []) if (a !== id && free.has(a) && !reaches(id, a)) addEdge(a, id)
  const order = [], avail = freeIds.filter(id => indeg.get(id) === 0)
  while (avail.length) {
    avail.sort(byIndex)
    const id = avail.shift()
    order.push(id)
    for (const b of edges.get(id)) { indeg.set(b, indeg.get(b) - 1); if (indeg.get(b) === 0) avail.push(b) }
  }
  for (const id of ids) if (cycleOf.has(id)) order.push(id)
  const rank = new Map(order.map((id, i) => [id, i]))
  const next = order.filter(id => info.get(id).status === 'ready').sort((a, b) => (byId.get(a).optional ? 1 : 0) - (byId.get(b).optional ? 1 : 0)
    || (info.get(a).softWaiting.length ? 1 : 0) - (info.get(b).softWaiting.length ? 1 : 0) || rank.get(a) - rank.get(b))
  const counts = {ready: 0, doing: 0, blocked: 0, paused: 0, done: 0, cancelled: 0, total: ids.length}
  for (const id of ids) counts[info.get(id).status] += 1
  return {ids, byId, info, cycles, order, next, counts}
}
function taskLoopIfSaved(tasks, id, hardDeps) {
  const deps = new Map(tasks.map(t => [t.id, t.hard_deps || []]))
  deps.set(id, hardDeps || [])
  const trail = [id], seen = new Set()
  const walk = cur => {
    for (const d of deps.get(cur) || []) {
      if (d === id) { trail.push(id); return true }
      if (seen.has(d)) continue
      seen.add(d)
      trail.push(d)
      if (walk(d)) return true
      trail.pop()
    }
    return false
  }
  return walk(id) ? trail : null
}
// </task-core>

// ---- 讀取整個筆記 repo。檔案內容依 blob sha 快取在本機，之後只抓有變動的檔案 ----
async function blob(cfg, sha) {
  const file = path.join(CACHE, sha)
  try { return fs.readFileSync(file, 'utf8') } catch {}
  const data = await gh(cfg, `/git/blobs/${sha}`), raw = Buffer.from(data.content, 'base64').toString('utf8')
  fs.mkdirSync(CACHE, {recursive: true}); fs.writeFileSync(file, raw)
  return raw
}
// 筆記 repo 根目錄的 SKILL.md 裡「例行讀取排除清單」那一段：擁有者在網站上開關，這裡只讀不寫。
function parseSkipList(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n'), start = lines.findIndex(l => /^##\s*例行讀取排除清單\s*$/.test(l)), ids = []
  for (let i = start + 1; start >= 0 && i < lines.length && !/^#{1,6}\s/.test(lines[i]); i++) {
    const m = /^\s*[-*]\s+`?([A-Za-z0-9][A-Za-z0-9._-]*)`?\s*$/.exec(lines[i])
    if (m && !ids.includes(m[1])) ids.push(m[1])
  }
  return ids
}
async function load() {
  const cfg = readConfig()
  let tree
  try { tree = await gh(cfg, `/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`) }
  catch (e) { if (e.status !== 404 && e.status !== 409) throw e; tree = {tree: []} }
  const files = tree.tree.filter(f => f.type === 'blob' && /^(nodes|logs|tasks|maps)\/[^/]+\.md$/.test(f.path))
  const nodes = new Map(), logs = new Map(), tasks = new Map(), maps = new Map(), skipped = []
  let next = 0
  await Promise.all(Array.from({length: 8}, async () => {
    while (next < files.length) {
      const f = files[next++]
      try {
        const raw = await blob(cfg, f.sha)
        if (f.path.startsWith('tasks/')) {
          const {meta, body} = parseFile(raw), id = String(meta.id || f.path.split('/').pop().replace(/\.md$/, '')).trim()
          if (!ID_RE.test(id)) throw new Error('id 不合規則')
          if (!tasks.has(id)) tasks.set(id, {...taskFromMeta(id, meta, body), path: f.path, raw})
          continue
        }
        if (f.path.startsWith('maps/')) {
          // 命名的任務地圖：只記「哪些任務在這張圖上、各自放在哪裡」。連線不在這裡，在任務紀錄的 hard_deps／after／related。
          const {meta, body} = parseFile(raw), id = String(meta.id || f.path.split('/').pop().replace(/\.md$/, '')).trim()
          if (!ID_RE.test(id)) throw new Error('id 不合規則')
          const items = [], seen = new Set()
          for (const line of String(body || '').split('\n')) {
            const m = /^\s*(\S+)\s+(-?\d+)\s+(-?\d+)\s*$/.exec(line)
            if (m && ID_RE.test(m[1]) && !seen.has(m[1])) { seen.add(m[1]); items.push({task: m[1], x: Number(m[2]), y: Number(m[3])}) }
          }
          if (!maps.has(id)) maps.set(id, {id, title: String(meta.title || id), items, updated_by: String(meta.updated_by || ''), updated_at: String(meta.updated_at || ''), path: f.path})
          continue
        }
        const item = readItem(f.path, raw)
        ;(f.path.startsWith('nodes/') ? nodes : logs).set(item.id, item)
      } catch (e) { if (e.status) throw e; skipped.push(f.path) }
    }
  }))
  // 節點顯示的是最新一筆可套用的改版：作者是擁有者，或與目前內文同一位作者。
  const order = l => { const m = /^(\d{8})-(\d{4})/.exec(l.id); return `${m ? m[1] + m[2] : '999999999999'}|${l.id}` }
  const revisions = [...logs.values()].filter(l => l.type === 'revision').sort((a, b) => order(a) < order(b) ? -1 : 1)
  for (const l of revisions) {
    const n = nodes.get(l.target)
    if (!n) continue
    if (l.author === 'me' || l.author === (n.textAuthor || n.author)) Object.assign(n, {textAuthor: l.author, title: l.nodeTitle || n.title, summary: l.summary || n.summary, scope: n.term ? l.scope || n.scope : n.scope, body: l.body, revised: l.id, proposals: 0})
    else n.proposals = (n.proposals || 0) + 1
  }
  const superseded = new Set()
  for (const l of logs.values()) if (!RECORD_TYPES.includes(l.type)) for (const old of l.supersedes) {
    const o = logs.get(old)
    if (o && !RECORD_TYPES.includes(o.type) && o.target === l.target && (l.author === 'me' || l.author === o.author)) superseded.add(old)
  }
  // 案件與辭典的現況：該節點上最新一筆由擁有者寫的裁決。沒有裁決就是待裁決。
  const cases = new Map(), terms = new Map()
  for (const n of nodes.values()) {
    n.rulings = []
    if (n.caseId) cases.set(n.caseId.toLowerCase(), n.id)
    if (n.term) terms.set(n.term.toLowerCase(), [...terms.get(n.term.toLowerCase()) || [], n.id])
  }
  const ordered = t => [...logs.values()].filter(l => l.type === t).sort((a, b) => order(a) < order(b) ? -1 : 1)
  for (const l of ordered('ruling')) nodes.get(l.target)?.rulings.push(l)
  for (const n of nodes.values()) if (n.caseId || n.term) {
    n.rivals = n.term ? terms.get(n.term.toLowerCase()).length - 1 : 0
    const table = n.caseId ? CASE_STATUS : TERM_STATUS, last = n.rulings.filter(l => l.author === 'me' && Object.hasOwn(table, l.rulingStatus)).pop()
    n.recordStatus = last ? last.rulingStatus : 'pending'
    n.ruling = last || null
    // 擁有者留下同代號的幾個定義時，用這個名字區分
    n.label = n.term && last?.rulingStatus === 'current' ? last.label : ''
  }
  // 例行讀取時略過的節點：它掛的每一個根專案都在排除清單上（另外掛在別的根專案底下的不算）。
  const skillFile = tree.tree.find(f => f.type === 'blob' && f.path === 'SKILL.md')
  const quietRoots = skillFile ? parseSkipList(await blob(cfg, skillFile.sha)) : [], quiet = new Set()
  if (quietRoots.length) for (const n of nodes.values()) {
    const roots = new Set(), seen = new Set(), stack = [n.id]
    while (stack.length) { const x = nodes.get(stack.pop()); if (!x || seen.has(x.id)) continue; seen.add(x.id); if (x.parents.length) stack.push(...x.parents); else roots.add(x.id) }
    if (roots.size && [...roots].every(r => quietRoots.includes(r))) quiet.add(n.id)
  }
  const db = {cfg, nodes, logs, tasks, maps, superseded, skipped, cases, terms, quietRoots, quiet, paths: new Set(tree.tree.map(f => f.path.toLowerCase()))}
  // 關聯的來源是節點或單一筆紀錄；沒有寫 from（或 from 不存在）就算在它掛的節點上。
  db.links = ordered('link').map(l => {
    const from = l.from && (nodes.has(l.from) || isNote(logs.get(l.from))) ? l.from : l.target
    return {log: l, from, targets: l.to.map(t => resolveTarget(db, t))}
  })
  return db
}
const isNote = l => !!l && !RECORD_TYPES.includes(l.type)
// 目標可以寫節點 id、紀錄 id、案件編號、只剩一筆沒停用的辭典代號（或擁有者取的名字），或「知識庫:節點ID」。
function resolveTarget(db, raw) {
  const t = String(raw).trim(), ext = EXT_RE.exec(t)
  if (ext) return {kind: 'ext', lib: ext[1].toLowerCase(), extId: ext[2], ref: `${ext[1].toLowerCase()}:${ext[2]}`}
  if (db.nodes.has(t)) return {kind: 'node', id: t, ref: t}
  if (isNote(db.logs.get(t))) return {kind: 'log', id: t, ref: t}
  const c = db.cases.get(t.toLowerCase()), d = db.terms.get(t.toLowerCase()) || []
  if (c) return {kind: 'node', id: c, ref: c}
  const named = [...db.nodes.values()].filter(n => n.label && n.label.toLowerCase() === t.toLowerCase())
  if (named.length === 1) return {kind: 'node', id: named[0].id, ref: named[0].id}
  // 有好幾筆定義時，指的是擁有者唯一沒有停用的那一筆
  const live = d.length > 1 ? d.filter(id => db.nodes.get(id).recordStatus !== 'retired') : d
  if (live.length === 1) return {kind: 'node', id: live[0], ref: live[0]}
  return {kind: 'missing', ref: t, many: d.length > 1}
}
function targetLabel(db, t) {
  if (t.kind === 'ext') return `外部知識庫 ${t.lib}:${t.extId}`
  if (t.kind === 'log') return `紀錄 ${t.id}「${db.logs.get(t.id).title}」`
  if (t.kind === 'missing') return `找不到的目標 ${t.ref}`
  const n = db.nodes.get(t.id)
  return n.caseId ? `案件 ${n.caseId}「${n.title}」（${n.id}，現況：${CASE_STATUS[n.recordStatus]}）`
    : n.term ? `代號 ${n.label || n.term}「${n.title}」（${n.id}，${shownStatus(n)}）` : `節點 ${n.id}「${n.title}」`
}
const sourceLabel = (db, id) => db.nodes.has(id) ? `節點 ${id}` : `紀錄 ${id}（節點 ${db.logs.get(id).target}）`
function linkLine(db, k) {
  const targets = k.targets.map(t => targetLabel(db, t)).join('、'), l = k.log, note = l.body ? `｜說明：${l.body.replace(/\s+/g, ' ')}` : ''
  return l.stale ? `${sourceLabel(db, k.from)} 已標為非最新資料${l.quote ? `（這一段：「${l.quote}」）` : ''}${targets ? ' → 現行內容：' + targets : ''}${note}｜${l.author}｜${l.id}`
    : `${sourceLabel(db, k.from)} —${l.relation || '相關'}→ ${targets}${note}｜${l.author}｜${l.id}`
}
const linksFrom = (db, id) => db.links.filter(k => k.from === id)
const linksTo = (db, id) => db.links.filter(k => k.targets.some(t => t.id === id))
const recordLine = n => n.caseId ? `案件編號：${n.caseId}｜現況：${CASE_STATUS[n.recordStatus]}${n.ruling?.body ? '｜最新裁決：' + n.ruling.body.replace(/\s+/g, ' ') : ''}`
  : n.term ? `辭典代號：${n.term}${n.label ? `（擁有者用「${n.label}」和同代號的其他定義區分）` : ''}${n.series ? `（${n.series} 系列）` : ''}｜狀態：${shownStatus(n)}｜適用範圍：${n.scope || '（未填）'}${n.defBy ? '｜定義出處：' + n.defBy : ''}${n.sources.length ? `（${n.sources.join('、')}）` : ''}` : ''
async function create(db, file, markdown, author) {
  if (db.paths.has(file.toLowerCase())) throw new Error(`已經有 ${file}，請換一個 id`)
  await gh(db.cfg, `/contents/${encodePath(file)}`, {method: 'PUT', body: {message: `Add ${file} (author: ${author})`, content: Buffer.from(markdown).toString('base64'), branch: db.cfg.branch,
    // commit 的作者是寫這筆筆記的 AI 自己；.invalid 的信箱不會被 GitHub 對應到任何真實帳號
    author: {name: author, email: `${author}@agents.invalid`}}})
}

// 一次提交好幾個檔案（任務紀錄加上說明它的紀錄），不是全有就是全無。build 每次都拿「此刻」repo 裡的內容來算，
// 所以別人剛改過同一個檔案時，是在對方的版本上再套用這次的修改；分支被別人先推進了就整個重來，不強制覆蓋。
async function commitFiles(cfg, build, message, author) {
  const ref = `heads/${encodePath(cfg.branch)}`
  for (let attempt = 0; ; attempt++) {
    const head = (await gh(cfg, `/git/ref/${ref}`)).object.sha, base = (await gh(cfg, `/git/commits/${head}`)).tree.sha
    const current = async file => {
      try { return Buffer.from((await gh(cfg, `/contents/${encodePath(file)}?ref=${head}`)).content, 'base64').toString('utf8') }
      catch (e) { if (e.status === 404) return null; throw e }
    }
    const files = await build(current)
    const tree = await gh(cfg, '/git/trees', {method: 'POST', body: {base_tree: base, tree: files.map(f => ({path: f.path, mode: '100644', type: 'blob', content: f.content}))}})
    const commit = await gh(cfg, '/git/commits', {method: 'POST', body: {message, tree: tree.sha, parents: [head], author: {name: author, email: `${author}@agents.invalid`, date: new Date().toISOString()}}})
    try { await gh(cfg, `/git/refs/${ref}`, {method: 'PATCH', body: {sha: commit.sha, force: false}}); return files }
    catch (e) { if ((e.status !== 409 && e.status !== 422) || attempt >= 3) throw e }
  }
}

// ---- 工具 ----
const need = (v, name, max = 200) => {
  const s = String(v ?? '').replace(/\s*\n\s*/g, ' ').trim()
  if (!s) throw new Error(`缺少 ${name}`)
  if (s.length > max) throw new Error(`${name} 太長（最多 ${max} 字）`)
  return s
}
const bodyOf = v => {
  const s = String(v ?? '').replace(/\r\n?/g, '\n').trim()
  if (!s) throw new Error('缺少 body')
  if (s.length > BODY_LIMIT) throw new Error('body 太長')
  return s
}
function authorArg(v) {
  const a = authorOf({author: need(v, 'author', 40)})
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(a)) throw new Error('author 只能用英數字，例如 claude、codex、gemini')
  if (a === 'me' || a === 'ai') throw new Error('author 請填你自己的名字，例如 claude、codex、gemini。me 只代表擁有者本人')
  return a
}
const idArg = (v, name) => { const s = String(v ?? '').trim(); if (!ID_RE.test(s)) throw new Error(`${name} 只能用英數字和 - _ .，開頭必須是英數字`); return s }
const existing = (db, v, name) => { const id = idArg(v, name); if (!db.nodes.has(id)) throw new Error(`找不到節點 ${id}，請先用 list_nodes 或 search 確認`); return id }
const tagsArg = v => (Array.isArray(v) ? v : []).map(String).slice(0, 12)
const stamp = () => { const d = new Date(), p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}` }
const slugOf = (s, fallback) => (String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || fallback).slice(0, 32)
function freshLogId(db, base) {
  for (let i = 1; ; i++) { const id = i === 1 ? base : `${base}-${i}`; if (!db.paths.has(`logs/${id}.md`.toLowerCase())) return id }
}
// ---- 任務紀錄的顯示與檢查 ----
const TASK_STATUS = {ready: '可執行', doing: '進行中', blocked: '被阻塞', paused: '暫緩', done: '完成', cancelled: '取消'}
const taskName = (a, id) => a.byId.has(id) ? `${a.byId.get(id).title}（${id}）` : `${id}（找不到這筆任務紀錄）`
function taskWhy(a, id) {
  const i = a.info.get(id)
  if (i.status === 'blocked') return i.inCycle ? `循環依賴：${[...i.cycle, i.cycle[0]].join(' → ')}` : i.missing.length ? `硬依賴指向不存在的任務紀錄：${i.missing.join('、')}` : `等：${i.waitingOn.join('、')}`
  if (i.status === 'ready') return i.softWaiting.length ? `可以開始；排程上擁有者偏好先做 ${i.softWaiting.join('、')}` : '可以開始'
  if (i.status === 'done' && i.early) return '硬依賴還沒完成就標了完成'
  if (i.status === 'paused') return '擁有者暫緩中：不要開工，也不排進建議順序'
  return ''
}
const taskLine = (a, id) => { const t = a.byId.get(id), why = taskWhy(a, id); return `${id} | ${TASK_STATUS[a.info.get(id).status]} | ${t.title}${t.optional ? ' | 可選支線' : ''}${t.hard_deps.length ? ' | 硬依賴：' + t.hard_deps.join(', ') : ''}${why ? ' | ' + why : ''}` }
const taskOf = (db, v) => { const id = idArg(v, 'id'); if (!db.tasks.has(id)) throw new Error(`找不到任務紀錄 ${id}，請先用 list_tasks 確認`); return db.tasks.get(id) }
const taskRefs = (db, v, name, self) => [...new Set((Array.isArray(v) ? v : []).map(x => {
  const id = idArg(x, name)
  if (id !== self && !db.tasks.has(id)) throw new Error(`${name} 找不到任務紀錄 ${id}。要依賴還沒建立的任務，請先用 add_task 建立它`)
  return id
}))]
const longText = (v, name, max = 4000) => { const s = String(v ?? '').replace(/\r\n?/g, '\n').trim(); if (s.length > max) throw new Error(`${name} 太長（最多 ${max} 字）`); return s }
const isoNow = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')
function checkLoop(db, id, hardDeps) {
  const loop = taskLoopIfSaved([...db.tasks.values()], id, hardDeps)
  if (loop) throw new Error(`這樣會變成循環依賴：${loop.join(' 要等 ')}。請拿掉其中一條硬依賴`)
}


const INCLUDE_SKIPPED = {type: 'boolean', description: '設為 true 才會包含「例行讀取排除清單」上的根專案和它們底下的節點。只有使用者明確要求讀那些內容時才用'}
const quietNote = (db, n, what) => n ? `\n（例行讀取排除清單：${db.quietRoots.join('、')}。已略過 ${n} ${what}。使用者明確要求時，加上 include_skipped: true，或直接用 get_node 指定節點。）` : ''
// 案件和辭典代號只有一種狀態：擁有者最新的裁決。
const shownStatus = n => n.caseId ? CASE_STATUS[n.recordStatus] : !n.term ? n.status : n.recordStatus !== 'pending' ? `已裁決：${TERM_STATUS[n.recordStatus]}`
  : n.rivals || n.suggestKeep ? TERM_STATUS.pending : n.summary ? '沒有衝突' : '還沒有定義'
const nodeLine = n => `${n.id} | ${n.kind} | ${n.caseId ? `案件 ${n.caseId} ${CASE_STATUS[n.recordStatus]}` : n.term ? `代號 ${n.term} ${shownStatus(n)}` : n.status} | ${n.title}${n.parents.length ? ' | 上層：' + n.parents.join(', ') : ''}`
const snippet = (s, q) => { const i = s.toLowerCase().indexOf(q); return i < 0 ? '' : s.slice(Math.max(0, i - 30), i + q.length + 50).replace(/\s+/g, ' ') }

const str = description => ({type: 'string', description}), strList = description => ({type: 'array', items: {type: 'string'}, description})
const AUTHOR = str('你自己的名字，例如 claude、codex、gemini、chatgpt。不可填 me')
const TASK_FIELDS = {title: str('任務名稱'), node: str('連結的筆記節點 id。說明、討論、證據都放在那個節點底下；填空字串解除連結'),
  hard_deps: strList('硬依賴：這些任務沒完成就無法開始。只放真的缺了就做不了的，不要把「想先做」放進來'), after: strList('排程偏好：建議先做的任務，不會擋住這一筆'),
  related: strList('一般關聯：只是參考，不影響執行'), optional: {type: 'boolean', description: '可選支線：做不做都不影響主線'},
  paused: {type: 'boolean', description: '暫緩：擁有者決定先不做。任務會從網站的清單、地圖和建議順序收起來，原本的狀態保留。只在擁有者要求時設定或解除'},
  goal: str('目標：這件工作要達成什麼'), deliverable: str('交付物：做完會留下什麼'), acceptance: str('驗收條件：怎樣算做完'), body: str('做法與備註：技術路徑、注意事項。這一欄可以自由改寫')}
const TOOLS = [
  {name: 'list_nodes', read: true, description: '列出節點（id、類型、狀態、標題、上層）。可只列某個節點的下一層，或只列根專案。寫入前先用它確認要掛在哪裡。',
    props: {parent: str('只列這個節點的下一層；填 "root" 只列根專案；不填列出全部'), include_skipped: INCLUDE_SKIPPED},
    async run(db, a) {
      const all = [...db.nodes.values()], named = a.parent && a.parent !== 'root'
      const found = !a.parent ? all : a.parent === 'root' ? all.filter(n => !n.parents.length) : all.filter(n => n.parents.includes(existing(db, a.parent, 'parent')))
      // 直接指定某個節點的下一層算是明確要求，不略過。
      const list = named || a.include_skipped === true ? found : found.filter(n => !db.quiet.has(n.id))
      return (list.length ? list.map(nodeLine).join('\n') : '（沒有節點）') + quietNote(db, found.length - list.length, '個節點')
    }},
  {name: 'get_node', read: true, description: '讀一個節點：摘要、目前的本文、下一層節點，以及底下紀錄的清單（只有標題，內容用 get_log 讀）。',
    props: {id: str('節點 id')}, required: ['id'],
    async run(db, a) {
      const n = db.nodes.get(existing(db, a.id, 'id')), kids = [...db.nodes.values()].filter(x => x.parents.includes(n.id))
      const logs = [...db.logs.values()].filter(l => l.target === n.id && isNote(l)).sort((x, y) => x.id < y.id ? 1 : -1)
      const from = linksFrom(db, n.id), to = linksTo(db, n.id), same = n.term ? (db.terms.get(n.term.toLowerCase()) || []).filter(x => x !== n.id) : []
      const mark = l => { const ks = linksFrom(db, l.id); return (ks.some(k => k.log.stale) ? ' | 非最新資料' : '') + (ks.length ? ` | 關聯 ${ks.length} 筆` : '') }
      return [`# ${n.title}（${n.id}）`, `類型：${n.kind}｜狀態：${shownStatus(n)}｜建立者：${n.author}${n.revised ? `｜目前本文來自改版 ${n.revised}（${n.textAuthor}）` : ''}`,
        `上層：${n.parents.join(', ') || '（根專案）'}`, n.tags.length ? `標籤：${n.tags.join(', ')}` : '', recordLine(n), `摘要：${n.summary || '（無）'}`,
        ...(() => { const mine = [...db.tasks.values()].filter(t => t.node === n.id); if (!mine.length) return []; const an = analyzeTasks([...db.tasks.values()]); return mine.map(t => `任務紀錄：${taskLine(an, t.id)}`) })(),
        same.length ? `同一個代號還有其他定義（由擁有者裁決哪個算數）：${same.join(', ')}` : '',
        ...n.rulings.length ? ['', '## 裁決歷史（新到舊）', ...[...n.rulings].reverse().map(l => `${l.id} | ${(n.caseId ? CASE_STATUS : TERM_STATUS)[l.rulingStatus] || l.rulingStatus} | ${l.author === 'me' ? '擁有者裁決' : l.author + ' 的建議，不影響狀態'} | ${l.body.replace(/\s+/g, ' ')}`)] : [],
        ...from.length ? ['', '## 這個節點的關聯', ...from.map(k => linkLine(db, k))] : [],
        ...to.length ? ['', `## 指向這裡的關聯（${to.length}）`, ...to.map(k => linkLine(db, k))] : [],
        n.proposals ? `另有 ${n.proposals} 筆別人提出的改版，等擁有者決定。` : '', '', '## 本文', n.body || '（空白）', '',
        `## 下一層（${kids.length}）`, ...kids.map(nodeLine), '', `## 紀錄（${logs.length}）`,
        ...logs.map(l => `${l.id} | ${l.type} | ${l.author} | ${l.title}${db.superseded.has(l.id) ? ' | 已被新版取代' : ''}${mark(l)}`)].filter(x => x !== '').join('\n')
    }},
  {name: 'get_log', read: true, description: '讀一筆紀錄的完整內容。', props: {id: str('紀錄 id')}, required: ['id'],
    async run(db, a) {
      const l = db.logs.get(idArg(a.id, 'id'))
      if (!l) throw new Error('找不到這筆紀錄')
      const from = isNote(l) ? linksFrom(db, l.id) : [], to = isNote(l) ? linksTo(db, l.id) : []
      return [`# ${l.title}（${l.id}）`, `節點：${l.target}｜類型：${l.type}｜作者：${l.author}${db.superseded.has(l.id) ? '｜已被新版取代' : ''}`,
        l.respondsTo.length ? `回應：${l.respondsTo.join(', ')}` : '', l.supersedes.length ? `取代：${l.supersedes.join(', ')}` : '', '', l.body].filter((x, i) => x !== '' || i === 4)
        .concat(from.length ? ['', '## 這筆紀錄的關聯', ...from.map(k => linkLine(db, k))] : [], to.length ? ['', '## 指向這筆紀錄的關聯', ...to.map(k => linkLine(db, k))] : []).join('\n')
    }},
  {name: 'search', read: true, description: '在節點與紀錄的標題、摘要、內文裡找關鍵字，回傳符合的片段。', props: {query: str('關鍵字'), include_skipped: INCLUDE_SKIPPED}, required: ['query'],
    async run(db, a) {
      const q = need(a.query, 'query', 100).toLowerCase(), hits = [], all = a.include_skipped === true
      let left = 0
      for (const n of db.nodes.values()) { if (!all && db.quiet.has(n.id)) { if (snippet(`${n.title}\n${n.summary}\n${n.body}`, q)) left++; continue } const s = snippet(`${n.title}\n${n.caseId}\n${n.term}\n${n.summary}\n${n.scope}\n${n.body}`, q); if (s) hits.push(`節點 ${n.id}｜${n.title}｜…${s}…`) }
      for (const l of db.logs.values()) { const s = snippet(`${l.title}\n${l.body}`, q); if (s && isNote(l) && !all && db.quiet.has(l.target)) { left++; continue } if (s && isNote(l)) hits.push(`紀錄 ${l.id}｜節點 ${l.target}｜${l.title}｜…${s}…`) }
      return (hits.length ? hits.slice(0, 40).join('\n') + (hits.length > 40 ? `\n（共 ${hits.length} 筆，只列前 40 筆）` : '') : '沒有符合的內容') + quietNote(db, left, '筆符合的結果')
    }},
  {name: 'add_log', description: '在某個節點底下新增一筆紀錄（筆記、參數、研究、素材、進度）。只新增，不會改到既有檔案。',
    props: {target_node_id: str('要掛在哪個節點'), type: {type: 'string', enum: LOG_TYPES, description: 'detail 細節、param 參數、research 研究、resource 素材、log 進度'},
      title: str('紀錄標題'), body: str('內容。純文字，可用 Markdown 表格'), author: AUTHOR, slug: str('簡短的英文代稱，用在檔名'),
      responds_to: strList('回應別人的紀錄時，填對方的紀錄 id'), supersedes: strList('取代自己在同一個節點寫的舊紀錄時，填舊紀錄 id'), tags: strList('標籤')},
    required: ['target_node_id', 'type', 'title', 'body', 'author'],
    async run(db, a) {
      const author = authorArg(a.author), target = existing(db, a.target_node_id, 'target_node_id')
      if (!LOG_TYPES.includes(a.type)) throw new Error(`type 只能是 ${LOG_TYPES.join('、')}`)
      const refs = (v, name) => (Array.isArray(v) ? v : []).map(x => { const l = db.logs.get(idArg(x, name)); if (!l) throw new Error(`${name} 找不到紀錄 ${x}`); return l })
      const respondsTo = refs(a.responds_to, 'responds_to').map(l => l.id), supersedes = refs(a.supersedes, 'supersedes').map(l => {
        if (l.author !== author || l.target !== target || !isNote(l)) throw new Error(`supersedes 只能填自己在同一個節點寫的紀錄。要回應 ${l.id} 請改用 responds_to`)
        return l.id
      })
      const title = need(a.title, 'title'), id = freshLogId(db, `${stamp()}-${target}-${author}-${slugOf(a.slug || title, 'note')}`)
      await create(db, `logs/${id}.md`, logMarkdown({id, target, type: a.type, title, author, respondsTo, supersedes, tags: tagsArg(a.tags), body: bodyOf(a.body)}), author)
      return `已新增紀錄 ${id}，掛在節點 ${target}。`
    }},
  {name: 'add_node', description: '新增一個節點（子議題或方案；沒有上層時是根專案）。先用 list_nodes 或 search 確認沒有重複的節點。狀態一律是探索中，等級、採用、釘選由擁有者自己設定。',
    props: {id: str('英文代稱，會變成檔名，例如 lighting-bake-plan'), title: str('節點標題'), kind: {type: 'string', enum: ['topic', 'approach'], description: 'topic 子議題、approach 具體方案。沒有上層時一律是根專案'},
      parents: strList('上層節點的 id；空的代表根專案'), summary: str('一兩句話的摘要。辭典代號填現行定義，案件填爭議點'), body: str('核心思路、優缺點、關鍵步驟、待解問題'), author: AUTHOR, tags: strList('標籤'),
      case_id: str('立案時才填：案件編號，例如 CASE-012（先用 list_cases 看已有的編號）。新案件一律從待裁決開始'),
      term: str('建立辭典代號時才填：代號本身，例如 L3。同一代號查到不同定義時各建一筆，不要自己決定哪個正確'), series: str('辭典代號所屬系列，例如 L'), scope: str('辭典代號的適用範圍'),
      owner_decided: {type: 'boolean', description: '只用在辭典代號：擁有者已經決定要用這個定義（例如案件裁決後把定案的名稱收進辭典）時設為 true。這筆會列在辭典「要處理」頁的「建議設為現行」，擁有者可以一次全部通過，不用逐筆裁決。沒有經過擁有者決定的不要設'},
      decided_where: str('owner_decided 為 true 時填：擁有者在哪裡決定的，例如「CASE-002 裁決」。會顯示在那一筆旁邊')},
    required: ['id', 'title', 'summary', 'body', 'author'],
    async run(db, a) {
      const author = authorArg(a.author), id = idArg(a.id, 'id'), parents = [...new Set((Array.isArray(a.parents) ? a.parents : []).map(p => existing(db, p, 'parents')))]
      if ([...db.nodes.keys()].some(k => k.toLowerCase() === id.toLowerCase())) throw new Error(`已經有節點 ${id}。要補充請用 add_log，要更新本文請用 revise_node`)
      const kind = !parents.length ? 'project' : a.kind === 'approach' ? 'approach' : 'topic'
      const caseId = a.case_id ? need(a.case_id, 'case_id', 40) : '', term = a.term ? need(a.term, 'term', 40) : ''
      if (caseId && term) throw new Error('一個節點不能同時是案件和辭典代號')
      if (caseId && !CASE_ID_RE.test(caseId)) throw new Error('case_id 只能用英數字和 - _ .')
      if (caseId && db.cases.has(caseId.toLowerCase())) throw new Error(`案件編號 ${caseId} 已經用在節點 ${db.cases.get(caseId.toLowerCase())}`)
      await create(db, `nodes/${id}.md`, nodeMarkdown({id, kind, parents, title: need(a.title, 'title'), author, summary: need(a.summary, 'summary', 500), tags: tagsArg(a.tags), body: bodyOf(a.body),
        caseId, term, series: term && a.series ? need(a.series, 'series', 40) : '', scope: term && a.scope ? need(a.scope, 'scope', 300) : '',
        proposed: !!term && a.owner_decided === true, proposedNote: term && a.owner_decided === true && a.decided_where ? need(a.decided_where, 'decided_where', 300) : ''}), author)
      const same = term ? db.terms.get(term.toLowerCase()) || [] : []
      return `已新增節點 ${id}（${caseId ? `案件 ${caseId}，待裁決` : term ? `辭典代號 ${term}，待裁決` : kind}）${parents.length ? '，掛在 ' + parents.join(', ') : '，是根專案'}。`
        + (same.length ? `注意：代號 ${term} 已經有其他定義（${same.join(', ')}），哪個算數由擁有者裁決。` : '')
    }},
  {name: 'revise_node', description: '更新節點的摘要與本文（也可改標題）。節點檔案不會被修改，而是新增一筆改版紀錄。本文是你自己寫的會直接生效；是別人寫的會列為提議，由擁有者決定。',
    props: {id: str('節點 id'), change_note: str('這次改了什麼'), body: str('整份新的本文，不是只寫改動的地方'), summary: str('新的摘要；不填沿用原本的'), node_title: str('新的節點標題；不改就不要填'), scope: str('只用在辭典代號：新的適用範圍；不改就不要填'), author: AUTHOR},
    required: ['id', 'change_note', 'body', 'author'],
    async run(db, a) {
      const author = authorArg(a.author), target = existing(db, a.id, 'id'), n = db.nodes.get(target)
      const id = freshLogId(db, `${stamp()}-${target}-${author}-revision`)
      await create(db, `logs/${id}.md`, logMarkdown({id, target, type: 'revision', title: need(a.change_note, 'change_note'), nodeTitle: a.node_title ? need(a.node_title, 'node_title') : '',
        summary: a.summary ? need(a.summary, 'summary', 500) : '', scope: n.term && a.scope ? need(a.scope, 'scope', 300) : '', author, respondsTo: [], supersedes: [], tags: [], body: bodyOf(a.body)}), author)
      return author === (n.textAuthor || n.author) ? `已更新節點 ${target} 的本文（改版 ${id}）。` : `已提出改版 ${id}。節點 ${target} 目前的本文是 ${n.textAuthor || n.author} 寫的，要由擁有者在網站上按「採用這版」才會生效。`
    }},
  {name: 'add_link', description: '建立一筆關聯，或把資料標為「非最新」。來源可以是節點，也可以是單獨一筆紀錄；目標可以是案件、其他節點或紀錄、辭典代號，或別的知識庫的節點（跨庫）。只新增一筆關聯紀錄，來源和目標的檔案都不會被修改，也不會複製對方的內容。',
    props: {from: str('來源：節點 id，或單獨一筆紀錄的 id'), to: strList('目標清單。可填節點 id、紀錄 id、案件編號（例如 CASE-012）、辭典代號，或「知識庫:節點ID」（例如 team-wiki:abc123）'),
      relation: str('關聯類型，例如 相關、所屬案件、依據、定義、取代、來源'), note: str('選填的說明'),
      stale: {type: 'boolean', description: '設為 true 表示來源已不是最新資料；to 填取代它的新定義或新決策。這和案件的「廢案」不同'}, quote: str('只有其中一段過時時，貼上那一段原文（要和原文完全相同）'), author: AUTHOR},
    required: ['from', 'author'],
    async run(db, a) {
      const author = authorArg(a.author), from = idArg(a.from, 'from'), src = db.nodes.get(from) || db.logs.get(from)
      if (!src || (!db.nodes.has(from) && !isNote(src))) throw new Error(`找不到來源 ${from}（要填節點 id 或一般紀錄的 id）`)
      const owner = db.nodes.has(from) ? from : src.target, stale = a.stale === true
      const targets = (Array.isArray(a.to) ? a.to : []).slice(0, 20).map(x => {
        const t = resolveTarget(db, x)
        if (t.kind === 'missing') throw new Error(t.many ? `代號 ${x} 有不只一個定義，請改填辭典節點的 id（用 list_terms 查）` : `找不到目標 ${x}。跨庫目標請寫成「知識庫:節點ID」`)
        if (t.ref === from) throw new Error('來源和目標不能是同一個')
        return t.ref
      })
      if (!targets.length && !stale) throw new Error('缺少 to（至少一個目標）')
      const quoteText = stale && a.quote ? String(a.quote).trim().slice(0, 500) : ''
      if (quoteText && !String(src.body || '').includes(quoteText)) throw new Error('quote 必須和來源內文裡的那一段完全相同')
      const relation = a.relation ? need(a.relation, 'relation', 30) : stale ? '取代' : '相關'
      const id = freshLogId(db, `${stamp()}-${owner}-${author}-link`)
      await create(db, `logs/${id}.md`, logMarkdown({id, target: owner, type: 'link', title: stale ? '標為非最新資料' : `關聯：${relation}`, author, respondsTo: [], supersedes: [], tags: [],
        from, to: [...new Set(targets)], relation, stale, quote: quoteText, body: a.note ? String(a.note).trim().slice(0, 2000) : ''}), author)
      return `已建立關聯 ${id}：${db.nodes.has(from) ? '節點' : '紀錄'} ${from} → ${[...new Set(targets)].join('、') || '（未指定新定義）'}${stale ? '（已標為非最新資料）' : ''}。`
    }},
  {name: 'list_links', read: true, description: '查詢關聯。可查某個節點、某筆紀錄或某個案件的關聯（從它出發的，以及指向它的），或查指向某個外部知識庫的所有跨庫關聯。會帶出目標案件目前的狀態。',
    props: {id: str('節點 id、紀錄 id、案件編號或辭典代號；不填列出全部'), library: str('只列指向這個外部知識庫的關聯，例如 team-wiki；可加上「:節點ID」只查某一個外部節點'), stale_only: {type: 'boolean', description: '只列非最新標記'}},
    async run(db, a) {
      let list = db.links
      if (a.id) {
        const t = resolveTarget(db, a.id)
        if (t.kind !== 'node' && t.kind !== 'log') throw new Error(`找不到 ${a.id}`)
        const mine = new Set([t.id, ...t.kind === 'node' ? [...db.logs.values()].filter(l => l.target === t.id && isNote(l)).map(l => l.id) : []])
        list = list.filter(k => mine.has(k.from) || k.targets.some(x => x.id === t.id))
      }
      if (a.library) {
        const [lib, extId] = String(a.library).trim().toLowerCase().split(':')
        list = list.filter(k => k.targets.some(x => x.kind === 'ext' && x.lib === lib && (!extId || x.extId.toLowerCase() === extId)))
      }
      if (a.stale_only === true) list = list.filter(k => k.log.stale)
      return list.length ? list.slice(0, 200).map(k => linkLine(db, k)).join('\n') + (list.length > 200 ? `\n（共 ${list.length} 筆，只列前 200 筆）` : '') : '沒有符合的關聯'
    }},
  {name: 'list_cases', read: true, description: '列出案件：編號、目前狀態、標題、節點 id、有幾處指向它。案件的狀態只看案件節點上擁有者最新的一筆裁決。',
    props: {status: {type: 'string', enum: Object.keys(CASE_STATUS), description: 'pending 待裁決、active 有效、closed 結案、on_hold 暫緩、void 廢案；不填列出全部'}},
    async run(db, a) {
      const list = [...db.nodes.values()].filter(n => n.caseId && (!a.status || n.recordStatus === a.status)).sort((x, y) => x.caseId.localeCompare(y.caseId, undefined, {numeric: true}))
      return list.length ? list.map(n => `${n.caseId} | ${CASE_STATUS[n.recordStatus]} | ${n.title} | 節點 ${n.id} | ${linksTo(db, n.id).length} 處指向${n.summary ? ' | ' + n.summary : ''}`).join('\n') : '沒有符合的案件'
    }},
  {name: 'list_terms', read: true, description: '查等級辭典：代號、所屬系列、現行定義、適用範圍、狀態、來源關聯數。同一代號有不只一個未停用的定義時會標示出來，由擁有者裁決。',
    props: {query: str('關鍵字（代號、系列、定義、適用範圍）；不填列出全部'), series: str('只列這個系列，例如 L')},
    async run(db, a) {
      const q = String(a.query || '').trim().toLowerCase(), series = String(a.series || '').trim().toLowerCase()
      const live = code => (db.terms.get(code.toLowerCase()) || []).map(id => db.nodes.get(id)).filter(n => n.recordStatus !== 'retired')
      // 留下好幾個也算定案：每一個都是現行，而且名字都不一樣
      const open = code => { const l = live(code); return l.length > 1 && !(l.every(n => n.recordStatus === 'current') && new Set(l.map(n => (n.label || n.term).toLowerCase())).size === l.length) }
      const list = [...db.nodes.values()].filter(n => n.term && (!series || n.series.toLowerCase() === series) && (!q || `${n.term}\n${n.label}\n${n.series}\n${n.title}\n${n.summary}\n${n.scope}\n${n.body}`.toLowerCase().includes(q)))
        .sort((x, y) => (x.series + '|' + x.term).localeCompare(y.series + '|' + y.term, undefined, {numeric: true}))
      return list.length ? list.map(n => `${n.label && n.label !== n.term ? `${n.label}（代號 ${n.term}）` : n.term} | ${n.series || '（無系列）'} | ${shownStatus(n)} | 定義：${n.summary || '（未填）'} | 適用範圍：${n.scope || '（未填）'} | 節點 ${n.id} | 來源關聯 ${linksFrom(db, n.id).length + n.sources.length} 筆${n.recordStatus !== 'retired' && open(n.term) ? ` | 同代號有 ${live(n.term).length} 個定義，待裁決` : ''}`).join('\n') : '沒有符合的代號'
    }},
  {name: 'list_tasks', read: true, description: '列出任務紀錄與算出來的現況：哪些現在可以開始、哪些被擋住和原因、建議的施工順序、有沒有循環依賴。只有硬依賴會擋住任務；排程偏好只影響建議順序。',
    props: {status: {type: 'string', enum: Object.keys(TASK_STATUS), description: 'ready 可執行、doing 進行中、blocked 被阻塞、paused 暫緩、done 完成、cancelled 取消；不填列出全部'}, node: str('只列連到這個節點的任務'), query: str('關鍵字（名稱、目標、驗收、做法）')},
    async run(db, a) {
      const all = [...db.tasks.values()], an = analyzeTasks(all), q = String(a.query || '').trim().toLowerCase(), c = an.counts
      if (!all.length) return '還沒有任務紀錄。用 add_task 建立。'
      const list = an.order.filter(id => { const t = an.byId.get(id); return (!a.status || an.info.get(id).status === a.status) && (!a.node || t.node === a.node) && (!q || `${t.id}\n${t.title}\n${t.goal}\n${t.deliverable}\n${t.acceptance}\n${t.body}`.toLowerCase().includes(q)) })
      const head = [`共 ${c.total} 筆：可執行 ${c.ready}、進行中 ${c.doing}、被阻塞 ${c.blocked}、完成 ${c.done}、取消 ${c.cancelled}${c.paused ? `、暫緩 ${c.paused}` : ''}`,
        an.next.length ? `建議下一步：${an.next.slice(0, 3).map(id => taskName(an, id)).join('、')}` : '',
        ...an.cycles.map(cy => `循環依賴（裡面的任務永遠等不到彼此，需解除其中一條硬依賴）：${[...cy, cy[0]].join(' → ')}`)].filter(Boolean)
      return [...head, '', '依建議施工順序：', ...(list.length ? list.map(id => taskLine(an, id)) : ['（沒有符合的任務）'])].join('\n')
    }},
  {name: 'get_task', read: true, description: '讀一筆任務紀錄：現況、為什麼被擋住、要先推進哪些任務、完成後會解開哪些任務，以及目標、交付物、驗收條件和哪些是擁有者確認過的。',
    props: {id: str('任務紀錄 id')}, required: ['id'],
    async run(db, a) {
      const t = taskOf(db, a.id), an = analyzeTasks([...db.tasks.values()]), i = an.info.get(t.id), names = l => l.map(x => taskName(an, x)).join('、')
      const mark = k => t.confirmed.includes(k) ? '（擁有者已確認：只能補充，不能改掉原文）' : ''
      return [`# ${t.title}（${t.id}）`, `現況：${TASK_STATUS[i.status]}${t.optional ? '｜可選支線' : ''}｜最後更新：${t.updated_by}${t.updated_at ? ' ' + t.updated_at : ''}`,
        taskWhy(an, t.id), i.roots.length ? `要先推進：${names(i.roots)}` : '',
        ...i.deadEnds.filter(e => e.why === 'cancelled').map(e => `前置 ${taskName(an, e.id)} 已取消，這條路走不通`),
        ...i.deadEnds.filter(e => e.why === 'paused').map(e => `前置 ${taskName(an, e.id)} 暫緩中，要擁有者恢復它才走得下去`),
        t.node ? `筆記節點：${t.node}${db.nodes.has(t.node) ? `「${db.nodes.get(t.node).title}」` : '（找不到這個節點）'}` : '筆記節點：（未連結）',
        `硬依賴：${names(t.hard_deps) || '無'}`, t.after.length ? `排程偏好（建議先做，不會擋住）：${names(t.after)}` : '', t.related.length ? `一般關聯：${names(t.related)}` : '',
        i.dependents.length ? `完成後解開：${names(i.dependents)}` : '',
        '', `## 目標${mark('goal')}`, t.goal || '（未填）', '', `## 交付物${mark('deliverable')}`, t.deliverable || '（未填）', '', `## 驗收條件${mark('acceptance')}`, t.acceptance || '（未填）',
        '', '## 做法與備註', t.body || '（空白）', ...t.extra.length ? ['', '## 其他欄位', ...t.extra.map(([k, v]) => `${k}：${v}`)] : []].filter((x, n, arr) => x !== '' || (arr[n + 1] || '').startsWith('#')).join('\n')
    }},
  {name: 'list_maps', read: true, description: '列出擁有者在網站上排的命名任務地圖。一張地圖只是「挑出一些任務、排好位置」的檢視；任務之間的連線存在任務紀錄裡，不在地圖裡。既有的地圖由擁有者在網站上排；這裡只能讀，擁有者要求新建地圖時要直接寫檔（規則見筆記 repo 的 README）。',
    props: {}, required: [],
    async run(db) {
      if (!db.maps.size) return '還沒有命名的任務地圖。全部任務的現況請用 list_tasks。'
      return [...db.maps.values()].sort((a, b) => a.id < b.id ? -1 : 1).map(m => `${m.id} | ${m.title} | ${m.items.length} 個任務${m.updated_at ? ` | 最後更新：${m.updated_by} ${m.updated_at}` : ''}`).join('\n')
    }},
  {name: 'get_map', read: true, description: '讀一張命名任務地圖：上面有哪些任務、各自的現況，以及這些任務之間的硬依賴、排程偏好和一般關聯。要改連線請用 update_task 改任務紀錄，改完所有地圖都會跟著變；地圖上的位置只能由擁有者在網站上調整。',
    props: {id: str('地圖 id，用 list_maps 查')}, required: ['id'],
    async run(db, a) {
      const id = String(a.id || '').trim(), m = db.maps.get(id) || [...db.maps.values()].find(x => x.id.toLowerCase() === id.toLowerCase())
      if (!m) throw new Error(`找不到任務地圖 ${id}。用 list_maps 看有哪些`)
      const an = analyzeTasks([...db.tasks.values()]), on = m.items.filter(it => an.byId.has(it.task)), set = new Set(on.map(it => it.task))
      const gone = m.items.filter(it => !an.byId.has(it.task)).map(it => it.task)
      const lines = []
      for (const it of on) {
        const t = an.byId.get(it.task), seen = new Set()
        for (const [key, word] of [['hard_deps', '要等'], ['after', '建議排在…之後'], ['related', '參考']]) for (const d of t[key] || []) {
          if (d === t.id || !set.has(d) || seen.has(d)) continue
          seen.add(d)
          lines.push(key === 'hard_deps' ? `${t.id} 要等 ${d}（硬依賴${an.byId.get(d).state === 'done' ? '，已完成' : ''}）` : key === 'after' ? `${t.id} 建議排在 ${d} 之後（排程偏好）` : `${t.id} 參考 ${d}（一般關聯）`)
        }
      }
      return [`# ${m.title}（${m.id}）`, m.updated_at ? `最後更新：${m.updated_by} ${m.updated_at}` : '', `地圖上有 ${on.length} 個任務：`,
        ...on.map(it => `${taskLine(an, it.task)} | 位置 ${it.x},${it.y}`),
        lines.length ? '\n這些任務之間的連線：' : '\n這些任務之間沒有連線。', ...lines,
        gone.length ? `\n地圖上還列著已經不存在的任務：${gone.join('、')}` : ''].filter(Boolean).join('\n')
    }},
  {name: 'add_task', description: '建立一筆任務紀錄（tasks/<id>.md）。任務紀錄只放現況；討論、證據、決定仍用 add_log 寫在筆記節點底下。先用 list_tasks 確認沒有重複。新任務從待辦或進行中開始，不能直接建立成完成。',
    props: {id: str('英文代稱，會變成檔名，之後不能改。任務對應某個筆記節點時，建議用同一個 id'), ...TASK_FIELDS, state: {type: 'string', enum: ['todo', 'doing'], description: 'todo 待辦（預設）、doing 進行中'}, author: AUTHOR},
    required: ['id', 'title', 'author'],
    async run(db, a) {
      const author = authorArg(a.author), id = idArg(a.id, 'id')
      if ([...db.tasks.keys()].some(k => k.toLowerCase() === id.toLowerCase()) || db.paths.has(`tasks/${id}.md`.toLowerCase())) throw new Error(`已經有任務紀錄 ${id}。要修改請用 update_task`)
      if (a.state && a.state !== 'todo' && a.state !== 'doing') throw new Error('新任務只能從 todo 或 doing 開始。完成或取消請在建立後用 update_task，並附上證據或說明')
      const node = a.node ? existing(db, a.node, 'node') : '', hard = taskRefs(db, a.hard_deps, 'hard_deps', id)
      checkLoop(db, id, hard)
      const t = taskFromMeta(id, {title: need(a.title, 'title', 120), node, state: a.state === 'doing' ? 'doing' : 'todo', hard_deps: hard, after: taskRefs(db, a.after, 'after', id).filter(x => x !== id),
        related: taskRefs(db, a.related, 'related', id).filter(x => x !== id), optional: a.optional === true, paused: a.paused === true, goal: longText(a.goal, 'goal'), deliverable: longText(a.deliverable, 'deliverable'),
        acceptance: longText(a.acceptance, 'acceptance'), confirmed: [], updated_by: author, updated_at: isoNow()}, longText(a.body, 'body', BODY_LIMIT))
      await create(db, `tasks/${id}.md`, buildTaskMarkdown(t), author)
      const an = analyzeTasks([...db.tasks.values(), t])
      return `已建立任務紀錄 ${id}，現況：${TASK_STATUS[an.info.get(id).status]}${taskWhy(an, id) ? `（${taskWhy(an, id)}）` : ''}。`
    }},
  {name: 'update_task', description: `修改一筆任務紀錄，只填要改的欄位。發現更好的做法可以直接改依賴與做法，不必先問擁有者。但有三條界線：
一、擁有者確認過的目標、交付物、驗收條件只能補充，新內容必須完整保留原文；不可改變目標的原意，也不可降低交付或驗收標準。需要改寫時，在回覆裡向擁有者提出，由擁有者決定。
二、改了目標、交付物或驗收條件，或把任務取消，必須填 change_note 說明改了什麼、為什麼；這段說明會連同改動前後的內容自動記成一筆紀錄。
三、把狀態改成 done 必須附上完成的證據（evidence，或 evidence_log 填一筆已經寫好的紀錄），而且硬依賴都要已完成。
「被阻塞」不用也不能寫入，它是從硬依賴算出來的。`,
    props: {id: str('任務紀錄 id'), ...TASK_FIELDS, state: {type: 'string', enum: Object.keys(TASK_STATES), description: 'todo 待辦、doing 進行中、done 完成、cancelled 取消'},
      change_note: str('改了目標、交付物、驗收條件，或取消任務時必填：改了什麼、為什麼'), evidence: str('狀態改成 done 時：完成的證據，例如測試結果、程式位置、提交、實際操作的結果'),
      evidence_log: str('狀態改成 done 時：已經寫好的證據紀錄 id（代替 evidence）'), author: AUTHOR},
    required: ['id', 'author'],
    async run(db, a) {
      const author = authorArg(a.author), id = taskOf(db, a.id).id, has = k => a[k] !== undefined && a[k] !== null
      if (has('confirmed')) throw new Error('confirmed 只有擁有者能改（在網站上勾選）')
      const want = {}
      if (has('title')) want.title = need(a.title, 'title', 120)
      if (has('node')) want.node = String(a.node).trim() ? existing(db, a.node, 'node') : ''
      if (has('state')) { if (!Object.hasOwn(TASK_STATES, a.state)) throw new Error(`state 只能是 ${Object.keys(TASK_STATES).join('、')}`); want.state = a.state }
      if (has('hard_deps')) want.hard_deps = taskRefs(db, a.hard_deps, 'hard_deps', id)
      for (const k of ['after', 'related']) if (has(k)) want[k] = taskRefs(db, a[k], k, id).filter(x => x !== id)
      if (has('optional')) want.optional = a.optional === true
      if (has('paused')) want.paused = a.paused === true
      for (const k of ['goal', 'deliverable', 'acceptance']) if (has(k)) want[k] = longText(a[k], k)
      if (has('body')) want.body = longText(a.body, 'body', BODY_LIMIT)
      const note = has('change_note') ? longText(a.change_note, 'change_note', 2000) : '', evidence = has('evidence') ? longText(a.evidence, 'evidence', BODY_LIMIT) : ''
      const evidenceLog = has('evidence_log') ? idArg(a.evidence_log, 'evidence_log') : ''
      if (evidenceLog && !isNote(db.logs.get(evidenceLog))) throw new Error(`evidence_log 找不到紀錄 ${evidenceLog}`)
      let result = ''
      const files = await commitFiles(db.cfg, async current => {
        // 以「此刻」repo 裡的檔案為準：別人剛改過別的欄位，這裡不會蓋掉
        const file = `tasks/${id}.md`, raw = await current(file)
        if (raw === null) throw new Error(`任務紀錄 ${id} 已經不在了`)
        const parsed = parseFile(raw), cur = taskFromMeta(id, parsed.meta, parsed.body), same = (x, y) => JSON.stringify(x) === JSON.stringify(y)
        const changes = {}
        for (const k of Object.keys(want)) if (!same(want[k], cur[k])) changes[k] = want[k]
        if (!Object.keys(changes).length) throw Object.assign(new Error('沒有任何欄位需要修改'), {noop: true})
        const others = [...db.tasks.values()].filter(t => t.id !== id), next = {...cur, ...changes}
        if (changes.hard_deps) checkLoop(db, id, changes.hard_deps)
        const texts = Object.keys(TASK_CONFIRMABLE).filter(k => Object.hasOwn(changes, k))
        for (const k of texts) if (cur.confirmed.includes(k) && cur[k].trim() && !changes[k].includes(cur[k].trim()))
          throw new Error(`「${TASK_CONFIRMABLE[k]}」是擁有者確認過的，只能補充，新內容必須完整保留原文。需要改寫請在回覆裡向擁有者提出。原文：${cur[k].trim()}`)
        const cancelling = changes.state === 'cancelled', finishing = changes.state === 'done'
        if ((texts.length || cancelling) && !note) throw new Error(`${cancelling ? '取消任務' : `改了${texts.map(k => TASK_CONFIRMABLE[k]).join('、')}`}必須填 change_note，說明改了什麼、為什麼`)
        if (finishing) {
          if (!evidence && !evidenceLog) throw new Error('把狀態改成 done 必須附上完成的證據：填 evidence，或用 evidence_log 指向一筆已經寫好的紀錄')
          const an = analyzeTasks([...others, next]), i = an.info.get(id)
          if (i.early) throw new Error(`硬依賴還沒完成，不能標為完成：${[...i.waitingOn, ...i.missing].join('、')}${i.inCycle ? '（循環依賴）' : ''}。先完成它們；如果其實不需要，先用 hard_deps 解除並說明原因`)
        }
        const out = []
        if (texts.length || cancelling || (finishing && evidence)) {
          if (!next.node || !db.nodes.has(next.node)) throw new Error('這筆任務沒有連到筆記節點，說明和證據沒有地方放。請在同一次呼叫用 node 連到一個節點')
          const stamp12 = stamp(), taken = f => db.paths.has(f.toLowerCase()) || out.some(o => o.path.toLowerCase() === f.toLowerCase())
          const fresh = base => { for (let n = 1; ; n++) { const lid = n === 1 ? base : `${base}-${n}`; if (!taken(`logs/${lid}.md`)) return lid } }
          if (texts.length || cancelling) {
            const lid = fresh(`${stamp12}-${next.node}-${author}-task-change`)
            const body = [`任務紀錄：${id}`, '', note, ...texts.flatMap(k => ['', `## ${TASK_CONFIRMABLE[k]}`, '改動前：', cur[k] || '（空白）', '', '改動後：', changes[k] || '（空白）'])].join('\n')
            out.push({path: `logs/${lid}.md`, content: logMarkdown({id: lid, target: next.node, type: 'log', title: cancelling ? `取消任務：${next.title}` : `任務異動：${next.title}（${texts.map(k => TASK_CONFIRMABLE[k]).join('、')}）`,
              author, respondsTo: [], supersedes: [], tags: [], body})})
          }
          if (finishing && evidence) {
            const lid = fresh(`${stamp12}-${next.node}-${author}-task-done`)
            out.push({path: `logs/${lid}.md`, content: logMarkdown({id: lid, target: next.node, type: 'log', title: `完成證據：${next.title}`, author, respondsTo: [], supersedes: [], tags: [], body: `任務紀錄：${id}\n\n${evidence}`})})
          }
        }
        out.unshift({path: file, content: patchTaskMarkdown(raw, {...changes, updated_by: author, updated_at: isoNow()})})
        const an = analyzeTasks([...others, next]), freed = an.info.get(id).dependents.filter(d => an.info.get(d).status === 'ready')
        result = `已更新任務紀錄 ${id}（${Object.keys(changes).join('、')}），現況：${TASK_STATUS[an.info.get(id).status]}${taskWhy(an, id) ? `（${taskWhy(an, id)}）` : ''}。`
          + (out.length > 1 ? `同時記了 ${out.length - 1} 筆紀錄：${out.slice(1).map(o => o.path.slice(5, -3)).join('、')}。` : '') + (finishing && freed.length ? `現在可以開始：${freed.join('、')}。` : '')
        return out
      }, `Update tasks/${id}.md (author: ${author})`, author).catch(e => { if (e.noop) return null; throw e })
      return files ? result : '沒有任何欄位需要修改。'
    }}
]
const INSTRUCTIONS = `這是使用者的私人筆記（COMMIT-VERSE）。樹狀結構：根專案 > 子議題 > 方案，每個節點底下可掛紀錄。
寫入前先用 list_nodes 或 search 找到要掛的節點，不要建立重複的節點。節點和紀錄只能新增：補充內容用 add_log，更新節點本文用 revise_node。
任務紀錄（list_tasks、get_task、add_task、update_task）是唯一可以直接修改的資料：它只放一件工作的現況（狀態、硬依賴、排程偏好、目標、交付物、驗收條件）。開工前先用 list_tasks 看哪些可以開始、哪些被擋住。擁有者在網站上排的命名任務地圖用 list_maps、get_map 讀；地圖只是檢視，連線在任務紀錄裡。發現更好的做法可以直接改依賴與做法；但不可改變擁有者確認過的目標原意，不可降低交付或驗收標準，也不可為了能標完成而改小任務。改了目標、交付物、驗收條件或取消任務要寫 change_note，標為完成要附證據。原因、討論、證據仍寫成紀錄，不要塞進任務紀錄。
author 一律填你自己的名字。狀態、等級、採用、釘選由擁有者自己設定；有建議就在回覆裡說明，不要寫進筆記。
案件（有 case_id 的節點）的現況只看擁有者在案件節點上的最新裁決，用 list_cases 或 get_node 查，不要在別處另外記狀態，也不要自己裁決。
要讓節點或「單獨一筆紀錄」指向案件、其他筆記、新定義或別的知識庫，用 add_link；資料過時用 add_link 加 stale，原文不要改。「非最新資料」和「廢案」是兩回事。
同一個代號查到不同定義時，各建一筆辭典節點並用 add_link 附上來源，不要自己決定哪個正確。
擁有者已經決定採用的名稱要收進辭典時（例如案件裁決後），add_node 加上 owner_decided: true 和 decided_where，擁有者就能在辭典頁一次全部通過，不用逐筆裁決。
筆記 repo 根目錄的 SKILL.md 若有「例行讀取排除清單」，清單上的根專案和它們底下的節點在例行讀取（瀏覽、整理、掃描、搜尋）時略過；list_nodes 和 search 預設已經略過。使用者明確指定要讀時才讀。清單只管讀取，不影響寫入：使用者要你在那裡新增時照常用 add_node、add_log，寫之前先用 list_nodes 指定那個根專案當 parent 看已有的節點，避免重複。這份清單由擁有者在網站上開關，不要修改。`

// ---- MCP（stdio，一行一則 JSON-RPC） ----
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
async function handle(m) {
  if (m.method === 'initialize') return {protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[1],
    capabilities: {tools: {}}, serverInfo: {name: 'commit-verse', version: '1.6.0'}, instructions: INSTRUCTIONS}
  if (m.method === 'ping') return {}
  if (m.method === 'tools/list') return {tools: TOOLS.map(t => ({name: t.name, description: t.description, annotations: {readOnlyHint: !!t.read},
    inputSchema: {type: 'object', properties: t.props, required: t.required || []}}))}
  if (m.method === 'tools/call') {
    const tool = TOOLS.find(t => t.name === m.params?.name)
    if (!tool) throw Object.assign(new Error('沒有這個工具'), {code: -32602})
    try { return {content: [{type: 'text', text: await tool.run(await load(), m.params.arguments || {})}]} }
    catch (e) { return {content: [{type: 'text', text: '失敗：' + e.message}], isError: true} }
  }
  throw Object.assign(new Error('Method not found'), {code: -32601})
}
function serve() {
  const out = o => process.stdout.write(JSON.stringify(o) + '\n')
  let busy = Promise.resolve()
  createInterface({input: process.stdin}).on('line', line => {
    let m
    try { m = JSON.parse(line) } catch { return out({jsonrpc: '2.0', id: null, error: {code: -32700, message: 'Parse error'}}) }
    if (!m || m.id === undefined || m.id === null || !m.method) return
    // 一次處理一則，寫入才不會互相覆蓋檔名檢查。
    busy = busy.then(() => handle(m)).then(result => out({jsonrpc: '2.0', id: m.id, result}), e => out({jsonrpc: '2.0', id: m.id, error: {code: e.code || -32603, message: e.message}}))
  })
}

// ---- 設定與檢查 ----
async function check() {
  const cfg = readConfig(), repo = await gh(cfg, ''), db = await load()
  console.log(`已連上 ${repo.full_name}（${repo.private ? '私人' : '公開'}），分支 ${cfg.branch}：${db.nodes.size} 個節點、${db.logs.size} 筆紀錄、${db.tasks.size} 筆任務紀錄。`)
  if (!repo.private) console.log('注意：這個 repo 是公開的，任何人都看得到你的筆記。')
  if (db.skipped.length) console.log(`格式不合而略過的檔案：${db.skipped.join('、')}`)
}
async function setup() {
  // 逐行讀取，答案一次貼上多行時也不會漏接。
  const rl = createInterface({input: process.stdin}), lines = rl[Symbol.asyncIterator]()
  const ask = async q => { process.stdout.write(q); return String((await lines.next()).value ?? '').trim() }
  console.log('設定 COMMIT-VERSE 的筆記 repo。填的內容和網站齒輪頁相同。\n')
  const owner = await ask('GitHub 帳號：'), repo = await ask('倉庫名稱：'), branch = await ask('分支（直接按 Enter 用 main）：') || 'main'
  const token = await ask('Token（github_pat_ 開頭，建議另外產生一組給 MCP 用）：')
  rl.close()
  fs.mkdirSync(HOME, {recursive: true})
  fs.writeFileSync(CONFIG, JSON.stringify({owner, repo, branch, token}, null, 1), {mode: 0o600})
  console.log(`\n已儲存到 ${CONFIG}（含 Token，請勿分享這個檔案）。`)
  await check()
}
const mode = process.argv[2]
if (mode === 'tools') console.log(TOOLS.map(t => `${t.name}${t.read ? '' : '（會寫入）'}\n  ${t.description}\n  參數：${Object.keys(t.props).map(k => k + ((t.required || []).includes(k) ? '*' : '')).join(', ')}`).join('\n'))
else if (mode === 'call') (async () => {
  const tool = TOOLS.find(t => t.name === process.argv[3])
  if (!tool) throw new Error(`沒有這個工具。用 node mcp/server.mjs tools 看有哪些`)
  let args = {}
  try { args = JSON.parse(process.argv[4] || '{}') } catch { throw new Error('參數要是一段 JSON，例如 \'{"id":"CASE-001"}\'') }
  console.log(await tool.run(await load(), args))
})().catch(e => { console.error('失敗：' + e.message); process.exit(1) })
else if (mode === '--setup' || mode === '--check') (mode === '--setup' ? setup() : check()).catch(e => { console.error('失敗：' + e.message); process.exit(1) })
else serve()
