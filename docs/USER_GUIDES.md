# User guides

Click-by-click recipes for common CST tasks. The same guide is available in the app at **Guide** (`/guide`). More guides are planned in GitHub issue #17.

## Export just today's events & tasks

Use this when you want today's schedule in a calendar app, an email, or a chat message — without subscribing to your whole feed.

### Option 1 — Download today as an `.ics` file (1 click)

1. On **Today** (`/`), **Calendar** (`/calendar`), **Tasks** (`/tasks`) or **Timeline** (`/timeline`), find **Export today (.ics)** in the header.
2. Click it. Your browser downloads `cst-today-YYYY-MM-DD.ics`.
3. Open the file in Apple Calendar / Google Calendar / Outlook, or attach it to an email or calendar invite. Events are included as `VEVENT` blocks and tasks as `VTODO` to-dos.

This is **your own full-detail copy** (notes included), not a privacy-redacted share.

### Option 2 — Copy today as text or Markdown

1. Click the **▾** next to **Export today (.ics)**.
2. Choose **Copy today as text** (for chat/e-mail) or **Copy today as Markdown** (for notes/tickets).
3. Paste into your message. The menu shows how many items are included before you copy.

### Option 3 — Share today with someone (privacy-safe)

1. Open the **▾** menu and click **Share today (privacy-safe)**, or go to **Calendar → Share / export** (`/calendar/share?preset=today#export`).
2. The **Send a schedule** range is preset to **Today**. Pick the recipient's transparency (green = title + notes, yellow = title only, red = busy).
3. Day lights and per-task lights still apply — the least transparent one wins. Notes are excluded from shared exports unless you tick **Notes**.
4. Click **Download .ics** or **Copy text** to send it yourself.

For a link people can subscribe to, use **Share links** on the same page (redacted live feed). The **Personal feed** is full detail and only for your own devices.

### Other export paths

- **Any other range:** Calendar → **Share / export** → **Send a schedule** (Today, Tomorrow, Next 7 days, This/Next week, Custom).
- **Single item:** Timeline events/interruptions have **export .ics**; Tasks has per-task **export .ics** and **Export visible (.ics)** for the current list filter.
- **Live subscription:** Calendar → Share / export → **Your personal feed** (only you) or **Share links** (privacy levels).
- **Whole archive:** Data → JSON bundle or ZIP with attachments.

### What's included in "today"?

- **Events** whose time falls on today in your browser's time zone (interruptions are off in the one-click export; include them on the Share / export page if needed).
- **Tasks** placed today: tasks that start today, or (without a start) are due today, including date-only tasks stored as end of day. A task whose start was an earlier day is placed on its start day and is not repeated here. Open tasks with no date and overdue tasks from earlier days are not included — they show on the Tasks page and the Dashboard's overdue section.
- **Goals** are tracked separately on the Goals page and are not part of this export (see GitHub issue #9).
- All-day/date-only dates are kept as dates in the `.ics`; timed items use UTC in the `.ics` and your local time in text output.

### Troubleshooting

- **"Nothing scheduled for today yet":** there are no events or tasks starting/due today. Add one, or check that the task has a start/due date.
- **Wrong day or time:** day boundaries use your browser's current time zone. The owner time-zone setting is planned in GitHub issue #25; for now check your device clock/time zone.
- **Download doesn't start:** allow downloads for this site, or use **Copy today as text** from the ▾ menu instead.
- **Calendar app ignores the file:** make sure you import the downloaded `.ics` file rather than opening it in a text editor; tasks appear as to-dos in apps that support `VTODO` (Apple Reminders, Nextcloud Tasks, Thunderbird, etc.).
