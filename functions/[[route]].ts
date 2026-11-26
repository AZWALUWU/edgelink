import { Hono } from 'hono'
interface Bindings { DB: D1Database; LINKS: KVNamespace }
const query = (db: D1Database, statement: string, ...values: unknown[]) => db.prepare(statement).bind(...values)
const app = new Hono<{ Bindings: Bindings }>()
app.get('/r/:slug', async c => {
  const slug = c.req.param('slug'), cached = await c.env.LINKS.get(`link:${slug}`)
  let row = cached ? JSON.parse(cached) as { id: string; destination_url?: string; url?: string; expires_at?: number | null; expiresAt?: number | null; enabled?: number } : await query(c.env.DB, 'SELECT id,destination_url,expires_at,enabled FROM links WHERE slug=?', slug).first<{ id: string; destination_url: string; expires_at: number | null; enabled: number }>()
  if (!row) return c.text('Link tidak ditemukan.', 404)
  row = { ...row, destination_url: row.destination_url || row.url, expires_at: row.expires_at ?? row.expiresAt, enabled: row.enabled ?? 1 } as typeof row & { destination_url: string; expires_at: number | null; enabled: number }
  if (!cached && row.enabled && (!row.expires_at || row.expires_at > Date.now()/1000)) await c.env.LINKS.put(`link:${slug}`, JSON.stringify(row), { expirationTtl: 60 })
  if (!row.enabled || (row.expires_at && row.expires_at <= Date.now()/1000)) return c.text('Link tidak aktif atau sudah kedaluwarsa.', 410)
  c.executionCtx.waitUntil(query(c.env.DB, 'INSERT INTO click_logs (link_id,country,device,referrer) VALUES (?,?,?,?)', row.id, (c.req.raw as Request & { cf?: { country?: string } }).cf?.country || null, /mobile/i.test(c.req.header('user-agent') || '') ? 'mobile' : 'desktop', c.req.header('referer')?.slice(0,512) || null).run())
  return c.redirect(row.destination_url!, 302)
})
export const onRequest: PagesFunction<Bindings> = context => new URL(context.request.url).pathname.startsWith('/r/') ? app.fetch(context.request, context.env, { waitUntil: p => context.waitUntil(p) } as ExecutionContext) : context.next()
