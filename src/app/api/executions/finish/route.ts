import {
  authenticateAutomationRequest,
  cleanOptionalText,
  isUuid,
  jsonResponse,
  methodNotAllowed,
  parseBoundedText,
  parseIsoUtc,
  readJsonObject,
} from '@/lib/server/execution-api';

export const dynamic = 'force-dynamic';

const TERMINAL = new Set(['completed', 'failed', 'cancelled']);

/**
 * POST /api/executions/finish
 *
 * Bearer: automation token. Body: execution_id | external_id, optional status
 * ('completed' default, 'failed', 'cancelled'), ended_at (ISO-8601 + timezone,
 * defaults to now), note (replaces the note when provided).
 *
 * Idempotent: retiring an already-finished run returns it with
 * `idempotent: true` (a different requested status on a finished run is 409).
 */
export async function POST(req: Request) {
  const authResult = await authenticateAutomationRequest(req);
  if ('response' in authResult) return authResult.response;
  const { admin, userId } = authResult.auth;

  const parsed = await readJsonObject(req);
  if ('response' in parsed) return parsed.response;
  const body = parsed.body;

  let executionId: string | null = null;
  if (body.execution_id !== undefined) {
    if (!isUuid(body.execution_id)) return jsonResponse({ error: 'execution_id must be a UUID.' }, 400);
    executionId = body.execution_id.trim();
  } else if (body.external_id !== undefined) {
    const ext = parseBoundedText(body.external_id, 'external_id', 1, 200);
    if ('error' in ext) return jsonResponse({ error: ext.error }, 400);
    const { data: found } = await admin
      .from('task_executions')
      .select('*')
      .eq('user_id', userId)
      .eq('external_id', ext.value)
      .maybeSingle();
    if (!found) return jsonResponse({ error: 'Execution not found for this token.' }, 404);
    executionId = found.id as string;
  } else {
    return jsonResponse({ error: 'Provide execution_id or external_id.' }, 400);
  }

  const { data: current, error: readErr } = await admin
    .from('task_executions')
    .select('*')
    .eq('id', executionId)
    .eq('user_id', userId)
    .maybeSingle();
  if (readErr) return jsonResponse({ error: 'Could not load execution.' }, 400);
  if (!current) return jsonResponse({ error: 'Execution not found for this token.' }, 404);

  let status: 'completed' | 'failed' | 'cancelled' = 'completed';
  if (body.status !== undefined) {
    if (typeof body.status !== 'string' || !TERMINAL.has(body.status)) {
      return jsonResponse({ error: 'status must be completed, failed or cancelled.' }, 400);
    }
    status = body.status as 'completed' | 'failed' | 'cancelled';
  }

  if (current.status !== 'running') {
    if (current.status === status) return jsonResponse({ execution: current, idempotent: true }, 200);
    return jsonResponse({ error: `Execution already finished as ${current.status}.`, execution: current }, 409);
  }

  let endedAt = new Date().toISOString();
  if (body.ended_at !== undefined) {
    const parsedEnd = parseIsoUtc(body.ended_at, 'ended_at');
    if ('error' in parsedEnd) return jsonResponse({ error: parsedEnd.error }, 400);
    endedAt = parsedEnd.value;
  }
  if (Date.parse(endedAt) < Date.parse(current.started_at as string)) {
    return jsonResponse({ error: 'ended_at must not be before started_at.' }, 400);
  }

  const update: Record<string, unknown> = { status, ended_at: endedAt };
  if (body.note !== undefined) {
    const note = cleanOptionalText(body.note, 'note', 2000);
    if ('error' in note) return jsonResponse({ error: note.error }, 400);
    update.note = note.value;
  }

  const { data, error } = await admin
    .from('task_executions')
    .update(update)
    .eq('id', executionId)
    .eq('user_id', userId)
    .eq('status', 'running')
    .select()
    .maybeSingle();
  if (error) {
    console.error(`[executions/finish] update failed user=${userId}: ${error.message}`);
    return jsonResponse({ error: 'Could not finish execution.' }, 400);
  }
  if (!data) {
    // Lost a race with another finish/delete.
    const { data: latest } = await admin
      .from('task_executions')
      .select('*')
      .eq('id', executionId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!latest) return jsonResponse({ error: 'Execution not found for this token.' }, 404);
    if (latest.status === status) return jsonResponse({ execution: latest, idempotent: true }, 200);
    return jsonResponse({ error: `Execution already finished as ${latest.status}.`, execution: latest }, 409);
  }

  return jsonResponse({ execution: data }, 200);
}

export function GET() {
  return methodNotAllowed('POST');
}
