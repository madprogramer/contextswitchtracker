/**
 * Inferred relationship matrix between single-category task lists and
 * multi-tag timeline evidence.
 *
 * There is no manual matrix editor: relationships are inferred from
 * (1) existing name/category overlap between task lists and timeline tags and
 * (2) provenance already present in linked tasks (`tasks.source_event_id`) and
 * their event tags. The result is advisory — tasks keep their own single list.
 */

export type MatrixTag = { id: string; name: string; category?: string | null };
export type MatrixList = { id: string; name: string };
export type MatrixTask = { list_id?: string | null; source_event_id?: string | null };
export type MatrixEventTag = { event_id: string; tag_id: string };
export type MatrixOutcome = { listId?: string | null; outcome: 'success' | 'failed' };

export type CategoryTagMatrix = {
  /** Task list id → related timeline tag ids (many-to-many). */
  listToTags: Record<string, string[]>;
  /** Timeline tag id → related task list ids. */
  tagToLists: Record<string, string[]>;
};

export type OutcomeTagRollup = {
  tagId: string;
  tagName: string;
  success: number;
  failed: number;
  total: number;
};

/** Case/space/punctuation-insensitive key, e.g. "Project X" ≈ "project-x". */
export function categoryKey(value: string | null | undefined): string {
  return (value ?? '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function addLink(map: Record<string, Set<string>>, from: string, to: string) {
  const set = map[from] ?? new Set<string>();
  set.add(to);
  map[from] = set;
}

/**
 * Pure inference. Lists/tags are matched by normalized name against tag name or
 * tag category; linked tasks add co-occurrence support from their source event's
 * tags. Results are deterministic in input order.
 */
export function inferCategoryTagMatrix(
  tags: MatrixTag[],
  lists: MatrixList[],
  tasks: MatrixTask[] = [],
  eventTags: MatrixEventTag[] = [],
): CategoryTagMatrix {
  const listToTags: Record<string, Set<string>> = {};
  const tagToLists: Record<string, Set<string>> = {};

  for (const list of lists) {
    const key = categoryKey(list.name);
    if (!key) continue;
    for (const tag of tags) {
      if (categoryKey(tag.name) === key || categoryKey(tag.category) === key) {
        addLink(listToTags, list.id, tag.id);
        addLink(tagToLists, tag.id, list.id);
      }
    }
  }

  const tagsByEvent = new Map<string, string[]>();
  for (const link of eventTags) {
    const list = tagsByEvent.get(link.event_id);
    if (list) list.push(link.tag_id);
    else tagsByEvent.set(link.event_id, [link.tag_id]);
  }
  for (const task of tasks) {
    if (!task.list_id || !task.source_event_id) continue;
    for (const tagId of tagsByEvent.get(task.source_event_id) ?? []) {
      addLink(listToTags, task.list_id, tagId);
      addLink(tagToLists, tagId, task.list_id);
    }
  }

  const ordered: Record<string, string[]> = {};
  for (const list of lists) {
    const set = listToTags[list.id];
    if (!set || set.size === 0) continue;
    ordered[list.id] = tags.filter((t) => set.has(t.id)).map((t) => t.id);
  }
  const orderedTags: Record<string, string[]> = {};
  for (const tag of tags) {
    const set = tagToLists[tag.id];
    if (!set || set.size === 0) continue;
    orderedTags[tag.id] = lists.filter((l) => set.has(l.id)).map((l) => l.id);
  }
  return { listToTags: ordered, tagToLists: orderedTags };
}

/** Suggest one task list for an event carrying the given tags (highest overlap, stable tie-break). */
export function suggestListIdForTags(
  tagIds: string[],
  matrix: CategoryTagMatrix,
  lists: MatrixList[],
): string | null {
  if (tagIds.length === 0) return null;
  const wanted = new Set(tagIds);
  let bestId: string | null = null;
  let bestScore = 0;
  for (const list of lists) {
    const related = matrix.listToTags[list.id] ?? [];
    const score = related.reduce((n, tagId) => n + (wanted.has(tagId) ? 1 : 0), 0);
    if (score > bestScore || (score === bestScore && score > 0 && bestId && list.name.localeCompare(lists.find((l) => l.id === bestId!)?.name ?? '') < 0)) {
      bestScore = score;
      bestId = list.id;
    }
  }
  return bestId;
}

/** Related timeline tags for a task list (for provenance when creating evidence from a task). */
export function tagIdsForList(listId: string | null | undefined, matrix: CategoryTagMatrix): string[] {
  if (!listId) return [];
  return matrix.listToTags[listId] ?? [];
}

/** Roll task outcomes up by inferred timeline tag as secondary context (never counted as timeline activity). */
export function rollupOutcomesByTag(
  outcomes: MatrixOutcome[],
  matrix: CategoryTagMatrix,
  tags: MatrixTag[],
): OutcomeTagRollup[] {
  const byTag = new Map<string, { success: number; failed: number }>();
  for (const row of outcomes) {
    if (!row.listId) continue;
    for (const tagId of matrix.listToTags[row.listId] ?? []) {
      const entry = byTag.get(tagId) ?? { success: 0, failed: 0 };
      if (row.outcome === 'success') entry.success += 1;
      else entry.failed += 1;
      byTag.set(tagId, entry);
    }
  }
  return tags
    .filter((t) => byTag.has(t.id))
    .map((t) => {
      const counts = byTag.get(t.id)!;
      return {
        tagId: t.id,
        tagName: t.name,
        success: counts.success,
        failed: counts.failed,
        total: counts.success + counts.failed,
      };
    })
    .sort((a, b) => b.total - a.total || a.tagName.localeCompare(b.tagName));
}
