// Issues a Supabase Auth JWT carrying trusted app_metadata claims (ridex_id, ridex_role, ridex_gender)
// so strict Postgres RLS and Realtime work cleanly alongside RIDEX login without altering existing Auth UI.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { corsHeaders, jsonResponse, createAdminClient } from '../_shared/rideUtils.ts';

async function deriveUserPassword(secret: string, userId: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`ridex-session:${userId}`));
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `Rdx_${hex.slice(0, 40)}!`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);

  try {
    const body = await req.json();
    const role = String(body?.role || 'student').toLowerCase();
    const identifier = String(body?.identifier || body?.email || body?.usn || '').trim();
    const password = String(body?.password || '').trim();

    if (!identifier || !password) {
      return jsonResponse({ ok: false, error: 'Identifier and password required.' }, 400);
    }

    const admin = createAdminClient();
    const upper = identifier.toUpperCase();
    const lower = identifier.toLowerCase();

    let ridexId = '';
    let email = '';
    let gender = 'Male';
    let usn = '';

    if (role === 'admin') {
      const { data } = await admin
        .from('admins')
        .select('id, admin_id, email, password')
        .or(`admin_id.ilike.${lower},email.ilike.${lower}`)
        .limit(1);
      const row = data?.[0];
      if (!row || String(row.password || '') !== password) {
        return jsonResponse({ ok: false, error: 'Invalid credentials.' }, 401);
      }
      ridexId = String(row.id);
      email = String(row.email || `${row.admin_id}@bitm.edu.in`).toLowerCase();
      usn = String(row.admin_id || 'ADMIN');
    } else if (role === 'proctor' || role === 'staff') {
      const { data } = await admin
        .from('staff')
        .select('id, staff_id, email, password')
        .or(`staff_id.ilike.${lower},email.ilike.${lower}`)
        .limit(1);
      const row = data?.[0];
      if (!row || String(row.password || '') !== password) {
        return jsonResponse({ ok: false, error: 'Invalid credentials.' }, 401);
      }
      ridexId = String(row.id);
      email = String(row.email || `${row.staff_id}@bitm.edu.in`).toLowerCase();
      usn = String(row.staff_id || 'PROCTOR');
    } else if (role === 'security') {
      const { data } = await admin
        .from('security_personnel')
        .select('id, badge_id, email, password')
        .or(`badge_id.ilike.${lower},email.ilike.${lower}`)
        .limit(1);
      const row = data?.[0];
      if (!row || String(row.password || '') !== password) {
        return jsonResponse({ ok: false, error: 'Invalid credentials.' }, 401);
      }
      ridexId = String(row.id);
      email = String(row.email || `${row.badge_id}@bitm.edu.in`).toLowerCase();
      usn = String(row.badge_id || 'SEC');
    } else {
      const { data } = await admin
        .from('students')
        .select('id, usn, email, password, gender')
        .or(`usn.eq.${upper},email.ilike.${lower}`)
        .limit(1);
      const row = data?.[0];
      const expected = String(row?.password || 'bitm@123');
      if (!row || expected !== password) {
        return jsonResponse({ ok: false, error: 'Invalid credentials.' }, 401);
      }
      ridexId = String(row.id);
      email = String(row.email || `${row.usn}@bitm.edu.in`).toLowerCase();
      gender = String(row.gender || 'Male').toLowerCase().startsWith('f') ? 'Female' : 'Male';
      usn = String(row.usn || '').toUpperCase();
    }

    const secret =
      Deno.env.get('GATE_QR_SIGNING_SECRET')?.trim() ||
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() ||
      'ridex-default-secret';
    const derivedPassword = await deriveUserPassword(secret, ridexId);

    const normalizedRole = role === 'staff' ? 'proctor' : role;
    const appMetadata = {
      ridex_id: ridexId,
      ridex_role: normalizedRole,
      ridex_gender: gender,
      ridex_usn: usn,
    };

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password: derivedPassword,
      email_confirm: true,
      app_metadata: appMetadata,
    });

    if (createErr && !/already|exists|registered/i.test(createErr.message)) {
      return jsonResponse({ ok: false, error: createErr.message }, 500);
    }

    if (createErr) {
      // Find existing auth user by listing filtered page
      const { data: usersPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const existing = (usersPage?.users || []).find(
        (u) => String(u.email || '').toLowerCase() === email
      );
      if (!existing) {
        return jsonResponse({ ok: false, error: 'Could not locate session user.' }, 500);
      }
      await admin.auth.admin.updateUserById(existing.id, {
        password: derivedPassword,
        email_confirm: true,
        app_metadata: appMetadata,
      });
    } else if (created?.user) {
      await admin.auth.admin.updateUserById(created.user.id, {
        app_metadata: appMetadata,
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!.trim();
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!.trim();
    const anonClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
      email,
      password: derivedPassword,
    });

    if (signInErr || !signInData?.session) {
      return jsonResponse(
        { ok: false, error: signInErr?.message || 'Failed to issue authenticated session.' },
        500
      );
    }

    return jsonResponse({
      ok: true,
      access_token: signInData.session.access_token,
      refresh_token: signInData.session.refresh_token,
      actor: appMetadata,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Unexpected session error.' },
      500
    );
  }
});
