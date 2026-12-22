#!/usr/bin/env node
// COMMIT-VERSE 的 MCP 伺服器：讓 AI 用工具查詢與寫入筆記 repo，寫入規則與網站一致（只增不改）。
// 不需要安裝任何套件。用法見 README「用 MCP 讓 AI 讀寫筆記」。
//   node mcp/server.mjs --setup   設定筆記 repo 與 Token（只需一次）
//   node mcp/server.mjs --check   測試連線
//   node mcp/server.mjs           由 AI 工具啟動（stdio）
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
    return {...common, parents, kind: !parents.length ? 'project' : meta.kind === 'approach' ? 'approach' : 'topic',
      status: ['active', 'exploring', 'adopted', 'parked'].includes(meta.status) ? meta.status : 'exploring', summary: text(meta.summary)}
  }
  const target = text(meta.target_node_id).trim()
  if (!ID_RE.test(target)) throw new Error('缺少 target_node_id')
  return {...common, target, type: [...LOG_TYPES, 'revision'].includes(meta.type) ? meta.type : 'detail',
    summary: text(meta.summary).trim(), nodeTitle: text(meta.node_title).trim(), respondsTo: idList(meta.responds_to), supersedes: idList(meta.supersedes)}
}
const quote = v => JSON.stringify(String(v ?? ''))
const tagList = tags => `[${(tags || []).map(t => String(t).replace(/[\[\],"']/g, ' ').replace(/(^|\s)#+/g, '$1').replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ')}]`
const nodeMarkdown = n => ['---', `id: ${n.id}`, `kind: ${n.kind}`, 'parents:' + (n.parents.length ? '\n' + n.parents.map(p => `  - ${p}`).join('\n') : ' []'),
  `title: ${quote(n.title)}`, 'status: exploring', `author: ${n.author}`, `summary: ${quote(n.summary)}`, `tags: ${tagList(n.tags)}`, '---', n.body].join('\n').trim() + '\n'
const logMarkdown = l => ['---', `id: ${l.id}`, `target_node_id: ${l.target}`, `type: ${l.type}`, `title: ${quote(l.title)}`,
  ...l.type === 'revision' && l.nodeTitle ? [`node_title: ${quote(l.nodeTitle)}`] : [], ...l.type === 'revision' ? [`summary: ${quote(l.summary)}`] : [],
  `author: ${l.author}`, ...l.respondsTo.length ? [`responds_to: [${l.respondsTo.join(', ')}]`] : [], `supersedes: [${l.supersedes.join(', ')}]`, `tags: ${tagList(l.tags)}`, '---', l.body].join('\n').trim() + '\n'

