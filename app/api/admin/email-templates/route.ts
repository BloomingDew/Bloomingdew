import { NextRequest, NextResponse } from 'next/server';
import { getAdmin, supabaseService } from '../../../../lib/admin-server';
import { logActivity } from '../../../../lib/activity';

// The email templates are sent to customers from our own address, so every
// write goes through this owner-only route. The table itself is read-only to
// the browser key (see lib/migrations/005_security_lockdown.sql).

// Templates the site sends automatically. Deleting one silently stops that
// email, so they can be edited but never removed.
const SYSTEM_TEMPLATES = ['order-confirmation', 'shipping-notification', 'welcome', 'custom-request'];

const MAX_SUBJECT = 200;
const MAX_BODY = 20000;

function clean(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return null;
  return trimmed;
}

async function requireOwner() {
  const admin = await getAdmin();
  if (!admin) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  if (admin.role !== 'owner') {
    return { error: NextResponse.json({ error: 'Your admin role cannot change email templates.' }, { status: 403 }) };
  }
  return { admin };
}

export async function GET() {
  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data, error } = await supabaseService.from('email_templates').select('*').order('name');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ templates: data ?? [], systemTemplates: SYSTEM_TEMPLATES });
}

export async function POST(req: NextRequest) {
  const { admin, error: authError } = await requireOwner();
  if (authError) return authError;

  const body = await req.json().catch(() => null);
  const id = clean(body?.id, 60)?.toLowerCase().replace(/\s+/g, '-');
  const name = clean(body?.name, 120);
  const subject = clean(body?.subject, MAX_SUBJECT);
  const templateBody = clean(body?.body, MAX_BODY);
  const variables = Array.isArray(body?.variables)
    ? body.variables.filter((v: unknown) => typeof v === 'string' && /^[a-zA-Z0-9_]{1,40}$/.test(v)).slice(0, 30)
    : [];

  if (!id || !/^[a-z0-9-]+$/.test(id) || !name || !subject || !templateBody) {
    return NextResponse.json({ error: 'ID, name, subject and body are all required.' }, { status: 400 });
  }

  const { error } = await supabaseService
    .from('email_templates')
    .insert({ id, name, subject, body: templateBody, variables });
  if (error) {
    const message = error.code === '23505' ? 'A template with that ID already exists.' : error.message;
    return NextResponse.json({ error: message }, { status: 400 });
  }

  await logActivity({ adminEmail: admin.user.email, action: 'create', entity: 'email_template', entityId: id });
  return NextResponse.json({ success: true });
}

export async function PATCH(req: NextRequest) {
  const { admin, error: authError } = await requireOwner();
  if (authError) return authError;

  const body = await req.json().catch(() => null);
  const id = clean(body?.id, 60);
  const subject = clean(body?.subject, MAX_SUBJECT);
  const templateBody = clean(body?.body, MAX_BODY);
  if (!id || !subject || !templateBody) {
    return NextResponse.json({ error: 'Subject and body are required.' }, { status: 400 });
  }

  const { data, error } = await supabaseService
    .from('email_templates')
    .update({ subject, body: templateBody, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: 'Template not found.' }, { status: 404 });

  await logActivity({ adminEmail: admin.user.email, action: 'update', entity: 'email_template', entityId: id });
  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const { admin, error: authError } = await requireOwner();
  if (authError) return authError;

  const body = await req.json().catch(() => null);
  const id = clean(body?.id, 60);
  if (!id) return NextResponse.json({ error: 'Missing template id.' }, { status: 400 });
  if (SYSTEM_TEMPLATES.includes(id)) {
    return NextResponse.json(
      { error: 'This template is sent automatically by the site and cannot be deleted. Edit it instead.' },
      { status: 400 },
    );
  }

  const { error } = await supabaseService.from('email_templates').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  await logActivity({ adminEmail: admin.user.email, action: 'delete', entity: 'email_template', entityId: id });
  return NextResponse.json({ success: true });
}
