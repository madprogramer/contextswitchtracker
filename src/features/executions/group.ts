import type { TaskExecution } from './types';

/** Groups execution rows by task id for per-task panels (keeps original array order). */
export function groupExecutionsByTask(executions: TaskExecution[]): Map<string, TaskExecution[]> {
  const map = new Map<string, TaskExecution[]>();
  for (const e of executions) {
    const list = map.get(e.task_id);
    if (list) list.push(e);
    else map.set(e.task_id, [e]);
  }
  return map;
}
