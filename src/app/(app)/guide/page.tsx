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

      <article id="export-today" className="space-y-4 rounded border p-4 scroll-mt-4">
        <div>
          <h2 className="text-xl font-semibold">Export just today&apos;s events &amp; tasks</h2>
          <p className="text-sm text-gray-600">
            Use this when you want today&apos;s schedule in a calendar app, an email, or a chat message — without
            subscribing to your whole feed.
          </p>
        </div>

        <section className="space-y-2">
          <h3 className="font-medium">Option 1 — Download today as an .ics file (1 click)</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              On <Link href="/" className="underline">Today</Link>,{' '}
              <Link href="/calendar" className="underline">Calendar</Link>,{' '}
              <Link href="/tasks" className="underline">Tasks</Link> or{' '}
              <Link href="/timeline" className="underline">Timeline</Link>, find{' '}
              <strong>Export today (.ics)</strong> in the header.
            </li>
            <li>
              Click it. Your browser downloads <code>cst-today-YYYY-MM-DD.ics</code>.
            </li>
            <li>
              Open the file in Apple Calendar / Google Calendar / Outlook, or attach it to an email or calendar
              invite. Events are included as <code>VEVENT</code> blocks and tasks as <code>VTODO</code> to-dos.
            </li>
          </ol>
          <p className="text-xs text-gray-500">
            This is <strong>your own full-detail copy</strong> (notes included), not a privacy-redacted share.
          </p>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Option 2 — Copy today as text or Markdown</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Click the <strong>▾</strong> next to <strong>Export today (.ics)</strong>.
            </li>
            <li>
              Choose <strong>Copy today as text</strong> (for chat/e-mail) or <strong>Copy today as Markdown</strong>{' '}
              (for notes/tickets).
            </li>
            <li>Paste into your message. The menu shows how many items are included before you copy.</li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium">Option 3 — Share today with someone (privacy-safe)</h3>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Open the <strong>▾</strong> menu and click <strong>Share today (privacy-safe)</strong>, or go to{' '}
              <Link href="/calendar/share?preset=today#export" className="underline">Calendar → Share / export</Link>.
            </li>
            <li>
              The <strong>Send a schedule</strong> range is preset to <strong>Today</strong>. Pick the recipient&apos;s
              transparency (green = title + notes, yellow = title only, red = busy).
            </li>
            <li>
              Day lights and per-task lights still apply — the least transparent one wins. Notes are excluded from
              shared exports unless you tick <strong>Notes</strong>.
            </li>
            <li>
              Click <strong>Download .ics</strong> or <strong>Copy text</strong> to send it yourself.
            </li>
          </ol>
          <p className="text-xs text-gray-500">
            For a link people can subscribe to, use <strong>Share links</strong> on the same page (redacted live
            feed). The <strong>Personal feed</strong> is full detail and only for your own devices.
          </p>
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
          <h3 className="font-medium">What&apos;s included in &quot;today&quot;?</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              <strong>Events</strong> whose time falls on today in your browser&apos;s time zone (interruptions are
              off in the one-click export; include them on the Share / export page if needed).
            </li>
            <li>
              <strong>Tasks</strong> placed today: tasks that start today, or (without a start) are due today, including
              date-only tasks stored as end of day. A task whose start was an earlier day is placed on its start day and is
              not repeated here. Open tasks with no date and overdue tasks from earlier days are not included — they show
              on the Tasks page and the Dashboard&apos;s overdue section.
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
              <strong>&quot;Nothing scheduled for today yet&quot;:</strong> there are no events or tasks starting/due
              today. Add one, or check that the task has a start/due date.
            </li>
            <li>
              <strong>Wrong day or time:</strong> day boundaries use your browser&apos;s current time zone. The owner
              time-zone setting is planned in GitHub issue #25; for now check your device clock/time zone.
            </li>
            <li>
              <strong>Download doesn&apos;t start:</strong> allow downloads for this site, or use{' '}
              <strong>Copy today as text</strong> from the ▾ menu instead.
            </li>
            <li>
              <strong>Calendar app ignores the file:</strong> make sure you import the downloaded{' '}
              <code>.ics</code> file rather than opening it in a text editor; tasks appear as to-dos in apps that
              support <code>VTODO</code> (Apple Reminders, Nextcloud Tasks, Thunderbird, etc.).
            </li>
          </ul>
        </section>
      </article>
    </div>
  );
}
