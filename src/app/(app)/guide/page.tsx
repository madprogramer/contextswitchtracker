import Link from 'next/link';

export default function GuidePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Guides</h1>
        <p className="text-sm text-gray-500">
          Short, click-by-click recipes for common CST tasks. More guides are planned in GitHub issue #17.
        </p>
      </div>

      <article id="tasks-goals" className="space-y-4 rounded border p-4 scroll-mt-4">
        <div>
          <h2 className="text-xl font-semibold">Link tasks and daily goals</h2>
          <p className="text-sm text-gray-600">
            Use this when a promise or responsibility (task) supports a daily hypothesis (goal), or when the same item
            belongs on both lists. Tasks and goals stay separate tables, but can be linked many-to-many and converted
            both ways.
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="font-medium">What each list is for</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              <strong>Tasks</strong> (<Link href="/tasks" className="underline">/tasks</Link>) = promises (to yourself
              or others) or responsibilities. They keep the CalDAV/VTODO shape (<code>UID</code>, <code>STATUS</code>,{' '}
              <code>PRIORITY</code>, dates, lists) and have no manual drag ordering — lists and taxonomy stay primary.
            </li>
            <li>
              <strong>Goals</strong> (<Link href="/goals" className="underline">/goals</Link>) = today&apos;s
              falsifiable agenda hypotheses (<code>done when…</code> criterion). They can fail if impossible or carry
              over if unfinished at the end of the day; they stay private to <code>/goals</code> + data export (never
              in calendar, share links, feeds or <code>.ics</code>).
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Link an existing task and goal</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              On <Link href="/tasks" className="underline">Tasks</Link>, click <strong>+ Link goal</strong> on a task
              row. Search the compact picker by goal title or date and pick a goal (or press Enter for the first match).
              Repeat to link more goals; linked goals show as truncated chips.
            </li>
            <li>
              Or on <Link href="/goals" className="underline">Goals</Link>, open a goal row&apos;s{' '}
              <strong>Linked tasks</strong> box and click <strong>+ Link task</strong>. Search by title and pick a
              task; linked tasks show as truncated chips.
            </li>
            <li>
              Remove a link with the <strong>×</strong> chip on Tasks or <strong>unlink</strong> on a goal row. Links
              are stored in <code>goal_tasks</code> (owner-only RLS) and survive only while both items exist.
            </li>
            <li>
              <strong>Carried-over goals are one logical goal.</strong> Each carry-over creates a new dated version
              snapshot (shared <code>goals.lineage_id</code>) so edits to title, criterion or notes remain visible, but
              Goals collapses the chain into one card at its latest visible version with an expandable{' '}
              <strong>Goal history</strong> of earlier snapshots. Task links move to the logical goal once: a task shows
              one <code>goal:</code> chip (labelled <code>carried N×</code> if applicable), the goal picker offers one
              entry per lineage, and unlinking removes the association across the whole lineage.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Convert between a task and a goal</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              <strong>Task → goal:</strong> on a task row click <strong>Convert to today&apos;s goal</strong>. CST
              creates a new goal dated today (notes copied, status mapped: completed→done, cancelled→failed,
              open→pending), links it to the task, and copies the task&apos;s attachments.
            </li>
            <li>
              <strong>Goal → task:</strong> on a goal row click <strong>Convert to task</strong>. CST creates a CalDAV
              task with the goal notes plus <code>Done when: &lt;criterion&gt;</code>, a date-only due at the end of the
              goal&apos;s date, mapped status (done→completed, failed→cancelled, pending/carried→needs action), copies
              attachments, and links the task back.
            </li>
            <li>The original item is kept; edit or delete it separately if you no longer need it.</li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Task carry-over and failure</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Open tasks whose due date is before today&apos;s local date show the shared <strong>carried</strong> badge
              and appear in <strong>Carried over from previous days</strong>.
            </li>
            <li>
              Click <strong>Carry over</strong> on a row (or <strong>Carry over all to today</strong>) to move its due
              date to today at the same time; date-only tasks stay end-of-day.
            </li>
            <li>
              Click <strong>Failed</strong> to mark it failed (<code>STATUS:CANCELLED</code> in VTODO/ICS) or{' '}
              <strong>Reset</strong> to return it to <code>NEEDS-ACTION</code>. Completed/failed tasks live under{' '}
              <strong>Done / failed</strong> and can be reset from there.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">One-way completion propagation</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Marking a goal <strong>done</strong> automatically completes its linked open tasks (cancelled or
              already-completed tasks are left alone) and stamps <code>goal_completed_at</code> on linked metric
              observations without inventing values.
            </li>
            <li>
              Resetting that goal clears the metric completion stamp, but <strong>does not</strong> re-open tasks.
            </li>
            <li>
              Completing tasks or logging metrics never changes a goal&apos;s status automatically — goals require
              your own assessment against the <code>done when…</code> criterion.
            </li>
          </ol>
        </section>
      </article>

      <article id="task-load" className="space-y-4 rounded border p-4 scroll-mt-4">
        <div>
          <h2 className="text-xl font-semibold">Day load and clutter management</h2>
          <p className="text-sm text-gray-600">
            Use <Link href="/load" className="underline">Load</Link> when several days feel packed with starting tasks,
            ongoing work, deadlines and calendar events. It shows each upcoming day&apos;s intensity and lets you push or
            split overloaded clusters with a preview — dates never change until you click <strong>Apply</strong>.
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="font-medium">Read day intensity and clusters</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              Pick a horizon preset (14, 30, 60, 90, 180 or 365 days) or enter a custom 1–730 day horizon and click{' '}
              <strong>Set</strong>. Each day counts open, non-archived tasks that <strong>start</strong> that day, are{' '}
              <strong>due</strong> that day, or are <strong>ongoing</strong> (status <code>IN-PROCESS</code> with the
              day between start and due), plus calendar <strong>appointments</strong> and <strong>key dates</strong>.
              Pending tasks with a wide start→due window count only on their start and due days — not every day in
              between — and timeline logs are not counted. A task that starts and is due the same day counts once as
              starting. Linked task ↔ event pairs are coalesced so a converted item does not count twice.
            </li>
            <li>
              Score = active tasks occupying that day + events. Default levels: <strong>calm 0–2</strong>,{' '}
              <strong>busy 3–4</strong>, <strong>cluttered 5+</strong>. Calm days are white/green, busy amber, cluttered
              red. Each day card breaks the score down by starts, ongoing, due, events and blocked tasks.
            </li>
            <li>
              Tasks that are blocked by an active hard prerequisite show a <strong>blocked by …</strong> badge and link
              to the task row on <Link href="/tasks" className="underline">Tasks</Link>. Contiguous busy/cluttered days
              form a <strong>cluster</strong>; cluster cards show the range, peak day and clustered day count.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Push or split a day or cluster</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              On a day with tasks or events: <strong>Push +1d</strong> shifts that day&apos;s anchored tasks and events
              one day later; <strong>Next calm day</strong> shifts them to the next day below the busy threshold;{' '}
              <strong>Split</strong> spreads movable tasks and events onto later days with room until the source day is
              at or below the busy threshold. On a cluster use <strong>Push cluster +1d</strong> or{' '}
              <strong>Split peak day</strong>.
            </li>
            <li>
              Only whole open tasks whose start or due anchors them to the selected day move (including a pending task
              due that day whose start was earlier — moving it shifts both dates later), and calendar appointments/key
              dates on that day move as whole events. A repeated event shifts its whole series (the preview warns).
              Ongoing in-process spans stay put because moving them cannot reduce that day. Split warnings break down
              what remains (events, ongoing tasks, in-process tasks due that day) and when movable items did not fit
              within the horizon — pick a longer horizon to spread further.
            </li>
            <li>
              A preview lists every move with old → new day and reason (push, split, or dependency cascade), shows each
              affected day&apos;s before → after intensity, and lists warnings. Override any move before applying: edit
              its target date to move it <strong>earlier or later</strong> (hard dependencies still cascade so
              precedence holds), click <strong>Keep original</strong> to skip it, or <strong>Reset edits</strong> to
              return to the suggestion. Click <strong>Discard</strong>/<strong>Cancel</strong> to leave everything
              untouched, or <strong>Apply N move(s)</strong> to update task start/due dates (and bump VTODO{' '}
              <code>SEQUENCE</code>) and event start/end dates.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Dependencies, events and history</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              Hard dependencies are never violated: when a prerequisite moves later, open hard dependents that would
              start or finish before it cascade later (shown as <strong>dependency · after “…”</strong> in the preview).
              Completed/archived tasks are left alone; waived edges are ignored. Soft dependencies are advisory only —
              they produce a warning instead of being moved.
            </li>
            <li>
              Push/split changes only scheduled dates: task start/due and event start/end. Statuses, outcomes, notes,
              links and history are untouched; dates are never rewritten silently. This builds on{' '}
              <Link href="/guide#task-dependencies" className="underline">task dependencies</Link> and the same
              display rules as Calendar.
            </li>
            <li>
              <strong>Next calm day</strong> is always computed later than the selected day within the horizon. Moving a
              task or event beyond the horizon still applies but is flagged in the preview.
            </li>
          </ul>
        </section>
      </article>

      <article id="task-dependencies" className="space-y-4 rounded border p-4 scroll-mt-4">
        <div>
          <h2 className="text-xl font-semibold">Task dependencies (precedence, waiting for, blocking)</h2>
          <p className="text-sm text-gray-600">
            Use dependencies when one task cannot be considered ready until another task has successfully finished.
            Precedence is deliberately separate from decomposition (<code>tasks.parent_id</code>) and from goal alignment
            (<code>goal_tasks</code>): a task can be a subtask, serve a goal, and also wait on another task.
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="font-medium">Add a dependency on Tasks</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              On <Link href="/tasks" className="underline">Tasks</Link>, open a task row&apos;s{' '}
              <strong>Dependencies</strong> panel and click <strong>+ Waiting for</strong> to choose the prerequisite
              that must finish first, or <strong>+ Blocks</strong> to choose another task that waits on this one. The
              searchable picker shows each candidate&apos;s status and due date.
            </li>
            <li>
              Pick <strong>hard</strong> (default) or <strong>soft</strong> as the kind for new edges. Hard dependencies
              gate the derived <strong>blocked</strong> / <strong>ready</strong> state; soft dependencies are advisory
              only. Add an optional note per edge, switch hard/soft later, or use <strong>waive</strong> / <strong>restore</strong>{' '}
              and <strong>unlink</strong>.
            </li>
            <li>
              Cycles and self-dependencies are rejected in the UI and at the database trigger/RPC boundary. The database
              enforces owner-only RLS and prevents cross-owner edges.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">What blocked and ready mean</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              Blocked/ready is <strong>derived</strong>, never a new non-standard VTODO status. A task is blocked while an
              active hard prerequisite is not successfully <code>COMPLETED</code>. Only a non-archived{' '}
              <code>COMPLETED</code> task satisfies a hard dependency.
            </li>
            <li>
              A failed/cancelled prerequisite (<code>STATUS:CANCELLED</code>) or an archived/missing prerequisite does
              not silently satisfy the dependency. Waive or unlink the edge explicitly, or restore the prerequisite.
            </li>
            <li>
              Task badges show <strong>blocked · n waiting</strong>, <strong>waiting (soft)</strong>,{' '}
              <strong>ready</strong>, and <strong>blocks n</strong>. Use the readiness filter next to the list filter to
              show only ready or blocked tasks.
            </li>
            <li>
              Dependency rows show delegation awareness from the execution ledger: if a prerequisite (or dependent) is
              currently running under a person/machine delegation, the row labels that actor.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">After-the-fact dependencies and history</h3>
          <p className="text-sm">
            Adding a dependency after dates or closures already exist never rewrites task dates, <code>closed_at</code>,
            outcomes, or timeline history. Instead, the panel shows advisory scheduling warnings when a prerequisite is
            due after this task, has no due date, failed, or is archived — suggesting a schedule change or delegating the
            prerequisite. You decide explicitly; nothing is silently moved.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Standards, export, import and privacy</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              Export uses RFC 5545 / RFC 9253 <code>RELATED-TO</code> only (no custom dependency property): the blocked
              task carries <code>RELATED-TO;RELTYPE=DEPENDS-ON:&lt;prerequisite UID&gt;</code>; for hard precedence the
              prerequisite component carries <code>RELATED-TO;RELTYPE=FINISHTOSTART:&lt;blocked task UID&gt;</code> per
              RFC 9253 direction (predecessor points to successor). Existing{' '}
              <code>RELATED-TO;RELTYPE=PARENT</code> subtasks are unchanged.
            </li>
            <li>
              VTODO import resolves both relation directions after all tasks exist: <code>DEPENDS-ON</code> becomes a
              soft CST edge, and <code>FINISHTOSTART</code> becomes a hard edge (blocked successor depends on
              predecessor). If both describe the same pair, hard wins; cycles are skipped.
            </li>
            <li>
              Personal feeds and full share links project the standards relations between included fully visible tasks.
              Yellow/red redacted items strip dependency metadata, and relations are dropped when either endpoint is
              not fully visible. The owner JSON/ZIP data export includes the <code>task_dependencies</code> dataset.
            </li>
          </ul>
        </section>
      </article>

      <article id="calendar-entries" className="space-y-4 rounded border p-4 scroll-mt-4">
        <div>
          <h2 className="text-xl font-semibold">Add appointments, key dates and change category</h2>
          <p className="text-sm text-gray-600">
            Calendar holds three event categories alongside tasks: <strong>Timeline log</strong> (activity markers),{' '}
            <strong>Appointment</strong> and <strong>Key date</strong> (renewals, deadlines). Click any task or event on{' '}
            <Link href="/calendar" className="underline">Calendar</Link> to edit it. Task ↔ event conversions are
            non-destructive and keep provenance on both sides; converted tasks are archived (not deleted) under{' '}
            <Link href="/outcomes" className="underline">Outcomes &amp; capacity</Link>.
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="font-medium">Create an appointment or key date</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Open <Link href="/calendar" className="underline">Calendar</Link> and click{' '}
              <strong>+ Task</strong>, <strong>+ Appointment</strong> or <strong>+ Key date</strong> in the header, or
              a day/slot&apos;s <strong>+ new</strong> area and pick the category in the form.
            </li>
            <li>
              Appointments/key dates take a title, privacy light, <strong>All day</strong> or start/end date+time
              (an all-day end date is inclusive and spans multiple days), optional <strong>Location</strong>, repeat
              (<strong>Daily / Weekly / Monthly / Yearly</strong>) and notes. Tasks keep the quick-add syntax.
            </li>
            <li>
              Click <strong>Add</strong>. Click any event on Agenda or Week to open its editor: edit title, category,
              privacy, all-day/dates, location, recurrence, notes, attachments, delete or <strong>Create linked task</strong>.
              Editing, deleting or converting a recurring occurrence applies to the whole series.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Categories, privacy and exports</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              <strong>Timeline log</strong> appears on Timeline, Heatmap, Dashboard timeline and Delegations context as
              well as Calendar. <strong>Appointment</strong> and <strong>Key date</strong> appear on Calendar, share
              links, feeds, <code>.ics</code> and text exports — not Timeline/Heatmap.
            </li>
            <li>
              Every event has its own traffic light. Shares/exports use the least transparent of link × day light(s) ×
              event light; yellow/red strips category, location, recurrence and attachment links. A less transparent
              day inside a multi-day span or recurring occurrence&apos;s day also caps that entry.
            </li>
            <li>
              Calendar entries export with <code>VALUE=DATE</code> all-day spans (exclusive <code>DTEND</code>),
              explicit timed ends, <code>LOCATION</code> and <code>RRULE</code>. The personal feed publishes recurring
              masters; share links expand recurring entries inside the feed window so each occurrence is checked
              against the day lights.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Convert between tasks and events (non-destructive)</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              <strong>Task → event:</strong> on <Link href="/tasks" className="underline">Tasks</Link> click{' '}
              <strong>Convert to event</strong> on any row — including <strong>Done / failed</strong> historical tasks
              (or in a Calendar task&apos;s editor). CST creates a linked appointment keeping title, notes, dates
              (date-only becomes all-day) and privacy, copies attachments, and archives the task
              (<code>archived_at</code>) instead of deleting it. Undated historical tasks use{' '}
              <code>completed_at</code>, else <code>created_at</code>, else now.
            </li>
            <li>
              <strong>Event → task:</strong> in the Calendar or Timeline editor click <strong>Create linked task</strong>.
              Schedule (including all-day/multi-day spans), notes, privacy and attachments carry over, and a task list is
              suggested from the event&apos;s tags using the inferred category ↔ tag mapping. The event, its tags and
              attachments stay as evidence.
            </li>
            <li>
              <strong>Provenance &amp; coalescing:</strong> links persist both ways (<code>events.source_task_id</code>{' '}
              and <code>tasks.source_event_id</code>). Calendar, feeds and exports show a linked task ↔ event pair as one
              logical item. Task lifecycle milestones (created → started → completed/failed) render inline on the
              Calendar item instead of creating duplicate timeline rows.
            </li>
            <li>
              <strong>Event category:</strong> edit an event on Calendar and change <strong>Entry category</strong>{' '}
              between <strong>Timeline log</strong>, <strong>Appointment</strong> and <strong>Key date</strong>. Moving
              to Timeline log adds it to Timeline/Heatmap; moving a log out removes it from Timeline while keeping it on
              Calendar.
            </li>
          </ol>
        </section>
      </article>

      <article id="outcomes" className="space-y-4 rounded border p-4 scroll-mt-4">
        <div>
          <h2 className="text-xl font-semibold">Outcomes, capacity and archived tasks</h2>
          <p className="text-sm text-gray-600">
            Tasks are falsifiable commitments: successful and failed closures are durable evidence of your execution
            capacity. Open <Link href="/outcomes" className="underline">Outcomes &amp; capacity</Link> to review them.
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="font-medium">Durable outcomes and optional notes</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              Completing or failing a task writes an append-only <code>task_outcomes</code> row with the explicit{' '}
              <code>closed_at</code> moment and outcome (<strong>success</strong> / <strong>failed</strong>). Re-opening,
              editing or archiving the task never erases that history.
            </li>
            <li>
              On <Link href="/tasks" className="underline">Tasks</Link> or <strong>Outcomes &amp; capacity</strong>, add
              an optional closure/learning note to a closed task. Notes are task-outcome metadata only — they never
              block completion/failure and never auto-create Timeline entries.
            </li>
            <li>
              To keep a lesson as evidence, click <strong>Record as Timeline evidence</strong> on an outcome row. This
              explicitly creates a <code>kind=&apos;log&apos;</code> Timeline event with the task&apos;s privacy and any
              inferred list tags attached.
            </li>
            <li>
              The Calendar shows inline lifecycle milestones (created → started → completed/failed) on task items, and
              the Task history chart on Tasks reads closes from the durable outcome ledger.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Inferred category ↔ tag rollups</h3>
          <p className="text-sm">
            Tasks keep one category/list; timeline evidence keeps many tags. Outcomes &amp; capacity rolls outcomes up
            by inferred related tags using normalized name/category overlap and linked task→event provenance. There is
            no manual matrix editor — links are inferred and advisory, and tag rollups are secondary context, not
            timeline activity.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Archive, restore and hard delete</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Tasks converted to events are <strong>archived</strong>: hidden from active task lists, Calendar task
              queries, feeds and shares, but still stored and listed under <strong>Archived &amp; converted tasks</strong>.
            </li>
            <li>
              Click <strong>Restore to active</strong> to return an archived task to active lists. Storage is preserved.
            </li>
            <li>
              <strong>Hard delete…</strong> requires a second click and permanently removes the task, its attachments and
              its outcome rows (cascading the history). Archive is not delete.
            </li>
            <li>
              Shared/exported schedules omit archived tasks and strip outcome/provenance metadata at yellow/red; shared
              attachment downloads reject archived tasks.
            </li>
          </ol>
        </section>
      </article>

      <article id="task-time" className="space-y-4 rounded border p-4 scroll-mt-4">
        <div>
          <h2 className="text-xl font-semibold">Track own, machine and delegated task time</h2>
          <p className="text-sm text-gray-600">
            Use the execution ledger on <Link href="/tasks" className="underline">Tasks</Link> to separate your own time
            from machine/person delegated time, nest delegations, and feed runs from scripts. The stacked
            view lives in <Link href="/timeline" className="underline">Timeline</Link> → <strong>Delegations</strong>.
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="font-medium">Manual runs on a task</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              On <Link href="/tasks" className="underline">Tasks</Link>, click <strong>Track time</strong> /{' '}
              <strong>Runs (n)</strong> on a task row. The summary separates <strong>own</strong> time,{' '}
              <strong>delegated</strong> time and <strong>wall-clock</strong> union; summed run durations are also shown.
              The same tracker is on <Link href="/calendar" className="underline">Calendar</Link>: inline on Agenda task
              rows, and expanded inside the task editor when you select a task in Agenda or Week view. It also appears
              on the Dashboard <strong>Tasks: overdue &amp; next 7 days</strong> card and Timeline →{' '}
              <strong>Tasks today</strong> sidebar.
            </li>
            <li>
              Use <strong>Start own time</strong> (immediate own timer; actor = Me, root only),{' '}
              <strong>Start delegated time</strong> (opens the delegated form ready to start now; label, parent and
              origin optional), or <strong>+ Log / start a run</strong> for a custom or past run. Choose actor{' '}
              (<code>machine</code>, <code>person</code>, or <code>self</code>), an optional label (e.g.{' '}
              <code>local-sh</code>, <code>remote-ai</code>, or a person&apos;s name), optional parent delegation (same
              task), and for roots an initiation: <strong>Self-initiated</strong> (you started it yourself) or{' '}
              <strong>Requested by someone above me</strong> (a boss, manager, parent, etc. asked you). Leave End empty
              to start a live timer; enter Start and End to log a past completed/failed/cancelled run.
            </li>
            <li>
              Stop a running run with <strong>stop ✓ / fail / cancel</strong>; use <strong>edit</strong> for
              label/note/start/end/status, and <strong>delete</strong> to remove a node (nested delegations are removed
              too). Never store commands, prompts, outputs, env vars or secrets in labels/notes.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Automation API for scripts and remote runners</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              At the bottom of <Link href="/tasks" className="underline">Tasks</Link>, open{' '}
              <strong>Automation API &amp; tokens</strong>, enter a label and <strong>Create token</strong>. Copy it
              once — only its SHA-256 hash is stored; rotate/delete it if it leaks.
            </li>
            <li>
              Call <code>POST /api/executions/start</code> with{' '}
              <code>Authorization: Bearer &lt;token&gt;</code> and <code>task_id</code> or <code>task_uid</code> (plus
              optional <code>parent_execution_id</code>, <code>actor_label</code>, <code>started_at</code>,{' '}
              <code>external_id</code> for idempotency). Call <code>POST /api/executions/finish</code> with{' '}
              <code>execution_id</code> or <code>external_id</code> and optional <code>status</code>.
            </li>
            <li>
              To nest child delegations, pass the parent run UUID as <code>parent_execution_id</code> (shell wrappers
              can propagate it via <code>CST_PARENT_EXECUTION_ID</code>). All timestamps require ISO-8601 with a
              timezone and are stored in UTC. Tokens are rate limited and never logged; requests cannot contain or
              store secret-bearing fields beyond the optional note/label, so keep those clean.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Stacked delegation timeline</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Open <Link href="/timeline" className="underline">Timeline</Link> and choose the{' '}
              <strong>Delegations</strong> tab. Lanes stack top-to-bottom: the owner lane (own time + events and
              interruptions as context) sits first, then actor lanes grouped by type + label ordered by delegation depth.
            </li>
            <li>
              Parent→child runs of the same task are connected with dashed connectors; clicking a block highlights its
              lineage and opens details (task, actor, status, origin, source, times, duration, note). Running runs pulse
              and stay live. Filters cover actor types, running only and text; range uses the Timeline presets.
            </li>
            <li>
              On mobile or with screen readers/keyboard, open <strong>List view</strong> under the chart to select runs
              linearly. Executions are owner-only and never appear in share links, feeds, ICS or text exports; the JSON /
              ZIP data export includes them as <code>task_executions</code>.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Troubleshooting</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              <strong>401 invalid token:</strong> the token was deleted/rotated/disabled or copied wrong; create a new one
              on Tasks and update the runner environment.
            </li>
            <li>
              <strong>404 task / parent not found:</strong> <code>task_id</code>/<code>task_uid</code> and parents must
              belong to the same account and task.
            </li>
            <li>
              <strong>End time error:</strong> leave End empty for live runs; for terminal runs ended_at must be after
              started_at.
            </li>
            <li>
              <strong>Missing table/column errors:</strong> run <code>supabase db push</code> to apply the task execution
              migrations.
            </li>
          </ul>
        </section>
      </article>

      <article id="export-today" className="space-y-4 rounded border p-4 scroll-mt-4">
        <div>
          <h2 className="text-xl font-semibold">Export just today&apos;s or tomorrow&apos;s events &amp; tasks</h2>
          <p className="text-sm text-gray-600">
            Use this when you want today&apos;s or tomorrow&apos;s schedule in a calendar app, an email, or a chat
            message — without subscribing to your whole feed. Export tomorrow is handy the night before to set up
            tomorrow&apos;s events.
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="font-medium">Option 1 — Download today or tomorrow as an .ics file (1 click)</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              On <Link href="/" className="underline">Today</Link>,{' '}
              <Link href="/calendar" className="underline">Calendar</Link>,{' '}
              <Link href="/tasks" className="underline">Tasks</Link> or{' '}
              <Link href="/timeline" className="underline">Timeline</Link>, find the shared{' '}
              <strong>traffic light</strong> and the <strong>Export today (.ics)</strong> /{' '}
              <strong>Export tomorrow (.ics)</strong> shortcuts in the header. Pick how much detail to export: green =
              full (title + notes, default; very long descriptions over 30 words are cut to 25 words +{' '}
              <code>…</code>), yellow = partial (shortened title — over 10 words cut to 8 + <code>…</code> — plus a
              description excerpt; close events merge), red = <code>Busy</code> blocks only (close events merge into
              one <code>Busy</code> block).
            </li>
            <li>
              Every export prefixes titles with your <strong>Sharing identity</strong> name, for example{' '}
              <code>Ahmet: Morning review</code> or <code>Ahmet: Busy</code>.
            </li>
            <li>
              Click <strong>Export today (.ics)</strong> or <strong>Export tomorrow (.ics)</strong>. Your browser
              downloads <code>cst-today-YYYY-MM-DD.ics</code> or <code>cst-tomorrow-YYYY-MM-DD.ics</code>.
            </li>
            <li>
              Open the file in Apple Calendar / Google Calendar / Outlook, or attach it to an email or calendar
              invite. Events are included as <code>VEVENT</code> blocks and tasks as <code>VTODO</code> to-dos plus a{' '}
              <code>VEVENT</code> mirror so calendar-only apps show them (tasks-only exports import fine; date-only
              tasks become all-day events).
            </li>
          </ol>
          <p className="text-xs text-gray-500">
            The selected day&apos;s <strong>day light</strong> and each <strong>task light</strong> still apply on top
            of your choice — the least transparent light wins (a green export light still turns a yellow day&apos;s
            items into shortened-title/excerpt items; each ▾ menu shows that day&apos;s day light). Today and tomorrow
            are independent: a red light on today does not redact tomorrow. On Calendar the shortcuts follow the active
            Tasks / Events / Interruptions checkboxes — uncheck Events and External calendars for a tasks-only export;
            each ▾ menu shows the active sources, and Calendar&apos;s Share / export and Share links carry those
            checkboxes into Send a schedule and new share links. Other pages default to events + tasks, and external
            calendars are never exported. Under yellow/red, tasks also drop completion status, priority, progress, sequence, source
            links and attachments. If that day&apos;s light or your sharing preferences cannot be loaded, that
            day&apos;s export is blocked rather than leaking detail. Event editors have their own per-event light;
            yellow/red hides event category, location, recurrence and attachments.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Option 2 — Copy today or tomorrow as text or Markdown</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Pick the shared <strong>traffic light</strong> (or the picker inside a day&apos;s{' '}
              <strong>▾</strong> menu).
            </li>
            <li>
              Open the <strong>▾</strong> next to the day you want and choose <strong>Copy today as text</strong> /{' '}
              <strong>Copy tomorrow as text</strong> (for chat/e-mail) or the matching{' '}
              <strong>Copy … as Markdown</strong> (for notes/tickets).
            </li>
            <li>
              Paste into your message. The menu shows how many items are included and that day&apos;s day light before
              you copy; redaction rules are the same as for the .ics download.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Option 3 — Share today or tomorrow with someone (privacy-safe)</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Open the day&apos;s <strong>▾</strong> menu and click{' '}
              <strong>Share today (privacy-safe)</strong> / <strong>Share tomorrow (privacy-safe)</strong>, or go to{' '}
              <Link href="/calendar/share?preset=today#export" className="underline">Calendar → Share / export</Link>{' '}
              and pick the Today or Tomorrow preset.
            </li>
            <li>
              The <strong>Send a schedule</strong> range is preset to <strong>Today</strong> or{' '}
              <strong>Tomorrow</strong>, and Calendar&apos;s source filters carry over. Pick the recipient&apos;s
              transparency (green = prefixed title + notes, yellow = shortened title + description excerpt, red ={' '}
              <code>Busy</code> blocks).
            </li>
            <li>
              Day lights and per-task lights still apply — the least transparent one wins. Descriptions are left out
              unless you tick <strong>Descriptions (long ones shortened; yellow excerpt)</strong>.
            </li>
            <li>
              Click <strong>Download .ics</strong> or <strong>Copy text</strong> to send it yourself.
            </li>
          </ol>
          <p className="text-xs text-gray-500">
            This is the same traffic-light model as Export today / Export tomorrow; use it when you want the extra
            options (sources, range, descriptions toggle, editable text) or a share link. For a link people can
            subscribe to, use <strong>Share links</strong> on the same page (redacted live feed). The{' '}
            <strong>Personal feed</strong> is full detail (no prefix or merging) and only for your own devices.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Set your sharing name and merge window</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Open <Link href="/calendar/share#preferences" className="underline">Calendar → Share / export</Link> and
              find <strong>Sharing identity &amp; privacy</strong> at the top (also linked as{' '}
              <strong>Sharing preferences</strong>).
            </li>
            <li>
              Edit <strong>Your name in shared exports</strong> (for example <code>Ahmet</code>). Every shared link,
              Send a schedule export and Export today / Export tomorrow title starts with <code>Ahmet:</code> at green,
              yellow and red.
            </li>
            <li>
              Drag <strong>Merge close events at yellow/red</strong> between <strong>15 and 60 minutes</strong>{' '}
              (default 30). Consecutive same-day events whose starts are within that window merge into one block at
              yellow (<code>Ahmet: Title A + Title B</code>) and red (<code>Ahmet: Busy</code>); green exports never
              merge and different days stay separate.
            </li>
            <li>
              Click <strong>Save</strong>. Preferences are stored on your account in <code>user_settings</code> (not
              in cookies), so share links use the same name and merge window server-side.
            </li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Other export paths</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              <strong>Any other range:</strong> Calendar → <Link href="/calendar/share#export" className="underline">Share / export</Link>{' '}
              → <strong>Send a schedule</strong> (Today, Tomorrow, Next 7 days, This/Next week, Custom).
            </li>
            <li>
              <strong>Single item:</strong> Timeline events/interruptions have <strong>export .ics</strong>; Tasks has
              per-task <strong>export .ics</strong> and <strong>Export visible (.ics)</strong> for the current list
              filter.
            </li>
            <li>
              <strong>Live subscription:</strong> Calendar → Share / export → <strong>Your personal feed</strong> (only
              you) or <strong>Share links</strong> (privacy levels).
            </li>
            <li>
              <strong>Whole archive:</strong> Data → JSON bundle or ZIP with attachments.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">What&apos;s included in a day export?</h3>
          <p className="text-xs text-gray-500">
            On Calendar, the one-click exports and their Share / export links follow the active Tasks / Events /
            Interruptions visibility checkboxes (uncheck Events and External calendars for tasks only; the ▾ menu
            shows the active sources). Sources carry over to Send a schedule and new share links. Other pages include
            events + tasks, and external calendars are never part of .ics or text exports.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              <strong>Events</strong> whose time falls on the selected day (today or tomorrow) in your browser&apos;s
              time zone (interruptions are off in the one-click export; include them on the Share / export page if
              needed). Interruptions show <code>[Interruption]</code> only at green/full, after the owner prefix.
            </li>
            <li>
              <strong>Tasks</strong> placed on the selected day: tasks that start that day, or (without a start) are due
              that day, including date-only tasks stored as end of day. A task whose start was an earlier day is placed
              on its start day and is not repeated here. Open tasks with no date and overdue tasks from earlier days are
              not included — they show on the Tasks page and the Dashboard&apos;s overdue section.
            </li>
            <li>
              <strong>Goals</strong> are tracked separately on the Goals page and are not part of this export (see
              GitHub issue #9).
            </li>
            <li>
              All-day/date-only dates are kept as dates in the .ics; timed items use UTC in the .ics and your local time
              in text output.
            </li>
          </ul>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Troubleshooting</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              <strong>&quot;Nothing scheduled for today/tomorrow yet&quot;:</strong> there are no events or tasks
              starting/due that day. Add one, or check that the task has a start/due date.
            </li>
            <li>
              <strong>Wrong day or time:</strong> day boundaries use your browser&apos;s current time zone. The owner
              time-zone setting is planned in GitHub issue #25; for now check your device clock/time zone.
            </li>
            <li>
              <strong>Download doesn&apos;t start:</strong> allow downloads for this site, or use{' '}
              <strong>Copy today as text</strong> / <strong>Copy tomorrow as text</strong> from that day&apos;s ▾ menu
              instead.
            </li>
            <li>
              <strong>Export is greyed out with a traffic-light error:</strong> that day&apos;s light or sharing
              preferences couldn&apos;t be loaded, so export is blocked to avoid showing more than allowed. Reload the
              page; if it persists, check the privacy and sharing-preferences migrations (<code>supabase db push</code>).
            </li>
            <li>
              <strong>Calendar app says &quot;No valid events were found&quot;:</strong> re-download the{' '}
              <code>.ics</code> file — new exports include a <code>VEVENT</code> mirror for every scheduled task
              alongside its <code>VTODO</code>, so tasks-only exports import into Google Calendar, Apple Calendar and
              Outlook. Old VTODO-only files are rejected by calendar-only apps. Task apps that support{' '}
              <code>VTODO</code> (Apple Reminders, Nextcloud Tasks, Thunderbird, etc.) still see the to-dos.
            </li>
          </ul>
        </section>
      </article>
    </div>
  );
}
