import { LIFECYCLE_COLORS, LIFECYCLE_LABELS, type LifecycleStatus } from '@/lib/utils/lifecycle';

/** Shared lifecycle badge so goals and tasks use the same colours/wording (#29). */
export function StatusBadge({ status, title }: { status: LifecycleStatus; title?: string }) {
  return (
    <span title={title} className={`font-medium ${LIFECYCLE_COLORS[status]}`}>
      [{LIFECYCLE_LABELS[status]}]
    </span>
  );
}
