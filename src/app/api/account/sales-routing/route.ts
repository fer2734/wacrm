import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';

export const dynamic = 'force-dynamic';
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function GET() {
  try {
    const ctx = await requireRole('admin');
    const db = supabaseAdmin();
    const [account, profiles] = await Promise.all([
      db.from('accounts').select('sales_paused_assignees').eq('id', ctx.accountId).single(),
      db.from('profiles').select('user_id,full_name,email').eq('account_id', ctx.accountId).eq('account_role', 'agent').order('full_name'),
    ]);
    if (account.error || profiles.error) return NextResponse.json({ error: 'No se pudo cargar la distribución.' }, { status: 500 });
    const paused = new Set<string>(account.data.sales_paused_assignees ?? []);
    return NextResponse.json({ advisors: (profiles.data ?? []).map(p => ({
      id: p.user_id, name: p.full_name || p.email || 'Asesor', enabled: !paused.has(p.user_id),
    })) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return toErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const body = await request.json().catch(() => null);
    if (!body || typeof body.userId !== 'string' || !uuid.test(body.userId) || typeof body.enabled !== 'boolean')
      return NextResponse.json({ error: 'Configuración inválida.' }, { status: 400 });
    const { data, error } = await supabaseAdmin().rpc('set_sales_agent_receiving', {
      p_account_id: ctx.accountId, p_actor_id: ctx.userId, p_target_id: body.userId, p_enabled: body.enabled,
    });
    if (error) {
      console.error('[sales-routing] Update failed:', error.code, error.message);
      return NextResponse.json({ error: 'No se pudo actualizar el asesor.' }, { status: error.code === '42501' ? 403 : error.code === '22023' ? 400 : 500 });
    }
    return NextResponse.json({ paused: data });
  } catch (error) { return toErrorResponse(error); }
}
