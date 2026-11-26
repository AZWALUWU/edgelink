import { Hono } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { sign, verify } from 'hono/jwt'
import { z } from 'zod'
import { hashPassword, verifyPassword } from '../lib/crypto'

interface Bindings { DB: D1Database; LINKS: KVNamespace; SESSIONS: KVNamespace; JWT_SECRET: string }
interface Variables { userId: string }
const app = new Hono<{ Bindings: Bindings; Variables: Variables }>().basePath('/api')
const credentials = z.object({ email: z.string().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(8).max(128) })
const safeDestination = (value: string) => { try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) } catch { return false } }
const jwtKey = (secret: string) => crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
const cookieOptions = (secure: boolean) => ({ httpOnly: true, secure, sameSite: 'Lax' as const, path: '/', maxAge: 604800 })
const query = (db: D1Database, statement: string, ...values: unknown[]) => db.prepare(statement).bind(...values)
app.onError((e, c) => { console.error(e); return c.json({ error: 'Permintaan gagal diproses.' }, 500) })
app.use('/links/*', async (c, next) => {
  const token = getCookie(c, 'auth_token')
  if (!token) return c.json({ error: 'Sesi tidak valid.' }, 401)
  try { const p = await verify(token, await jwtKey(c.env.JWT_SECRET), 'HS256') as { userId: string; jti: string }; if (!await c.env.SESSIONS.get(`session:${p.jti}`)) return c.json({ error: 'Sesi telah dicabut.' }, 401); c.set('userId', p.userId); await next() }
  catch { return c.json({ error: 'Sesi kadaluarsa atau tidak valid.' }, 401) }
})
async function createSession(c: any, user: { id: string; email: string }) {
  const jti = crypto.randomUUID(), token = await sign({ userId: user.id, email: user.email, jti, exp: Math.floor(Date.now() / 1000) + 604800 }, await jwtKey(c.env.JWT_SECRET), 'HS256')
  await c.env.SESSIONS.put(`session:${jti}`, user.id, { expirationTtl: 604800 }); setCookie(c, 'auth_token', token, cookieOptions(new URL(c.req.url).protocol === 'https:'))
}
app.post('/auth/register', async c => {
  const p = credentials.safeParse(await c.req.json().catch(() => null)); if (!p.success) return c.json({ error: 'Email atau kata sandi tidak valid.' }, 400)
  const { email, password } = p.data, id = crypto.randomUUID(), { hash, salt } = await hashPassword(password)
  try { await query(c.env.DB, 'INSERT INTO users (id,email,password_hash,salt) VALUES (?,?,?,?)', id, email, hash, salt).run() } catch (error) { console.error(error); return c.json({ error: error instanceof Error ? error.message : String(error) }, 409) }
  await createSession(c, { id, email }); return c.json({ user: { id, email } }, 201)
})
app.post('/auth/login', async c => {
  const p = credentials.safeParse(await c.req.json().catch(() => null)); if (!p.success) return c.json({ error: 'Email atau kata sandi tidak valid.' }, 400)
  const user = await query(c.env.DB, 'SELECT id,email,password_hash as passwordHash,salt FROM users WHERE email=?', p.data.email).first<{ id: string; email: string; passwordHash: string; salt: string }>()
  if (!user || !await verifyPassword(p.data.password, user.passwordHash, user.salt)) return c.json({ error: 'Email atau kata sandi salah.' }, 401)
  await createSession(c, user); return c.json({ user: { id: user.id, email: user.email } })
})
app.post('/auth/logout', async c => { const t = getCookie(c, 'auth_token'); if (t) try { const p = await verify(t, await jwtKey(c.env.JWT_SECRET), 'HS256') as { jti: string }; await c.env.SESSIONS.delete(`session:${p.jti}`) } catch {} deleteCookie(c, 'auth_token', { path: '/' }); return c.json({ success: true }) })
app.get('/auth/me', async c => { const t = getCookie(c, 'auth_token'); if (!t) return c.json({ user: null }); try { const p = await verify(t, await jwtKey(c.env.JWT_SECRET), 'HS256') as { userId: string; email: string; jti: string }; return c.json({ user: await c.env.SESSIONS.get(`session:${p.jti}`) ? { id: p.userId, email: p.email } : null }) } catch { return c.json({ user: null }) } })
app.get('/links', async c => { const r = await query(c.env.DB, 'SELECT * FROM links WHERE user_id=? ORDER BY created_at DESC', c.get('userId')).all(); return c.json({ links: r.results.map((x: any) => ({ ...x, destinationUrl: x.destination_url, expiresAt: x.expires_at, userId: x.user_id, enabled: Boolean(x.enabled) })) }) })
app.post('/links', async c => {
  const ip = c.req.header('CF-Connecting-IP') || 'unknown', counter = `limit:${Math.floor(Date.now() / 60000)}:${ip}`, count = Number(await c.env.SESSIONS.get(counter) || 0)
  if (count >= 20) return c.json({ error: 'Batas pembuatan link tercapai. Coba lagi dalam satu menit.' }, 429)
  await c.env.SESSIONS.put(counter, String(count + 1), { expirationTtl: 120 })
  const p = z.object({ destinationUrl: z.string().max(2048).refine(safeDestination), alias: z.string().regex(/^[a-zA-Z0-9_-]{3,40}$/).optional(), expiresAt: z.string().datetime().optional() }).safeParse(await c.req.json().catch(() => null))
  if (!p.success) return c.json({ error: 'URL, alias, atau tanggal kedaluwarsa tidak valid.' }, 400)
  const id = crypto.randomUUID(), slug = p.data.alias || crypto.randomUUID().replaceAll('-', '').slice(0, 8), expires = p.data.expiresAt ? Math.floor(Date.parse(p.data.expiresAt) / 1000) : null
  try { await query(c.env.DB, 'INSERT INTO links (id,user_id,slug,destination_url,expires_at) VALUES (?,?,?,?,?)', id, c.get('userId'), slug, p.data.destinationUrl, expires).run() } catch { return c.json({ error: 'Alias sudah digunakan.' }, 409) }
  await c.env.LINKS.put(`link:${slug}`, JSON.stringify({ id, destination_url: p.data.destinationUrl, expires_at: expires, enabled: 1 }), { expirationTtl: 60 }); return c.json({ link: { id, slug, destinationUrl: p.data.destinationUrl, expiresAt: expires, enabled: true } }, 201)
})
app.patch('/links/:id', async c => {
  const p = z.object({ enabled: z.boolean().optional(), destinationUrl: z.string().max(2048).refine(safeDestination).optional(), expiresAt: z.string().datetime().nullable().optional() }).safeParse(await c.req.json().catch(() => null))
  if (!p.success || !Object.keys(p.data).length) return c.json({ error: 'Perubahan tidak valid.' }, 400)
  const link = await query(c.env.DB, 'SELECT slug FROM links WHERE id=? AND user_id=?', c.req.param('id'), c.get('userId')).first<{ slug: string }>(); if (!link) return c.json({ error: 'Link tidak ditemukan.' }, 404)
  const fields: string[] = [], values: unknown[] = []; if (p.data.enabled !== undefined) { fields.push('enabled=?'); values.push(Number(p.data.enabled)) }; if (p.data.destinationUrl) { fields.push('destination_url=?'); values.push(p.data.destinationUrl) }; if (p.data.expiresAt !== undefined) { fields.push('expires_at=?'); values.push(p.data.expiresAt ? Math.floor(Date.parse(p.data.expiresAt) / 1000) : null) }
  await query(c.env.DB, `UPDATE links SET ${fields.join(',')} WHERE id=? AND user_id=?`, ...values, c.req.param('id'), c.get('userId')).run(); await c.env.LINKS.delete(`link:${link.slug}`); const current = await query(c.env.DB, 'SELECT id,destination_url,expires_at,enabled FROM links WHERE id=?', c.req.param('id')).first(); if (current) await c.env.LINKS.put(`link:${link.slug}`, JSON.stringify(current), { expirationTtl: 60 }); return c.json({ success: true })
})
app.delete('/links/:id', async c => { const id = c.req.param('id'), u = c.get('userId'), link = await query(c.env.DB, 'SELECT slug FROM links WHERE id=? AND user_id=?', id, u).first<{ slug: string }>(); if (!link) return c.json({ error: 'Link tidak ditemukan.' }, 404); await query(c.env.DB, 'DELETE FROM links WHERE id=? AND user_id=?', id, u).run(); await c.env.LINKS.delete(`link:${link.slug}`); return c.json({ success: true }) })
app.get('/links/:id/analytics', async c => { const id = c.req.param('id'), u = c.get('userId'); if (!await query(c.env.DB, 'SELECT id FROM links WHERE id=? AND user_id=?', id, u).first()) return c.json({ error: 'Link tidak ditemukan.' }, 404); const since = Math.floor(Date.now() / 1000) - 30 * 86400; const rows = await query(c.env.DB, "SELECT date(clicked_at,'unixepoch') day,country,device,referrer,count(*) count FROM click_logs WHERE link_id=? AND clicked_at>=? GROUP BY 1,2,3,4", id, since).all(); return c.json({ rows: rows.results }) })
export const onRequest: PagesFunction<Bindings> = context => new URL(context.request.url).pathname.startsWith('/api/') ? app.fetch(context.request, context.env, { waitUntil: p => context.waitUntil(p) } as ExecutionContext) : context.next()
