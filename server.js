// Печка — общак. Сервер без зависимостей: нужен только Node.js 18+.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = +process.env.PORT || 3000;
const PASS = process.env.ADMIN_PASSWORD;
const FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'state.json');
if (!PASS) { console.error('Задайте пароль лидера: ADMIN_PASSWORD=ваш_пароль node server.js'); process.exit(1); }
fs.mkdirSync(path.dirname(FILE), { recursive: true });

let state = { members: [], runs: [], pay: [], cut: 0, next: 1, rev: 0 };
try { state = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
const sessions = new Map();
const INDEX = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));

const save = () => { const t = FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(state)); fs.renameSync(t, FILE); };
const hash = s => crypto.createHash('sha256').update(String(s)).digest();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const token = req => ((req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith('s=')) || '').slice(2);
const isAdmin = req => (sessions.get(token(req)) || 0) > Date.now();
const send = (res, code, obj, h = {}) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h }); res.end(JSON.stringify(obj)); };
const readBody = req => new Promise((ok, no) => { let b = ''; req.on('data', d => { b += d; if (b.length > 2e6) { no(new Error('big')); req.destroy(); } }); req.on('end', () => ok(b)); req.on('error', no); });

const num = x => typeof x === 'number' && isFinite(x) && x >= 0;
const str = x => typeof x === 'string' && x.length <= 100;
function clean(s) {
  if (!s || !Array.isArray(s.members) || !Array.isArray(s.runs) || !Array.isArray(s.pay)) return null;
  if (!s.members.every(str) || !num(s.cut) || s.cut > 100 || !num(s.next)) return null;
  if (!s.runs.every(r => num(r.id) && str(r.date) && str(r.inst) && num(r.gold) && Array.isArray(r.who) && r.who.every(str) && (r.note === undefined || (typeof r.note === 'string' && r.note.length <= 300)))) return null;
  if (!s.pay.every(p => num(p.id) && str(p.date) && str(p.who) && num(p.amt) && (typeof p.note === 'string'))) return null;
  return { members: s.members, runs: s.runs, pay: s.pay, cut: s.cut, next: s.next };
}

http.createServer(async (req, res) => {
  try {
    const url = req.url.split('?')[0];
    if (req.method === 'GET' && url === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(INDEX); }
    if (req.method === 'GET' && url === '/api/state') return send(res, 200, state);
    if (req.method === 'GET' && url === '/api/me') return send(res, 200, { admin: isAdmin(req) });
    if (req.method === 'POST' && url === '/api/login') {
      const { password } = JSON.parse(await readBody(req) || '{}');
      if (typeof password === 'string' && crypto.timingSafeEqual(hash(password), hash(PASS))) {
        const t = crypto.randomBytes(24).toString('hex'); sessions.set(t, Date.now() + 30 * 864e5);
        const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
        return send(res, 200, { ok: true }, { 'set-cookie': `s=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure}` });
      }
      await sleep(1000); return send(res, 401, { error: 'bad password' });
    }
    if (req.method === 'POST' && url === '/api/logout') { sessions.delete(token(req)); return send(res, 200, { ok: true }, { 'set-cookie': 's=; HttpOnly; Path=/; Max-Age=0' }); }
    if (req.method === 'PUT' && url === '/api/state') {
      if (!isAdmin(req)) return send(res, 401, { error: 'login required' });
      if (!/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'json only' });
      const inc = JSON.parse(await readBody(req)); const c = clean(inc);
      if (!c) return send(res, 400, { error: 'bad data' });
      if (inc.rev !== state.rev) return send(res, 409, { error: 'conflict', rev: state.rev });
      state = { ...c, rev: state.rev + 1 }; save();
      return send(res, 200, { rev: state.rev });
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 400, { error: 'bad request' }); }
}).listen(PORT, () => console.log(`Печка запущена: http://localhost:${PORT}`));
