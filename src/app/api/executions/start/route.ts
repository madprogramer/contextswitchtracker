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
import { isExecutionActorType, isExecutionOrigin } from '@/lib/utils/executions';

export const dynamic = 'force-dynamic';

const ALLOWED_SOURCES = new Set(['api', 'cli']);
const ALLOWED_ACTORS = new Set(['self', 'machine', 'person']);

/**
 * POST /api/executions/start
 *
 * Bearer: automation token (raw token never stored server-side, only SHA-256).
 * Body: task_id | task_uid, optional parent_execution_id, actor_type ('machine'
 * default), actor_label, origin, started_at (ISO-8601 + timezone), external_id
 * (idempotency key), source ('api'|'cli'), note.
 *
 * Idempotent on `external_id`: repeating the same key returns the existing run
 * with `idempotent: true`. Never send commands, prompts, outputs, env vars or
 * secrets in actor_label/note — only timing metadata is stored.
 */
export async function POST(req: Request) {
  const authResult = await authenticateAutomationRequest(req);
  if ('response' in authResult) return authResult.response;
  const { admin, userId } = authResult.auth;

  const parsed = await readJsonObject(req);
  if ('response' in parsed) return parsed.response;
  const body = parsed.body;

  let taskId: string | null = null;
  if (body.task_id !== undefined) {
    if (!isUuid(body.task_id)) return jsonResponse({ error: 'task_id must be a UUID.' }, 400);
    taskId = body.task_id.trim();
  } else if (typeof body.task_uid === 'string' && body.task_uid.trim()) {
    const { data: taskByUid } = await admin
      .from('tasks')
      .select('id')
      .eq('user_id', userId)
      .eq('uid', body.task_uid.trim())
      .maybeSingle();
    taskId = taskByUid?.id ?? null;
  } else {
    return jsonResponse({ error: 'Provide task_id or task_uid.' }, 400);
  }

  if (!taskId) return jsonResponse({ error: 'Task not found for this token.' }, 404);
  const { data: task } = await admin
    .from('tasks')
    .select('id')
    .eq('id', taskId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!task) return jsonResponse({ error: 'Task not found for this token.' }, 404);

  let externalId: string | null = null;
  if (body.external_id !== undefined) {
    const ext = parseBoundedText(body.external_id, 'external_id', 1, 200);
    if ('error' in ext) return jsonResponse({ error: ext.error }, 400);
    externalId = ext.value;
    const { data: existing } = await admin
      .from('task_executions')
      .select('*')
      .eq('user_id', userId)
      .eq('external_id', externalId)
      .maybeSingle();
    if (existing) {
      if (existing.task_id !== taskId) {
        return jsonResponse({ error: 'external_id already used for another task.' }, 409);
      }
      return jsonResponse({ execution: existing, idempotent: true }, 200);
    }
  }

  let parentId: string | null = null;
  if (body.parent_execution_id !== undefined && body.parent_execution_id !== null) {
    if (!isUuid(body.parent_execution_id)) {
      return jsonResponse({ error: 'parent_execution_id must be a UUID or null.' }, 400);
    }
    parentId = body.parent_execution_id.trim();
    const { data: parent } = await admin
      .from('task_executions')
      .select('id, user_id, task_id, actor_type')
      .eq('id', parentId)
      .maybeSingle();
    if (!parent || parent.user_id !== userId) {
      return jsonResponse({ error: 'Parent execution not found for this token.' }, 404);
    }
    if (parent.task_id !== taskId) {
      return jsonResponse({ error: 'Parent execution belongs to another task.' }, 400);
    }
    if (parent.actor_type === 'self') {
      return jsonResponse({ error: 'Self time cannot have child delegations.' }, 400);
    }
  }

  const actorTypeRaw = body.actor_type === undefined ? 'machine' : body.actor_type;
  if (typeof actorTypeRaw !== 'string' || !ALLOWED_ACTORS.has(actorTypeRaw) || !isExecutionActorType(actorTypeRaw)) {
    return jsonResponse({ error: 'actor_type must be self, machine or person.' }, 400);
  }
  const actorType = actorTypeRaw;
  if (actorType === 'self' && parentId) {
    return jsonResponse({ error: 'Self time must be a root execution (no parent_execution_id).' }, 400);
  }

  let origin: 'external_request' | 'internal' | 'delegation';
  if (parentId) {
    origin = 'delegation';
    if (body.origin !== undefined && body.origin !== 'delegation') {
      return jsonResponse({ error: 'Child executions must use origin delegation.' }, 400);
    }
  } else if (body.origin === undefined || body.origin === null) {
    origin = 'internal';
  } else if (isExecutionOrigin(body.origin) && body.origin !== 'delegation') {
    origin = body.origin;
  } else {
    return jsonResponse({ error: 'Root origin must be internal or external_request.' }, 400);
  }

  const label = cleanOptionalText(body.actor_label, 'actor_label', 80);
  if ('error' in label) return jsonResponse({ error: label.error }, 400);
  if (actorType === 'self' && label.value) {
    return jsonResponse({ error: 'Self time does not use actor_label.' }, 400);
  }
  const note = cleanOptionalText(body.note, 'note', 2000);
  if ('error' in note) return jsonResponse({ error: note.error }, 400);

  let startedAt = new Date().toISOString();
  if (body.started_at !== undefined) {
    const parsedStart = parseIsoUtc(body.started_at, 'started_at');
    if ('error' in parsedStart) return jsonResponse({ error: parsedStart.error }, 400);
    startedAt = parsedStart.value;
  }

  let source: 'api' | 'cli' = 'api';
  if (body.source !== undefined) {
    if (typeof body.source !== 'string' || !ALLOWED_SOURCES.has(body.source)) {
      return jsonResponse({ error: 'source must be api or cli.' }, 400);
    }
    source = body.source as 'api' | 'cli';
  }

  const { data, error } = await admin
    .from('task_executions')
    .insert({
      user_id: userId,
      task_id: taskId,
      parent_execution_id: parentId,
      origin,
      actor_type: actorType,
      actor_label: actorType === 'self' ? null : label.value,
      started_at: startedAt,
      ended_at: null,
      status: 'running',
      source,
      external_id: externalId,
      note: note.value,
    })
    .select()
    .single();

  if (error) {
    // A concurrent retry with the same external_id: return the winner.
    if (externalId && error.code === '23505') {
      const { data: existing } = await admin
        .from('task_executions')
        .select('*')
        .eq('user_id', userId)
        .eq('external_id', externalId)
        .maybeSingle();
      if (existing) return jsonResponse({ execution: existing, idempotent: true }, 200);
    }
    console.error(`[executions/start] insert failed user=${userId}: ${error.message}`);
    return jsonResponse({ error: 'Could not start execution.' }, 400);
  }

  return jsonResponse({ execution: data }, 201);
}

export function GET() {
  return methodNotAllowed('POST');
}