// ---- 讀取整個筆記 repo。檔案內容依 blob sha 快取在本機，之後只抓有變動的檔案 ----
async function blob(cfg, sha) {
  const file = path.join(CACHE, sha)
  try { return fs.readFileSync(file, 'utf8') } catch {}
  const data = await gh(cfg, `/git/blobs/${sha}`), raw = Buffer.from(data.content, 'base64').toString('utf8')
  fs.mkdirSync(CACHE, {recursive: true}); fs.writeFileSync(file, raw)
  return raw
}
async function load() {
  const cfg = readConfig()
  let tree
  try { tree = await gh(cfg, `/git/trees/${encodeURIComponent(cfg.branch)}?recursive=1`) }
  catch (e) { if (e.status !== 404 && e.status !== 409) throw e; tree = {tree: []} }
  const files = tree.tree.filter(f => f.type === 'blob' && /^(nodes|logs)\/[^/]+\.md$/.test(f.path))
  const nodes = new Map(), logs = new Map(), skipped = []
  let next = 0
  await Promise.all(Array.from({length: 8}, async () => {
    while (next < files.length) {
      const f = files[next++]
      try {
        const item = readItem(f.path, await blob(cfg, f.sha))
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
    if (l.author === 'me' || l.author === (n.textAuthor || n.author)) Object.assign(n, {textAuthor: l.author, title: l.nodeTitle || n.title, summary: l.summary || n.summary, body: l.body, revised: l.id, proposals: 0})
    else n.proposals = (n.proposals || 0) + 1
  }
  const superseded = new Set()
  for (const l of logs.values()) if (l.type !== 'revision') for (const old of l.supersedes) {
    const o = logs.get(old)
    if (o && o.type !== 'revision' && o.target === l.target && (l.author === 'me' || l.author === o.author)) superseded.add(old)
  }
  return {cfg, nodes, logs, superseded, skipped, paths: new Set(tree.tree.map(f => f.path.toLowerCase()))}
}
async function create(db, file, markdown, author) {
  if (db.paths.has(file.toLowerCase())) throw new Error(`已經有 ${file}，請換一個 id`)
  await gh(db.cfg, `/contents/${encodePath(file)}`, {method: 'PUT', body: {message: `Add ${file} (author: ${author})`, content: Buffer.from(markdown).toString('base64'), branch: db.cfg.branch}})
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
const nodeLine = n => `${n.id} | ${n.kind} | ${n.status} | ${n.title}${n.parents.length ? ' | 上層：' + n.parents.join(', ') : ''}`
const snippet = (s, q) => { const i = s.toLowerCase().indexOf(q); return i < 0 ? '' : s.slice(Math.max(0, i - 30), i + q.length + 50).replace(/\s+/g, ' ') }

const str = description => ({type: 'string', description}), strList = description => ({type: 'array', items: {type: 'string'}, description})
const AUTHOR = str('你自己的名字，例如 claude、codex、gemini、chatgpt。不可填 me')
const TOOLS = [
  {name: 'list_nodes', read: true, description: '列出節點（id、類型、狀態、標題、上層）。可只列某個節點的下一層，或只列根專案。寫入前先用它確認要掛在哪裡。',
    props: {parent: str('只列這個節點的下一層；填 "root" 只列根專案；不填列出全部')},
    async run(db, a) {
      const all = [...db.nodes.values()], list = !a.parent ? all : a.parent === 'root' ? all.filter(n => !n.parents.length) : all.filter(n => n.parents.includes(existing(db, a.parent, 'parent')))
      return list.length ? list.map(nodeLine).join('\n') : '（沒有節點）'
    }},
  {name: 'get_node', read: true, description: '讀一個節點：摘要、目前的本文、下一層節點，以及底下紀錄的清單（只有標題，內容用 get_log 讀）。',
    props: {id: str('節點 id')}, required: ['id'],
    async run(db, a) {
      const n = db.nodes.get(existing(db, a.id, 'id')), kids = [...db.nodes.values()].filter(x => x.parents.includes(n.id))
      const logs = [...db.logs.values()].filter(l => l.target === n.id && l.type !== 'revision').sort((x, y) => x.id < y.id ? 1 : -1)
      return [`# ${n.title}（${n.id}）`, `類型：${n.kind}｜狀態：${n.status}｜建立者：${n.author}${n.revised ? `｜目前本文來自改版 ${n.revised}（${n.textAuthor}）` : ''}`,
        `上層：${n.parents.join(', ') || '（根專案）'}`, n.tags.length ? `標籤：${n.tags.join(', ')}` : '', `摘要：${n.summary || '（無）'}`,
        n.proposals ? `另有 ${n.proposals} 筆別人提出的改版，等擁有者決定。` : '', '', '## 本文', n.body || '（空白）', '',
        `## 下一層（${kids.length}）`, ...kids.map(nodeLine), '', `## 紀錄（${logs.length}）`,
        ...logs.map(l => `${l.id} | ${l.type} | ${l.author} | ${l.title}${db.superseded.has(l.id) ? ' | 已被新版取代' : ''}`)].filter(x => x !== '').join('\n')
    }},
  {name: 'get_log', read: true, description: '讀一筆紀錄的完整內容。', props: {id: str('紀錄 id')}, required: ['id'],
    async run(db, a) {
      const l = db.logs.get(idArg(a.id, 'id'))
      if (!l) throw new Error('找不到這筆紀錄')
      return [`# ${l.title}（${l.id}）`, `節點：${l.target}｜類型：${l.type}｜作者：${l.author}${db.superseded.has(l.id) ? '｜已被新版取代' : ''}`,
        l.respondsTo.length ? `回應：${l.respondsTo.join(', ')}` : '', l.supersedes.length ? `取代：${l.supersedes.join(', ')}` : '', '', l.body].filter((x, i) => x !== '' || i === 4).join('\n')
    }},
  {name: 'search', read: true, description: '在節點與紀錄的標題、摘要、內文裡找關鍵字，回傳符合的片段。', props: {query: str('關鍵字')}, required: ['query'],
    async run(db, a) {
      const q = need(a.query, 'query', 100).toLowerCase(), hits = []
      for (const n of db.nodes.values()) { const s = snippet(`${n.title}\n${n.summary}\n${n.body}`, q); if (s) hits.push(`節點 ${n.id}｜${n.title}｜…${s}…`) }
      for (const l of db.logs.values()) { const s = snippet(`${l.title}\n${l.body}`, q); if (s && l.type !== 'revision') hits.push(`紀錄 ${l.id}｜節點 ${l.target}｜${l.title}｜…${s}…`) }
      return hits.length ? hits.slice(0, 40).join('\n') + (hits.length > 40 ? `\n（共 ${hits.length} 筆，只列前 40 筆）` : '') : '沒有符合的內容'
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
        if (l.author !== author || l.target !== target || l.type === 'revision') throw new Error(`supersedes 只能填自己在同一個節點寫的紀錄。要回應 ${l.id} 請改用 responds_to`)
        return l.id
      })
      const title = need(a.title, 'title'), id = freshLogId(db, `${stamp()}-${target}-${author}-${slugOf(a.slug || title, 'note')}`)
      await create(db, `logs/${id}.md`, logMarkdown({id, target, type: a.type, title, author, respondsTo, supersedes, tags: tagsArg(a.tags), body: bodyOf(a.body)}), author)
      return `已新增紀錄 ${id}，掛在節點 ${target}。`
    }},
  {name: 'add_node', description: '新增一個節點（子議題或方案；沒有上層時是根專案）。先用 list_nodes 或 search 確認沒有重複的節點。狀態一律是探索中，等級、採用、釘選由擁有者自己設定。',
    props: {id: str('英文代稱，會變成檔名，例如 lighting-bake-plan'), title: str('節點標題'), kind: {type: 'string', enum: ['topic', 'approach'], description: 'topic 子議題、approach 具體方案。沒有上層時一律是根專案'},
      parents: strList('上層節點的 id；空的代表根專案'), summary: str('一兩句話的摘要'), body: str('核心思路、優缺點、關鍵步驟、待解問題'), author: AUTHOR, tags: strList('標籤')},
    required: ['id', 'title', 'summary', 'body', 'author'],
    async run(db, a) {
      const author = authorArg(a.author), id = idArg(a.id, 'id'), parents = [...new Set((Array.isArray(a.parents) ? a.parents : []).map(p => existing(db, p, 'parents')))]
      if ([...db.nodes.keys()].some(k => k.toLowerCase() === id.toLowerCase())) throw new Error(`已經有節點 ${id}。要補充請用 add_log，要更新本文請用 revise_node`)
      const kind = !parents.length ? 'project' : a.kind === 'approach' ? 'approach' : 'topic'
      await create(db, `nodes/${id}.md`, nodeMarkdown({id, kind, parents, title: need(a.title, 'title'), author, summary: need(a.summary, 'summary', 500), tags: tagsArg(a.tags), body: bodyOf(a.body)}), author)
      return `已新增節點 ${id}（${kind}）${parents.length ? '，掛在 ' + parents.join(', ') : '，是根專案'}。`
    }},
  {name: 'revise_node', description: '更新節點的摘要與本文（也可改標題）。節點檔案不會被修改，而是新增一筆改版紀錄。本文是你自己寫的會直接生效；是別人寫的會列為提議，由擁有者決定。',
    props: {id: str('節點 id'), change_note: str('這次改了什麼'), body: str('整份新的本文，不是只寫改動的地方'), summary: str('新的摘要；不填沿用原本的'), node_title: str('新的節點標題；不改就不要填'), author: AUTHOR},
    required: ['id', 'change_note', 'body', 'author'],
    async run(db, a) {
      const author = authorArg(a.author), target = existing(db, a.id, 'id'), n = db.nodes.get(target)
      const id = freshLogId(db, `${stamp()}-${target}-${author}-revision`)
      await create(db, `logs/${id}.md`, logMarkdown({id, target, type: 'revision', title: need(a.change_note, 'change_note'), nodeTitle: a.node_title ? need(a.node_title, 'node_title') : '',
        summary: a.summary ? need(a.summary, 'summary', 500) : '', author, respondsTo: [], supersedes: [], tags: [], body: bodyOf(a.body)}), author)
      return author === (n.textAuthor || n.author) ? `已更新節點 ${target} 的本文（改版 ${id}）。` : `已提出改版 ${id}。節點 ${target} 目前的本文是 ${n.textAuthor || n.author} 寫的，要由擁有者在網站上按「採用這版」才會生效。`
    }}
]
const INSTRUCTIONS = `這是使用者的私人筆記（COMMIT-VERSE）。樹狀結構：根專案 > 子議題 > 方案，每個節點底下可掛紀錄。
寫入前先用 list_nodes 或 search 找到要掛的節點，不要建立重複的節點。只能新增：補充內容用 add_log，更新節點本文用 revise_node。
author 一律填你自己的名字。狀態、等級、採用、釘選由擁有者自己設定；有建議就在回覆裡說明，不要寫進筆記。`

// ---- MCP（stdio，一行一則 JSON-RPC） ----
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
async function handle(m) {
  if (m.method === 'initialize') return {protocolVersion: VERSIONS.includes(m.params?.protocolVersion) ? m.params.protocolVersion : VERSIONS[1],
    capabilities: {tools: {}}, serverInfo: {name: 'commit-verse', version: '1.0.0'}, instructions: INSTRUCTIONS}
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
  console.log(`已連上 ${repo.full_name}（${repo.private ? '私人' : '公開'}），分支 ${cfg.branch}：${db.nodes.size} 個節點、${db.logs.size} 筆紀錄。`)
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
if (mode === '--setup' || mode === '--check') (mode === '--setup' ? setup() : check()).catch(e => { console.error('失敗：' + e.message); process.exit(1) })
else serve()
