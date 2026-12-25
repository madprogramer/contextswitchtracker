# User guides

Click-by-click recipes for common CST tasks. The same guide is available in the app at **Guide** (`/guide`). More guides are planned in GitHub issue #17.

## Export just today's events & tasks

Use this when you want today's schedule in a calendar app, an email, or a chat message — without subscribing to your whole feed.

### Option 1 — Download today as an `.ics` file (1 click)

1. On **Today** (`/`), **Calendar** (`/calendar`), **Tasks** (`/tasks`) or **Timeline** (`/timeline`), find the **traffic light** next to **Export today (.ics)** in the header. Pick how much detail to export:
   - green = full (title + notes, the default; very long descriptions over 30 words are cut to 25 words + `…`),
   - yellow = partial (shortened title — over 10 words cut to 8 + `…` — plus a description excerpt of 25 words; close events merge),
   - red = `Busy` blocks only (close events merge into one `Busy` block).
2. Every export prefixes titles with your **Sharing identity** name (for example `Ahmet: Morning review` or `Ahmet: Busy`).
3. Click **Export today (.ics)**. Your browser downloads `cst-today-YYYY-MM-DD.ics`.
4. Open the file in Apple Calendar / Google Calendar / Outlook, or attach it to an email or calendar invite. Events are included as `VEVENT` blocks and tasks as `VTODO` to-dos.

Today's **day light** and each **task light** still apply on top of your choice — the least transparent light wins. For example, a green export light still turns a yellow day's items into shortened-title/excerpt items (the `▾` menu shows today's day light). Under yellow/red, tasks also drop completion status, priority, progress, sequence, source links and attachments. If today's day light or your sharing preferences cannot be loaded, export is blocked rather than leaking detail.

### Option 2 — Copy today as text or Markdown

1. Pick the **traffic light** next to **Export today (.ics)** (or inside the **▾** menu).
2. Click the **▾** and choose **Copy today as text** (for chat/e-mail) or **Copy today as Markdown** (for notes/tickets).
3. Paste into your message. The menu shows how many items are included and today's day light before you copy; redaction rules are the same as for the `.ics` download.

### Option 3 — Share today with someone (privacy-safe)

1. Open the **▾** menu and click **Share today (privacy-safe)**, or go to **Calendar → Share / export** (`/calendar/share?preset=today#export`).
2. The **Send a schedule** range is preset to **Today**. Pick the recipient's transparency (green = prefixed title + notes, yellow = shortened title + description excerpt, red = `Busy` blocks).
3. Day lights and per-task lights still apply — the least transparent one wins. Descriptions are left out unless you tick **Descriptions (long ones shortened; yellow excerpt)**.
4. Click **Download .ics** or **Copy text** to send it yourself.

This is the same traffic-light model as Export today; use it when you want the extra options (sources, range, descriptions toggle, editable text) or a share link.

For a link people can subscribe to, use **Share links** on the same page (redacted live feed). The **Personal feed** is full detail (no prefix or merging) and only for your own devices.

### Set your sharing name and merge window

1. Open **Calendar → Share / export** (`/calendar/share`) and find **Sharing identity & privacy** at the top (also linked as **Sharing preferences**).
2. Edit **Your name in shared exports** (for example `Ahmet`). Every shared link, Send a schedule export and Export today title starts with `Ahmet:` at green, yellow and red.
3. Drag **Merge close events at yellow/red** between **15 and 60 minutes** (default 30). Consecutive same-day events whose starts are within that window merge into one block at yellow (`Ahmet: Title A + Title B`) and red (`Ahmet: Busy`); green exports never merge and different days stay separate.
4. Click **Save**. Preferences are stored on your account in `user_settings` (not in cookies), so share links use the same name and merge window server-side.

### Other export paths

- **Any other range:** Calendar → **Share / export** → **Send a schedule** (Today, Tomorrow, Next 7 days, This/Next week, Custom).
- **Single item:** Timeline events/interruptions have **export .ics**; Tasks has per-task **export .ics** and **Export visible (.ics)** for the current list filter.
- **Live subscription:** Calendar → Share / export → **Your personal feed** (only you) or **Share links** (privacy levels).
- **Whole archive:** Data → JSON bundle or ZIP with attachments.

### What's included in "today"?

- **Events** whose time falls on today in your browser's time zone (interruptions are off in the one-click export; include them on the Share / export page if needed). Interruptions show `[Interruption]` only at green/full, after the owner prefix.
- **Tasks** placed today: tasks that start today, or (without a start) are due today, including date-only tasks stored as end of day. A task whose start was an earlier day is placed on its start day and is not repeated here. Open tasks with no date and overdue tasks from earlier days are not included — they show on the Tasks page and the Dashboard's overdue section.
- **Goals** are tracked separately on the Goals page and are not part of this export (see GitHub issue #9).
- All-day/date-only dates are kept as dates in the `.ics`; timed items use UTC in the `.ics` and your local time in text output.

### Troubleshooting

- **"Nothing scheduled for today yet":** there are no events or tasks starting/due today. Add one, or check that the task has a start/due date.
- **Wrong day or time:** day boundaries use your browser's current time zone. The owner time-zone setting is planned in GitHub issue #25; for now check your device clock/time zone.
- **Download doesn't start:** allow downloads for this site, or use **Copy today as text** from the ▾ menu instead.
- **Export is greyed out with a traffic-light error:** the day light or sharing preferences couldn't be loaded, so export is blocked to avoid showing more than allowed. Reload the page; if it persists, check the privacy and sharing-preferences migrations (`supabase db push`).
- **Calendar app ignores the file:** make sure you import the downloaded `.ics` file rather than opening it in a text editor; tasks appear as to-dos in apps that support `VTODO` (Apple Reminders, Nextcloud Tasks, Thunderbird, etc.).
