/**
 * Catalogue of feature-usage telemetry events (#12, #14).
 *
 * Names only — never pass content, titles, notes, URLs, tokens or ids to
 * `track()`. Keep this list in sync with docs/TELEMETRY.md.
 */

export type TelemetryKind = 'page' | 'action';

export type TelemetryFeatureDef = {
  name: string;
  label: string;
  category: string;
  kind: TelemetryKind;
};

export const FEATURE_CATALOGUE = [
  // Pages
  { name: 'page.dashboard', label: 'Dashboard page', category: 'Pages', kind: 'page' },
  { name: 'page.tasks', label: 'Tasks page', category: 'Pages', kind: 'page' },
  { name: 'page.timeline', label: 'Timeline page', category: 'Pages', kind: 'page' },
  { name: 'page.goals', label: 'Goals page', category: 'Pages', kind: 'page' },
  { name: 'page.commitments', label: 'Commitments page', category: 'Pages', kind: 'page' },
  { name: 'page.interruptions', label: 'Interruptions page', category: 'Pages', kind: 'page' },
  { name: 'page.calendar', label: 'Calendar page', category: 'Pages', kind: 'page' },
  { name: 'page.load', label: 'Day load & clutter page', category: 'Pages', kind: 'page' },
  { name: 'page.outcomes', label: 'Outcomes & capacity page', category: 'Pages', kind: 'page' },
  { name: 'page.share', label: 'Share / export page', category: 'Pages', kind: 'page' },
  { name: 'page.data', label: 'Data page', category: 'Pages', kind: 'page' },
  { name: 'page.usage', label: 'Usage page', category: 'Pages', kind: 'page' },

  // Calendar
  { name: 'calendar.view.agenda', label: 'Calendar: agenda view', category: 'Calendar', kind: 'action' },
  { name: 'calendar.view.week', label: 'Calendar: week grid', category: 'Calendar', kind: 'action' },
  { name: 'calendar.task.quick_create', label: 'Calendar: task created in a slot', category: 'Calendar', kind: 'action' },
  { name: 'calendar.task.edit', label: 'Calendar: task quick-edited', category: 'Calendar', kind: 'action' },
  { name: 'calendar.event.create', label: 'Calendar: appointment/key date created', category: 'Calendar', kind: 'action' },
  { name: 'calendar.event.edit', label: 'Calendar: appointment/key date edited', category: 'Calendar', kind: 'action' },
  { name: 'calendar.event.delete', label: 'Calendar: appointment/key date deleted', category: 'Calendar', kind: 'action' },
  { name: 'calendar.day_light.set', label: 'Calendar: day light changed', category: 'Calendar', kind: 'action' },

  // Tasks
  { name: 'task.quick_add', label: 'Task quick-add', category: 'Tasks', kind: 'action' },
  { name: 'task.create', label: 'Task created on Tasks page', category: 'Tasks', kind: 'action' },
  { name: 'task.complete', label: 'Task marked done', category: 'Tasks', kind: 'action' },
  { name: 'task.import', label: 'Tasks imported from VTODO', category: 'Tasks', kind: 'action' },
  { name: 'task.bulk_schedule', label: 'Tasks: bulk start/due assigned', category: 'Tasks', kind: 'action' },
  { name: 'task.export_ics', label: 'Task exported as .ics', category: 'Tasks', kind: 'action' },
  { name: 'task.overdue_badge_click', label: 'Overdue badge clicked', category: 'Tasks', kind: 'action' },
  { name: 'task.carryover', label: 'Task carried over to today', category: 'Tasks', kind: 'action' },
  { name: 'task.fail', label: 'Task marked failed', category: 'Tasks', kind: 'action' },
  { name: 'task.reset', label: 'Task reset to needs action', category: 'Tasks', kind: 'action' },
  { name: 'task.link', label: 'Task linked to a goal', category: 'Tasks', kind: 'action' },
  { name: 'task.unlink', label: 'Task unlinked from a goal', category: 'Tasks', kind: 'action' },
  { name: 'task.dependency.add', label: 'Task dependency added', category: 'Tasks', kind: 'action' },
  { name: 'task.dependency.update', label: 'Task dependency hard/soft changed', category: 'Tasks', kind: 'action' },
  { name: 'task.dependency.waive', label: 'Task dependency waived or restored', category: 'Tasks', kind: 'action' },
  { name: 'task.dependency.remove', label: 'Task dependency unlinked', category: 'Tasks', kind: 'action' },
  { name: 'task.load.push', label: 'Day load: tasks/events rescheduled later', category: 'Tasks', kind: 'action' },
  { name: 'task.load.split', label: 'Day load: cluttered day split across later days', category: 'Tasks', kind: 'action' },
  { name: 'task.convert_to_goal', label: 'Task converted to a goal', category: 'Tasks', kind: 'action' },
  { name: 'task.convert_to_event', label: 'Task converted to linked calendar event (archived)', category: 'Tasks', kind: 'action' },
  { name: 'event.convert_to_task', label: 'Calendar event converted to linked task (evidence kept)', category: 'Tasks', kind: 'action' },
  { name: 'task.outcome.note', label: 'Task outcome note saved', category: 'Tasks', kind: 'action' },
  { name: 'task.outcome.record_evidence', label: 'Task outcome explicitly recorded as Timeline evidence', category: 'Tasks', kind: 'action' },
  { name: 'task.outcome.restore', label: 'Archived task restored from Outcomes', category: 'Tasks', kind: 'action' },
  { name: 'task.outcome.hard_delete', label: 'Archived task permanently deleted with outcome history', category: 'Tasks', kind: 'action' },
  { name: 'task.execution.start', label: 'Task execution started', category: 'Tasks', kind: 'action' },
  { name: 'task.execution.log', label: 'Task execution logged (completed)', category: 'Tasks', kind: 'action' },
  { name: 'task.execution.stop', label: 'Task execution stopped', category: 'Tasks', kind: 'action' },
  { name: 'task.execution.edit', label: 'Task execution edited', category: 'Tasks', kind: 'action' },
  { name: 'task.execution.delete', label: 'Task execution deleted', category: 'Tasks', kind: 'action' },
  { name: 'automation.token.create', label: 'Automation API token created', category: 'Tasks', kind: 'action' },
  { name: 'automation.token.rotate', label: 'Automation API token rotated', category: 'Tasks', kind: 'action' },
  { name: 'automation.token.delete', label: 'Automation API token deleted', category: 'Tasks', kind: 'action' },

  // Timeline
  { name: 'timeline.event.create', label: 'Timeline: event logged', category: 'Timeline', kind: 'action' },
  { name: 'timeline.interruption.create', label: 'Timeline: interruption logged', category: 'Timeline', kind: 'action' },
  { name: 'timeline.metric.log', label: 'Timeline: metric logged', category: 'Timeline', kind: 'action' },
  { name: 'timeline.tag.create', label: 'Timeline: tag created', category: 'Timeline', kind: 'action' },
  { name: 'timeline.export_selected', label: 'Timeline: selected events exported', category: 'Timeline', kind: 'action' },
  { name: 'timeline.heatmap.view', label: 'Timeline: heatmap opened', category: 'Timeline', kind: 'action' },
  { name: 'timeline.heatmap.chars', label: 'Timeline: heatmap character view', category: 'Timeline', kind: 'action' },
  { name: 'timeline.metrics.view', label: 'Timeline: metrics opened', category: 'Timeline', kind: 'action' },
  { name: 'timeline.delegations.view', label: 'Timeline: stacked delegations opened', category: 'Timeline', kind: 'action' },

  // Goals
  { name: 'goal.create', label: 'Goal created', category: 'Goals', kind: 'action' },
  { name: 'goal.status', label: 'Goal status changed', category: 'Goals', kind: 'action' },
  { name: 'goal.carryover', label: 'Goals carried over', category: 'Goals', kind: 'action' },
  { name: 'goal.reorder', label: 'Goal reordered', category: 'Goals', kind: 'action' },
  { name: 'goal.link', label: 'Goal linked to a task', category: 'Goals', kind: 'action' },
  { name: 'goal.unlink', label: 'Goal unlinked from a task', category: 'Goals', kind: 'action' },
  { name: 'goal.convert_to_task', label: 'Goal converted to a task', category: 'Goals', kind: 'action' },

  // Commitments
  { name: 'commitment.create', label: 'Commitment created', category: 'Commitments', kind: 'action' },
  { name: 'commitment.edit', label: 'Commitment edited', category: 'Commitments', kind: 'action' },
  { name: 'commitment.history_view', label: 'Commitment history opened', category: 'Commitments', kind: 'action' },

  // Sharing
  { name: 'share.link.create', label: 'Share link created', category: 'Sharing', kind: 'action' },
  { name: 'share.link.rotate', label: 'Share link rotated', category: 'Sharing', kind: 'action' },
  { name: 'share.link.delete', label: 'Share link deleted', category: 'Sharing', kind: 'action' },
  { name: 'share.link.preview', label: 'Share link previewed', category: 'Sharing', kind: 'action' },
  { name: 'share.day_light.set', label: 'Share page: day light changed', category: 'Sharing', kind: 'action' },
  { name: 'share.export_ics', label: 'One-off schedule .ics download', category: 'Sharing', kind: 'action' },
  { name: 'share.export_text', label: 'One-off schedule text copied', category: 'Sharing', kind: 'action' },
  { name: 'share.export_today_ics', label: 'Today\'s schedule .ics download', category: 'Sharing', kind: 'action' },
  { name: 'share.export_today_text', label: 'Today\'s schedule copied as text', category: 'Sharing', kind: 'action' },
  { name: 'share.export_tomorrow_ics', label: 'Tomorrow\'s schedule .ics download', category: 'Sharing', kind: 'action' },
  { name: 'share.export_tomorrow_text', label: 'Tomorrow\'s schedule copied as text', category: 'Sharing', kind: 'action' },
  { name: 'share.personal_feed.create', label: 'Personal feed created', category: 'Sharing', kind: 'action' },
  { name: 'share.personal_feed.rotate', label: 'Personal feed token rotated', category: 'Sharing', kind: 'action' },
  { name: 'share.preferences_save', label: 'Sharing preferences saved', category: 'Sharing', kind: 'action' },

  // External calendars
  { name: 'external.add', label: 'External calendar added', category: 'External calendars', kind: 'action' },
  { name: 'external.refresh', label: 'External calendars refreshed', category: 'External calendars', kind: 'action' },
  { name: 'external.import_event', label: 'External event imported as event', category: 'External calendars', kind: 'action' },
  { name: 'external.import_task', label: 'External event imported as task', category: 'External calendars', kind: 'action' },

  // Data export
  { name: 'data.export_token.create', label: 'Export token created', category: 'Data', kind: 'action' },
  { name: 'data.export_token.rotate', label: 'Export token rotated', category: 'Data', kind: 'action' },
  { name: 'data.json_preview', label: 'JSON export opened', category: 'Data', kind: 'action' },

  // Attachments
  { name: 'attachment.upload', label: 'Photo/file attachment uploaded', category: 'Attachments', kind: 'action' },
  { name: 'attachment.view', label: 'Attachment preview opened', category: 'Attachments', kind: 'action' },
  { name: 'attachment.delete', label: 'Attachment deleted', category: 'Attachments', kind: 'action' },
  { name: 'attachment.copy', label: 'Attachment copied during conversion', category: 'Attachments', kind: 'action' },

  // Telemetry itself
  { name: 'telemetry.enabled', label: 'Telemetry turned on', category: 'Telemetry', kind: 'action' },
] as const satisfies readonly TelemetryFeatureDef[];

export type FeatureName = (typeof FEATURE_CATALOGUE)[number]['name'];

export const FEATURE_NAMES: readonly string[] = FEATURE_CATALOGUE.map((f) => f.name);

export function isKnownFeature(name: string): boolean {
  return FEATURE_NAMES.includes(name);
}

export function featureDef(name: string): TelemetryFeatureDef | undefined {
  return FEATURE_CATALOGUE.find((f) => f.name === name);
}

/** Safe label for any event name (including retired/unknown ones). */
export function featureLabel(name: string): string {
  return featureDef(name)?.label ?? name;
}

export function featureCategory(name: string): string {
  return featureDef(name)?.category ?? 'Retired';
}
