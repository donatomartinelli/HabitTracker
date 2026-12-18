// --- js/core/help.js ---
// HELP: everything Cortex does, on one page — how it is organised, what you can type (sentences and
// exact commands), the keys, each section and module, Apple, devices and sync, every
// setting and your data. Chapters on the left, one search box across all of them.
//
// Opens with ?, "help" / "aiuto" / "guida" in the command bar, Help under More in the dock
// sheet, and Settings → General / Commands. Same frame as Settings (css/settings.css, .hx-* rules).
// Click an example to put it in the command bar (it is typed, not run).
//
// The content is checked: tests/help.test.js runs every example through the command language
// (js/core/dsl.js) and the sentence reader (js/core/nl-parser.js), and makes sure every command,
// every Settings section, every tab, every Today card and every global shortcut is in here.
// Change Cortex → change this page; the test says what is missing.

(function (root) {
    'use strict';

    // A row: what (k) and what it does (d); ex = things you can type; aka = other words for the same command
    const R = (k, d, ex, aka) => ({ k, d, ex: ex || [], aka: aka || [] });
    // A command row: its exact syntax (c) instead of a name
    const C = (c, d, ex, aka) => ({ c, d, ex: ex || [], aka: aka || [] });
    const G = (title, rows, note) => ({ title, rows, note: note || '' });

    // Inside k and d: `typed text` and {Keys}
    const CHAPTERS = [
        {
            id: 'start', title: 'Start here',
            intro: 'Cortex keeps your day, study, money and health in one place, on all your devices. Anything can be done three ways: click it, type it, or say it.',
            groups: [
                G('How it is organised', [
                    R('Sections', 'Today, Plan, Notes, Study, Money, Gym, Food, AI: the icons of the dock at the bottom. The one you are in says its name. More has the rest: what you usually open at this time, your saved views, Settings and Help. {Alt+1}, {Alt+2}… jump to a section.'),
                    R('Tabs', 'One row for each section (Plan → Day, Week, Calendar). When a tab has more than one view, the menu next to the row holds them.'),
                    R('Arrange', 'On the computer, every page is made of pieces you can move. {E} or the button left of Sync: take a piece anywhere and move it, the others make room. The dock turns into Add, Undo, Reset and Done; drop a piece on it to take it off the page. {Esc} ends. The phone and the tablet in the dock open theirs.'),
                    R('Tiles', 'A free board: any views side by side, saved with a name and opened from More. {Alt+0} opens it, {V} picks the views.'),
                    R('Modules', 'Switch off what you do not use, on each device by itself: the phone can keep only Plan and Gym (Modules in the menu, or Settings → Modules; from the computer you set all three). Nothing is deleted: switched on again, it is all there.'),
                    R('It adapts to you', 'More opens with what you usually open at this time of day. A section you have not opened for three weeks moves under More: open it once and it is back in the dock. On the phone the dock keeps the three sections you use most; you can also choose them in Settings → Appearance. The order never changes; the counts stay on this device. Settings → Modules switches it off.'),
                    R('The header', 'The time, the pages of the section you are in, then Arrange, Sync (click: sync now) and the settings; in the desktop app also the glass window, minimise and close.'),
                    R('The command bar', 'It is the last button of the dock: press it, or {Ctrl+K}, and it rises from there.'),
                    R('The focus strip', 'While a timer runs, a strip under the header: Resume, Skip, Full (full screen), Stop, and a progress line.')
                ]),
                G('Doing things', [
                    R('Click', 'Every card has its own buttons; ⚙ on a module opens its own settings (categories, routines, schedule…).'),
                    R('Type', '{Ctrl+K} opens the command bar: write as you would to a friend, in English or Italian. See Typing and Commands.'),
                    R('Undo', 'Everything can be undone: {Ctrl+Z} (redo {Ctrl+Y}), [UNDO] on the message after a command, or type it.', ['undo', 'annulla']),
                    R('Help', '{?} opens this page from anywhere; the search box finds any word in it.', ['help', 'aiuto'])
                ]),
                G('Where it runs', [
                    R('Desktop app (Windows)', 'Everything, plus the glass window, the HUD, shortcuts from any app, Windows notifications, and the bridge to your bank and to Apple Calendar.'),
                    R('Phone and browser', 'The same Cortex as a web app: add it to the home screen. The layout follows the width of the window.'),
                    R('Your account', 'Sign in once with your email and everything reaches your other devices in a second or two. See Devices and sync.')
                ])
            ]
        },
        {
            id: 'typing', title: 'Typing',
            intro: '{Ctrl+K}, or the last button of the dock, opens the command bar. Write a sentence or an exact command: Cortex shows what it will do before doing it.',
            groups: [
                G('The command bar', [
                    R('Empty', 'Suggestions for right now (from the time and your day) and your recent commands.'),
                    R('While you type', 'I’ll do this (what it understood) · Commands (completions) · Found in your data · Go to.'),
                    R('Ask AI', 'Only when nothing matched and a Gemini key is set (Settings → Commands). It always asks before doing anything.'),
                    R('{Enter}', 'Runs the highlighted line. {Tab} completes it, {↑} {↓} move. The best answer is right above the field, the others climb from there.'),
                    R('{Shift+Enter} or `;`', 'Queues commands instead of running them: check the list, then [EXECUTE] or {Enter}; [CLEAR] empties it.'),
                    R('{Esc}', 'Closes the bar (and empties the queue).'),
                    R('After a change', 'A message with [UNDO] stays for 7 seconds.')
                ]),
                G('Add things', [
                    R('An event with a time', 'Date and time in any common form: tomorrow, friday, 23 nov, 23/11, at 3pm, 15:30, from 3 to 5.', ['dentist tomorrow at 3pm', "dentista domani alle 15 per un'ora"]),
                    R('A to-do on a day', 'No time: it goes on that day’s list.', ['call mum friday', 'chiamare mamma venerdì', 'remind me to pay rent', "ricordami di pagare l'affitto"]),
                    R('Time for something', 'A length without an hour: the first free slot that fits. Add morning, afternoon or evening to choose when.', ['study maths 2h tomorrow', 'studio analisi 2h domani pomeriggio']),
                    R('Something that repeats', 'Every day, every weekday, every weekend, or the days you name.', ['gym every monday and thursday at 6pm', 'ogni lunedì alle 18 palestra']),
                    R('Several at once', 'Join them with then / poi or `;`. A later part without a date happens on the same day.', ['call Marco tomorrow then gym at 6pm', 'chiama Marco domani poi palestra alle 18']),
                    R('An expense', 'An amount with €, euro or eur; `#category` to file it.', ['12€ lunch', '12€ pranzo', 'spent 4.50 on coffee #food']),
                    R('Income', 'An amount with words like salary, stipendio, received, ricevuto.', ['stipendio 1200€', 'received 50€ from Luca']),
                    R('A note', 'A folder you already have, a colon, the text.', ['Ideas: a better timer', 'nota Idee: un timer migliore']),
                    R('Your weight', 'In kg.', ['peso 72.4', '72.4 kg']),
                    R('The wishlist', 'Something you are thinking of buying, with the price if you know it.', ['voglio comprare cuffie 80', 'wish headphones 80']),
                    R('Done', 'Part of the name is enough: “anal” ticks “Studio analisi”.', ['fatto anal', 'ho finito analisi', 'done Duolingo']),
                    R('A focus session', 'Minutes and a task, or nothing for 25 minutes of deep work.', ['focus 50 report', 'focus'])
                ]),
                G('Change what is there', [
                    R('Move', 'An event or a to-do, to another day and time.', ['move dentist to friday at 10', 'sposta dentista a venerdì alle 10']),
                    R('Postpone the rest', 'Every unfinished to-do of today (and before) goes to that day.', ['postpone everything to tomorrow', 'rimanda tutto a domani']),
                    R('Longer or shorter', 'Changes when an event ends.', ['extend dentist by 30 min', 'accorcia dentista di 15 minuti']),
                    R('Rename', '', ['rename dentist to check-up', 'rinomina dentista in controllo']),
                    R('Colour', 'Red, green, blue, gold, purple, white, grey.', ['color dentist red', 'colora dentista di rosso']),
                    R('Delete', 'Add a day to pick the right one.', ['delete dentist friday', 'cancella dentista']),
                    R('Undo', 'The last change, whatever it was.', ['undo', 'annulla'])
                ]),
                G('Ask and go', [
                    R('Your day', 'What is planned on a day.', ['what do I have thursday?', 'cosa ho giovedì?', 'cosa mi resta da fare']),
                    R('Your spending', 'Today, this week, this month, this year.', ['how much did I spend this week?', 'quanto ho speso questo mese?']),
                    R('Go to a section', 'Today, plan, notes, study, money, gym, food, tiles.', ['open money', 'vai a soldi']),
                    R('Search', 'Any word finds tasks, notes, events, transactions, the wishlist, routines and exams; {Enter} takes you there.')
                ]),
                G('It learns from you', [
                    R('Your usual times', 'After “gym 6–7:30pm” twice, “gym saturday” goes at 6pm for 90 minutes.'),
                    R('Your choices', 'When a sentence can mean two things, the one you pick twice comes first.'),
                    R('Your sentences', 'What you type often comes back as a completion.'),
                    R('Your abbreviations', 'A word that stands for another. `shortcuts` lists them, `shortcut -gy` removes one.', ['shortcut gy = gym', 'scorciatoia pal = palestra', 'scorciatoie']),
                    R('Your commands', 'One word that runs several commands (separated by `;`): Settings → Commands. Type the word.'),
                    R('Saved views', 'Type the name of a saved tile layout to open it.')
                ], 'All of this stays in your data and syncs; nothing goes to a server to be understood.')
            ]
        },
        {
            id: 'commands', title: 'Commands',
            intro: 'The exact language under the sentences. Dates: `@oggi` `@domani` `@ieri` or `@2026-12-24`. Several in a row: separate them with `;`. Words in [brackets] are what you fill in.',
            groups: [
                G('Day and tasks', [
                    C('task [title] [@date]', 'A task on a day (today if no date).', ['task Study @domani']),
                    C('todo [@date] [text]', 'A to-do, today or on that day.', ['todo call the bank', 'todo @domani call mum']),
                    C('done [task]', 'Ticks the first open box of the task active on the selected day.', ['done Duolingo'], ['check']),
                    C('event [@date] [HH:MM-HH:MM | HH:MM 90m] [#colour] [title]', 'An event on the calendar and the timeline. Only a start: one hour.', ['event @domani 15:00-16:00 #red Dentist', 'event @2026-12-24 20:00 2h Dinner']),
                    C('every [daily | weekdays | weekends | mon,thu] [HH:MM-HH:MM] [title]', 'A repeating task (in “Recurring”), with or without a time.', ['every mon,thu 18:00-19:30 Gym', 'every weekdays Duolingo']),
                    C('postpone [@date]', 'Moves every unfinished to-do to that day (tomorrow if none).', ['postpone', 'postpone @domani']),
                    C('focus [minutes] [task]', 'Starts the timer on the task that matches, or a free session (25 minutes if no number).', ['focus', 'focus 50 report'], ['pomo']),
                    C('goto [@date]', 'Moves the selected day (calendar, Today, Plan).', ['goto @domani', 'goto 2026-12-24']),
                    C('today', 'Today’s schedule at a glance, without leaving the bar.', ['today'], ['oggi']),
                    C('tomorrow', 'Tomorrow’s schedule; `schedule @date` for any day.', ['tomorrow', 'schedule @2026-12-24'], ['domani', 'schedule']),
                    C('plan [tomorrow]', 'Opens Plan → Day; `plan tomorrow` ({P}) opens it on tomorrow, to arrange it.', ['plan', 'plan tomorrow'])
                ]),
                G('Money', [
                    C('out [€] #[category or piggy bank] [what]', 'An expense today. A `#name` that is a piggy bank takes it from there. Spaces in a category: `#Ristoranti_e_bar`.', ['out 12 #Food lunch', '- 4.50 coffee'], ['-']),
                    C('in [€] [what]', 'Income today; piggy banks that save a % of income take their part.', ['in 500 scholarship', '+ 50 Luca'], ['+']),
                    C('wish [item] [€]', 'Adds to the wishlist.', ['wish Book 18'], ['comprare']),
                    C('bal', 'Balance, free to spend, piggy banks and cash flow at a glance.', ['bal'], ['money', 'balance']),
                    C('spent [today | yesterday | week | month | year]', 'How much you spent and on what (this month if nothing).', ['spent', 'spent week']),
                    C('vault', 'Creates a new piggy bank.', ['vault'])
                ]),
                G('Health', [
                    C('weight [kg] [note]', 'Logs your weight.', ['weight 72.4', 'peso 72.4 after the gym'], ['peso']),
                    C('gym', 'Today’s workout at a glance.', ['gym']),
                    C('gym done', 'Saves today’s workout with its weights.', ['gym done', 'workout'], ['workout']),
                    C('diet [@date]', 'Meals and macros of the day.', ['diet', 'diet @domani']),
                    C('food', 'The food table (kcal and macros per 100 g).', ['food'], ['macros']),
                    C('ledger', 'Today → Weekly review: consistency, habits and your focus hours.', ['ledger'], ['stats'])
                ]),
                G('Study', [
                    C('uni [info]', 'Opens University; `uni info` shows averages, credits and exam dates at a glance.', ['uni', 'uni info']),
                    C('esame [course] [grade 18–30L] [CFU]', 'Records a passed exam in the libretto and archives its study tasks.', ['esame Analisi 1 28 9', 'esame Fisica 30L']),
                    C('appello [course] [YYYY-MM-DD] [HH:MM]', 'An exam date, with its countdown, on the calendar and the planner.', ['appello Analisi 2027-01-15 09:00']),
                    C('tassa [€] [YYYY-MM-DD] [name]', 'A university fee: a red deadline on the calendar.', ['tassa 156 2026-12-20 Seconda rata']),
                    C('read [pages | to page N | from A to B] [yesterday | tonight | none]', 'Logs your reading: before 15:00 it is last night, later tonight.', ['read 20', 'letto fino a 150', 'letto da 132 a 150 ieri'], ['letto', 'lettura'])
                ]),
                G('Notes', [
                    C('note [folder]: [text]', 'Adds to the folder (a new one if it does not exist).', ['note Ideas: a better timer'])
                ]),
                G('The app', [
                    C('[module]', 'Opens a module by its name or key.', ['tasks', 'notes'], ['open', 'summon', 'view', 'show']),
                    C('[module] + [module]', 'Several modules side by side in Tiles.', ['tasks + notes']),
                    C('swap', 'Swaps the first two tiles ({S}).', ['swap']),
                    C('zero', 'Empties the tiles board.', ['zero']),
                    C('hud [on | off]', 'The HUD: the small window on top of the others ({H}, desktop app).', ['hud', 'hud off']),
                    C('settings', 'Opens Settings ({,}).', ['settings'], ['cfg']),
                    C('help', 'Opens this page ({?}).', ['help', '?'], ['?', 'aiuto', 'guida']),
                    C('undo', 'Undoes the last change ({Ctrl+Z}).', ['undo']),
                    C('export', 'Downloads all your data as one JSON file.', ['export'], ['backup']),
                    C('feedback [text]', 'Opens the feedback panel with the text in it.', ['feedback the timer froze']),
                    C('shortcut [abbr] = [words]', 'Your abbreviations: `shortcut` lists them, `shortcut -abbr` removes one.', ['shortcut gy = gym', 'shortcut', 'shortcut -gy'])
                ]),
                G('Behind the sentences', [
                    C('move [id] @[date] [HH:MM-HH:MM]', 'Moves an event or a to-do.'),
                    C('delete [id]', 'Deletes an event, a to-do or a task.'),
                    C('rename [id] = [title]', 'Renames it.'),
                    C('resize [id] [±minutes]', 'Changes when an event ends.'),
                    C('color [id] [colour]', 'Recolours it.')
                ], 'You do not type these: “move dentist to friday” finds the item and becomes one of them. [id] is the item’s internal id.')
            ]
        },
        {
            id: 'keys', title: 'Keys',
            intro: 'Single keys work when you are not writing in a field. While you write, letters and numbers are always text, never shortcuts.',
            groups: [
                G('Anywhere in the app', [
                    R('{Ctrl+K} · {Ctrl+Space}', 'Command bar.'),
                    R('{?}', 'This help.'),
                    R('{,}', 'Settings.'),
                    R('{Alt+1} … {Alt+6}', 'The sections, in the order of the menu.'),
                    R('{Alt+0}', 'Tiles.'),
                    R('{V}', 'Quick switcher: open modules, alone or side by side.'),
                    R('{E}', 'Arrange the page. There, arrows move the piece you are on, {Shift} and arrows size it, {Delete} takes it off, {Ctrl+Z} undoes.'),
                    R('{S}', 'Swap the first two tiles.'),
                    R('{N} · {Alt+N}', 'Quick note ({Alt+N} works even while you write).'),
                    R('{←} {→}', 'Previous and next day.'),
                    R('{T}', 'Back to today. In the desktop app it also switches the glass window.'),
                    R('{P}', 'Plan tomorrow (Plan → Day on tomorrow).'),
                    R('{H} · {Alt+H}', 'HUD (desktop app).'),
                    R('{Ctrl+Z} · {Ctrl+Y}', 'Undo and redo ({Ctrl+Shift+Z} also redoes).'),
                    R('{Ctrl+S}', 'Save everything now (Cortex also saves by itself).'),
                    R('{Esc}', 'Close what is open.')
                ]),
                G('From any app (desktop app)', [
                    R('{Alt+Shift+H}', 'Cortex as the HUD, on top of everything; again: back to the whole app.'),
                    R('{Alt+Shift+Space}', 'Pause or resume the timer; with none running, start what comes next.'),
                    R('{Alt+Shift+G}', 'Ghost HUD: only the timer, see-through, and clicks go to the window below.'),
                    R('{Alt+Shift+E}', 'Edit the desktop: a veil on every screen, to add, move and size your widgets; again: done.')
                ], 'They work with Cortex minimised or behind other windows. Settings → HUD says if another program already uses one.'),
                G('In the command bar', [
                    R('{Enter} · {Tab}', 'Run · complete.'),
                    R('{↑} {↓}', 'Move through the lines: they climb from the field, what you ran last is among them.'),
                    R('{Shift+Enter}', 'Queue instead of running.'),
                    R('{Esc}', 'Close.')
                ]),
                G('In the HUD', [
                    R('{Ctrl+K} · {/}', 'Its own search and command box.')
                ])
            ]
        },
        {
            id: 'today', title: 'Today',
            intro: 'The home screen: at the top, what to do now; below, a board of cards you move and size as you like, one under the other on the phone.',
            groups: [
                G('Overview', [
                    R('What to do now', 'How long you are free and what fits: the subject with the closest exam, as long as the time allows. One button starts it; Something else shows the others. While a timer runs it has its buttons (Pause, Skip, Full screen, Stop).'),
                    R('The strip', 'Under it, the whole day on one line: what is planned, what is free, where you are.'),
                    R('Week priorities', 'The three things you picked in the weekly review.'),
                    R('Study windows', 'Where and when you study today, with the plan of sessions and breaks.'),
                    R('Coming up', 'Gym, exams and bills that are close; “last night?” for your reading.'),
                    R('Tasks', 'Everything active today: tick boxes, ▶ starts the timer on a task.'),
                    R('Meals', 'What to eat and when, with the calories eaten.'),
                    R('Routines', 'Your checklists (morning, evening…), collapsible.'),
                    R('Numbers', 'Streak, focus hours and money free to spend.'),
                    R('The day', 'Hour by hour: fixed tasks, study sessions, events, and what would fit in the gaps. What has passed folds under Earlier. Meals keep to their own card.'),
                    R('Arrange this page', 'On the computer: pull a card by its title and drop it where you want. Pull its sides to make it wider or narrower, the bottom edge to give it a height. Add brings back the hidden cards, and puts any other view on Today: the month, your notes, your exams…')
                ], 'The strip of the day: Settings → Appearance.'),
                G('Tasks', [
                    R('The list', 'Every task of the selected day by category, with its progress; {←} {→} change day.'),
                    R('⚙', 'Categories, day phases, routines, medicines and their stock.')
                ]),
                G('Weekly review', [
                    R('The week', 'Tasks, focus, gym and money against the same days of the week before; focus day by day and by subject; the exams ahead. The arrows go back through the weeks.'),
                    R('Priorities', 'Tick the three of this week and pick three for the next: they show on Today all week.'),
                    R('Consistency', 'A year of days in squares, by tasks or by focus hours: press a square to open its week.', ['ledger']),
                    R('Habits', 'Each repeating task, day by day.')
                ])
            ]
        },
        {
            id: 'tasks', title: 'Tasks and routines',
            intro: 'What can be planned in Cortex, and how. Create with + on a module, or from the command bar.',
            groups: [
                G('Kinds', [
                    R('Task', 'A habit or a subject: category, colour, start and end dates. High priority (must do) or Optional (unlocks when the high ones are done).'),
                    R('Flexible', 'No fixed time. Measured with the timer (blocks × minutes, like 2 × 25 min) or check-only; every day, weekdays, weekends or chosen days.'),
                    R('Fixed', 'One or more time windows on chosen days: it sits on the timeline.'),
                    R('Measured in hours', 'A task like “Algebra 2h” counts the minutes you focus on it, whatever started the timer.'),
                    R('To-do', 'One day only. Unfinished ones can be postponed together.', ['postpone everything to tomorrow']),
                    R('Event', 'One date, with or without a time, coloured.'),
                    R('Repeating', 'Made from a sentence or `every`: a task in the “Recurring” category.', ['every weekdays Duolingo']),
                    R('Routine', 'A checklist with sub-sections (morning, evening, weekly), or a timed block on the planner.'),
                    R('Medicine', 'Goes into a routine under // MEDICINE: doses per intake, stock, and a warning days before it runs out.')
                ]),
                G('Around them', [
                    R('Day phases', 'Early morning, late morning, afternoon, evening: they stretch to the day hours (Settings → General).'),
                    R('Places and timetables', 'Libraries and study rooms with their opening hours, trains and buses with their runs, other timetables: Settings → Focus & study → Places.'),
                    R('Edit or delete', 'Click it, or say it (“rename…”, “delete…”); {Ctrl+Z} brings it back.')
                ])
            ]
        },
        {
            id: 'plan', title: 'Plan',
            intro: 'Day, Week and Calendar: when things happen.',
            groups: [
                G('Day', [
                    R('The week', 'The row of days on top: tap one to plan it; the number under a day is the study planned on it.'),
                    R('The timeline', 'One day, from your day start to your day end (Settings → General). Always editable.'),
                    R('To place', 'What still needs time that day (on the phone, a row above the day). Tap one, then a free time on the day: it goes where you tap, as long as it fits. Or drag it there.'),
                    R('Blocks', 'Drag to move, drag the lower edge to stretch (phone: hold, then drag). Tap one for its sheet: 15 minutes earlier or later, shorter, longer, remove. Every change has Undo.'),
                    R('An empty hour', 'Tap it: a study window from there, or something to place.'),
                    R('Study window', 'The Study button, or drag on the timeline (see Focus and study). Its band has Start, Edit and × to delete it at once; Undo brings it back.'),
                    R('Trains', 'Your trains and buses in a column right of the day, at their times (→ outbound, ← return). Tap a run to take it: it becomes busy time. With study away from home, the run that gets you there and the first one back are marked; the last one back is marked when you study later than it.'),
                    R('The train button', 'Which trains show, and which other timetables (gym, office hours…) are drawn behind the day. Study places never are: they only say where and when you can study.'),
                    R('Meals', 'In a column beside the timeline (phone: in a strip under it), never over your blocks, and study sessions ignore them. The Meals button shows or hides them.'),
                    R('Tomorrow', '{P} or `plan tomorrow` opens tomorrow to arrange it.', ['plan tomorrow'])
                ]),
                G('Week', [
                    R('Seven days', 'Side by side, with all-day and timed events and the day phases. On the phone one line per day, from morning to night: tap a day to plan it.'),
                    R('Layers', 'Your trains and other timetables behind the days. Study places are not drawn: they only say where and when you can study.')
                ]),
                G('Calendar', [
                    R('Month grid', 'Up to three dots a day, then +N.'),
                    R('Day events', 'The events of the selected day: colour and time in place.'),
                    R('Jump', '{←} {→} {T}, or a date.', ['goto @domani'])
                ]),
                G('Other calendars', [
                    R('Google, Outlook, Apple', 'Their events in Cortex by their iCal address (read-only, refreshed every 30 minutes), and a secret address with Cortex’s events they can subscribe to: Settings → Account & sync → Calendars.'),
                    R('Apple Calendar, both ways', 'See iPhone and Apple.')
                ])
            ]
        },
        {
            id: 'focus', title: 'Focus and study',
            intro: 'The timer, and study windows: where and when you study, and what.',
            groups: [
                G('Timer', [
                    R('Start', '▶ on a task, on an exam, in a study window, {Alt+Shift+Space}, or type it.', ['focus 50 report', 'focus']),
                    R('While it runs', 'The strip under the header: Pause, Skip, Full screen, Stop; double-click it for full screen.'),
                    R('Full screen', 'The background breathes slowly behind what you are doing, and moves with the mouse as everywhere. Under the title: what comes next. Tap: the time shows for three seconds. The buttons leave when you stop moving. {T} (desktop app): the desktop shows behind. {Space} pauses, {Esc} goes back.'),
                    R('Overstudy', 'When the time is up and you go on, so does the timer: the planned minutes are already counted and the rest is added when you press Finish, so an hour that became an hour and twenty is logged as that. The block on the timeline grows with you. If you forget it, after three hours it stops by itself with the planned minutes, and one tap counts all of them.'),
                    R('When the time is up', 'A ring of light crosses the screen. Cortex makes no sound. Breaks end by themselves.'),
                    R('Every session counts', 'Stopping keeps the minutes you did; the session leaves its block on today’s timeline and its hours in the Weekly review.')
                ]),
                G('Study windows', [
                    R('Create', 'Press Study: pick one of the free times of the day (morning, afternoon, evening), or drag on the timeline (phone: hold, then drag). It starts empty.'),
                    R('Where', 'Your study places with their opening hours. A place closed that day, or at those hours, is greyed and can’t be picked (“closed on Mondays”); a window that runs past the closing time is cut to the opening hours. The hours it is closed are hatched on the timeline.'),
                    R('Fill', 'Tick what to study (or “Add all that’s left”) and give each task its time, 15 minutes at a time; if it does not fit, you choose how much of each goes in.'),
                    R('Plan', 'Sessions of 30, 45 or 60 minutes with breaks of 5, 10 or 15, and 20 about every two hours. Breaks come on top of study time.'),
                    R('Three kinds of work', 'Theory (studio), Practice (esercizi), Review (Anki): each has its own light colour on every exam.'),
                    R('Change it', 'On the timeline, stretch the window from its top or bottom edge, also while you are studying in it: new sessions fill the room and the total on the band follows. Edit on the band opens everything else. Sessions you moved or did stay where they are.'),
                    R('Delete it', '× on its band or on Today’s card, or Delete at the top of the editor. Undo brings it back.'),
                    R('It learns', 'Your usual session length and how you split time: Settings → Focus & study shows it (Forget clears it).')
                ]),
                G('Reminders', [
                    R('When', '5 minutes before a study window, when it starts, when a session ends, when a break is over.'),
                    R('Where', 'Inside Cortex always; as notifications when you are in another window. On the phone allow them once in Settings → Focus & study.')
                ])
            ]
        },
        {
            id: 'notes', title: 'Notes',
            intro: 'A web of pages: each note links to others, and Cortex shows you what is connected.',
            groups: [
                G('Notes', [
                    R('Where you left it', 'The notes open on the last one you were in, on each device.'),
                    R('Find or start', 'The field above the list looks in every note: words, #tags, folders. No note with that title? {Enter} starts it.'),
                    R('Folders and tags', 'On the left; on a narrow screen press the name above the list. Drag a note onto a folder to move it.'),
                    R('Today’s page', 'A note for the day, with what was on and what you wrote.'),
                    R('Loose notes', 'The ones with no link and no tag. “Sort out” proposes a folder, tags and links, to accept one by one.'),
                    R('Several at once', '{Ctrl} and a click, or the tick above the list: move, merge, delete.')
                ]),
                G('Write', [
                    R('New note', '{N} on this page. Anywhere else {N} or {Alt+N} opens a quick sheet.'),
                    R('Change it', 'Click the text where you want to write (on the phone: the pencil, or two taps). It saves by itself; {Esc} or Done goes back to reading.'),
                    R('Links', '[[Title]] links to a note and suggests the ones you have; a title that does not exist yet becomes a note when you press it. [[Title|other words]] shows other words, ![[Title]] puts the note inside.'),
                    R('Tags and days', '#word makes a tag, @2027-01-15 opens that day.'),
                    R('Formulas', 'Between $ signs, $$ for one on its own line.'),
                    R('Markdown', 'Headings #, lists -, boxes - [ ], quotes >, boxes with a title > [!note], tables, code. {Ctrl+B} bold, {Ctrl+I} italic, {Tab} moves a line of a list inside.'),
                    R('New title', 'Change a title and every link to it follows.')
                ]),
                G('What is connected', [
                    R('Linked from', 'Beside each note: who links to it, and the words around.'),
                    R('Could be links', 'A title written without the brackets, here or in another note: one press makes the link.'),
                    R('Similar', 'Notes about the same things, worked out on your device.'),
                    R('Course', 'In the notes of a course: the next date and the hours studied.'),
                    R('Graph', 'All the notes and their links. Drag, zoom, press one to read what it is.')
                ]),
                G('With Gemini', [
                    R('Ask', 'A question to your notes: the ones about it are found on the device, and only those go to Gemini. The numbers in the answer open the note.'),
                    R('The wand', 'On a note: tidy up, summarise, explain simply, questions to test yourself (also for Anki), things to do. Nothing changes before you say so.'),
                    R('The key', 'Free and yours, in Settings. Without it everything else here works.')
                ]),
                G('In and out', [
                    R('Markdown files', 'Export every folder as a .zip; import .md and .txt files, Notion or Obsidian: “Import and export”, under the folders.'),
                    R('From the bar', '', ['note Ideas: a better timer', 'Ideas: a better timer'])
                ])
            ]
        },
        {
            id: 'study', title: 'Study',
            intro: 'University and Reading.',
            groups: [
                G('University', [
                    R('Courses', 'What is left: days to the exam, hours studied and the study plan of each one. The note button opens what you wrote on it.'),
                    R('Lectures', 'The week of lectures, also in the planner and in Tasks.'),
                    R('Dates', 'Exam dates with a countdown, and university fees as red deadlines.', ['appello Analisi 2027-01-15 09:00', 'tassa 156 2026-12-20 Seconda rata']),
                    R('Grades', 'Grades, averages (weighted, base 110) and progress to 180 CFU.', ['esame Analisi 1 28 9', 'uni info']),
                    R('Elsewhere', 'Close exams in Today → Coming up; days left and hours studied in the HUD’s Next exam card.')
                ]),
                G('Reading', [
                    R('Your books', 'The one you are reading (title, pages, where you start) and the ones in the queue.'),
                    R('Each night', 'Log pages read or where you stopped: before 15:00 it counts for last night, later for tonight.', ['read 20', 'letto fino a 150']),
                    R('Goal and forecast', 'Pages per night and books per year; when you will finish at your pace (last 7 nights) and at your goal.'),
                    R('Reminded', '“Last night?” in Today until you log it; the reading slot goes to Apple Calendar.')
                ])
            ]
        },
        {
            id: 'anki', title: 'Anki',
            intro: 'Your Anki decks seen from Cortex. Anki keeps the cards, the due dates and the algorithm; Cortex reads them on the computer and shows how much ground you have covered.',
            groups: [
                G('Anki', [
                    R('Subjects', 'A top deck and its -Fondamentale and -Dimostrazioni are one subject. It goes with the exam of University with the same name, or the one you pick under it.'),
                    R('Ground covered', 'Cards seen (not new) out of all the cards: for each subject, for each chapter (its subdecks) and day by day in the chart, with the minutes of review.'),
                    R('Due today', 'What Anki has for today in every deck, and how much you keep (answers that were not Again, last 30 days).'),
                    R('Review', 'On the computer: Review shows Anki’s own queue here. {Space} shows the answer, {1} {2} {3} {4} are Again, Hard, Good, Easy; Anki works out the next date.'),
                    R('math-tex', 'On the computer: choose a course and its chapters, try without writing, see what would change, then Apply. It runs tools/anki_sync.py.'),
                    R('Elsewhere', 'Phone, tablet and site show the last snapshot of the computer and open AnkiWeb. Today has a row (due, the next exam’s coverage); the widget starts a review; the minutes of an exam’s Anki task come from Anki.')
                ])
            ]
        },
        {
            id: 'money', title: 'Money',
            intro: 'Your real balance and every movement, piggy banks, where the money goes. Each part is a tab or a tile.',
            groups: [
                G('Money', [
                    R('Summary', 'Balance, free to spend, this month, the bank connection.'),
                    R('Movements', 'Every transaction: search, filter, change the category (Cortex learns the merchant).'),
                    R('Spending', 'This month by category, with budgets, the pace of the month and the top merchants.'),
                    R('Piggy banks', 'Goals that fill by themselves: a fixed amount each month, a % of income, round-ups of card payments. `#name` in an expense takes it from one.', ['out 25 #Holiday train']),
                    R('Balance', 'Day by day, as a chart.'),
                    R('Subscriptions', 'Spotted in your movements, plus bills you add; the ones due soon show on Today.'),
                    R('Wishlist', 'Things you are thinking of buying.', ['wish Book 18'])
                ]),
                G('Your bank', [
                    R('isybank', 'Read-only, through Enable Banking (PSD2): no payments, ever.'),
                    R('Updates', 'The desktop app reads balance and movements every 8 hours, and when you press Update (on the phone, Update asks the computer).'),
                    R('Every 180 days', 'The bank asks you to approve again; Cortex reminds you.'),
                    R('No duplicates', 'An expense you typed and the same one arriving from the bank become one.'),
                    R('Without a bank', 'Everything works by hand.', ['12€ lunch', 'in 500 scholarship'])
                ])
            ]
        },
        {
            id: 'gym', title: 'Gym',
            intro: 'The workout of the day and its weights. A section of its own: the phone can keep Gym and nothing else.',
            groups: [
                G('Gym', [
                    R('Schedule', '⚙ → Schedule: which days and when. It becomes the “Palestra” task everywhere, Apple Calendar included.'),
                    R('Splits', 'A → B → C… in order. Cortex works out each day’s split from what you really did: a missed day does not use one up.'),
                    R('One day', 'Change its split, skip it, or train on a day off: everything after adjusts.'),
                    R('Done', 'Saves the weight of every set: next time you see it as “last time”.', ['gym', 'gym done'])
                ])
            ]
        },
        {
            id: 'food', title: 'Food',
            intro: 'Meals, what you ate and your weight. A section of its own, apart from Gym.',
            groups: [
                G('Food', [
                    R('Meals', 'One row per meal with its time and what to eat each weekday; in Plan → Day they stand beside the timeline.'),
                    R('What you ate', 'As planned, skipped, real grams, or extra food: calories and macros are what you really had.'),
                    R('Week', 'All the meals of the week in one grid.'),
                    R('Food table', 'kcal and macros per 100 g.', ['food']),
                    R('Scale', 'Your weight and its trend.', ['weight 72.4'])
                ])
            ]
        },
        {
            id: 'ai', title: 'AI',
            intro: 'Chats with an AI that knows your Cortex: your days, study, notes, money, gym and food. Ask it, or tell it what to change: it shows the change first, and does it only with your OK.',
            groups: [
                G('Chats', [
                    R('A chat', 'Write and {Enter} (or {Shift+Enter} for a new line). It answers from your data, in your language, as long as needed; what is not in Cortex it says it does not know. The name at the top is the chat: its menu has the others, to go back to or delete. + starts a new one.'),
                    R('Changes', 'Add a to-do, an event, an expense, a note, tick a task, log weight or reading… it writes the commands of Cortex that do it under its answer (the same as the command bar, see Commands). Do it runs them, Not now leaves everything as it was; done, Undo takes them back.'),
                    R('Who answers', 'NVIDIA, with a free key from build.nvidia.com (only in the Windows app), and Gemini, with your key: Settings → AI. When one is busy (“too many requests”) or has no key, the other answers; the name under the answer says which.'),
                    R('Voice', 'The microphone: speak, press it again, and Gemini writes down what you said and sends it. The speaker reads the answers aloud with a voice of Windows, offline (also in Settings → AI).'),
                    R('Your notes', 'It reads the notes closest to what you ask; summaries and actions of a note stay in the note (Gemini).')
                ])
            ]
        },
        {
            id: 'apple', title: 'iPhone and Apple',
            intro: 'Cortex stays the source; the iPhone, the Watch and the Mac show it and talk back.',
            groups: [
                G('Apple Calendar, both ways', [
                    R('Cortex → iPhone', 'A “Cortex” calendar on iCloud with everything timed: events, timed tasks, the gym (split and exercises in the notes), study windows, routines, reading, and a ⏰ Wake up if you want. Alerts come from Apple, also with Cortex closed.'),
                    R('iPhone → Cortex', 'In that calendar: move or rename an event, move a task, delete a workout or a task (that day is skipped), add an event.'),
                    R('Your other calendars', 'Shown in Cortex, read-only.'),
                    R('How', 'The desktop app is the bridge: your Apple ID and an app-specific password stay on the computer. Settings → Account & sync → Calendars.')
                ]),
                G('iPhone Shortcuts', [
                    R('“Cortex Sera”', 'Every evening: tomorrow’s alarm, a reminder for each thing to do, a note with the plan, and one line with the summary. Works with the computer off.'),
                    R('Set up', 'Settings → iPhone: turn it on, copy the link, follow the guide on the same page. Test checks the link; New link stops the old one.')
                ])
            ]
        },
        {
            id: 'claude', title: 'Claude',
            intro: 'Cortex inside the Claude app: ask about your data in your own words, or tell Claude what to change.',
            groups: [
                G('In the Claude app', [
                    R('What to ask', 'How tomorrow looks, how much you studied this month and for which exam, what you spent on food, what a note said, how the bench press is going.'),
                    R('What it can change', 'Add, move and delete events and tasks, tick them, write notes, add expenses, log meals, weight, workouts and study time. It shows here in a second or two.'),
                    R('Undo', 'Ask Claude to undo. Settings → Claude lists its latest changes.'),
                    R('Set up', 'Settings → Claude: turn it on, copy the link, add it once in Claude as a custom connector. The same page has a switch for each part it can see. Bank keys never leave the computer.')
                ])
            ]
        },
        {
            id: 'devices', title: 'Devices and sync',
            intro: 'One Cortex on the computer, the phone and the browser.',
            groups: [
                G('Sync', [
                    R('Account', 'Sign in with your email, no password: Account in the menu.'),
                    R('Instant', 'A change reaches your other open devices in a second or two; the sync button in the header does it now. Offline, changes wait on the device.'),
                    R('Conflicts', 'When two devices changed the same thing, the newest wins and the other is kept: Settings → Account & sync → Saved conflicts.'),
                    R('Your devices', 'Three at most: the phone, the tablet and the computer (its app and its browser are the same one). Settings → Devices says which are open now.'),
                    R('Each device its own', 'Cards, dock, theme, font and background are set for each device; your data is the same everywhere.'),
                    R('Phone and tablet from the computer', 'Settings → Devices → Edit (or the phone and the tablet in the Arrange dock): you see it as it is, with your data. Move its cards, change its dock, look and background; the device shows it a moment later.', ['edit phone', 'edit tablet']),
                    R('GitHub Gist', 'An advanced alternative way to sync: Settings → Account & sync.')
                ]),
                G('Desktop app', [
                    R('HUD', '{H}: the window shrinks into a small one on top of the others (again: back to the whole app), with search and the cards you choose (Timer / up next, Timeline, Study windows, Tasks, Meals, Routines, Next exam: Settings → HUD); Compact keeps only the timer and search.'),
                    R('Ghost HUD', '{Alt+Shift+G}: only the timer, see-through, clicks go through it.'),
                    R('App or Immersive', 'Settings → Desktop. App: only the window of Cortex, as any program; closing it quits. Immersive: no big window, the desktop is Cortex: widgets on your screens, its dock on the primary one, and the sections come out of the dock as panels. To App the widgets go back into the dock; to Immersive they come out of it.'),
                    R('Panels', 'Immersive: a section of the dock comes out of its icon as a panel, two thirds of the screen, of the same glass as the widgets, with its tabs in a column on its left and all its keys. ⤢ gives it the whole screen (the widgets step aside), again: back. ✕ sends it back into the dock; nothing else closes it. One at a time: another section from the dock shows in the panel out. To have two side by side, ⊞ in the panel (pick the other) or Ctrl+click (or the middle button) on its icon in the dock; with two out, another beside sends back the one you used least recently. The icons of the panels out stay lit in the dock. Settings and the focus open in the window of Cortex, placed like a panel.'),
                    R('Widgets', 'A view of Cortex on your desktop, under your windows: a cell like its module, with no name, that you use as in the app. Today is four of them: Now (the timer, or what comes next), Today’s tasks, Exam and today, Coming up. Some views can be a card: the one Today has for them (the day plan as the next hours). A card fills its cell and only its list scrolls. Sizes as on iOS: small, medium, large, extra large; one of each kind. The first time the desktop comes ready, with Today and a sheet for notes.'),
                    R('Notes widget', 'A blank sheet: {Enter} saves, {Shift+Enter} goes to a new line. The folder is at its top right: pick one and it stays. The pin beside a folder fixes it (every note goes there, only its name shows); the pin at the top takes it off.'),
                    R('The dock', 'The dock of Cortex itself (its sections, More, the command bar), on the primary screen, along the top or the bottom (not the taskbar’s edge). It sits under your windows; push the pointer against its edge and it comes up in front of them, and it stays up while a panel is in front. A section comes out as a panel. More holds Edit the desktop. The keys of Cortex (N, T, H…) are not in the dock nor in the widgets (in a widget keys only write); in a panel they are.'),
                    R('Edit the desktop', '{Alt+Shift+E}, More in the dock, or Settings → Desktop: a veil comes up on every screen and the dock becomes the bar. Widgets stand still: drag one to move it, its corner to size it, “−” takes it away, ⚙ for its size and card or whole. Near another one (or the edge, or the dock) a widget lines up with it or keeps 20 px from it: a dashed line and “20” show it. Let go on top of another, it goes back. Add opens the gallery, with what is not on the desktop yet: a view, its size, card or whole, Add. Drag the dock, or press “Dock here” on the other edge, to move it; on another screen that screen becomes the primary one (with two screens the dock also has a button for it). Done or {Esc}: done.'),
                    R('Situations', 'The screens connected now are a situation (at home with two screens, out with the laptop alone): each keeps its widgets, primary screen and dock, and comes back when you connect the same screens. A new one starts with what the primary screen had. Rename or forget them in Settings → Desktop.'),
                    R('Start with Windows', 'Settings → Desktop: Cortex opens hidden when you sign in, with its icon next to the clock (Immersive: the dock and your widgets too). Immersive, closing the window keeps Cortex there (click the icon: Today as a panel; right click: edit the desktop, quit).'),
                    R('Glass', '{T} or its button in the header: the desktop shows through the window; tint and blur in Settings → Appearance.'),
                    R('Notifications', 'Windows notifications for the reminders, without sound.'),
                    R('Updates', 'The app follows the site by itself: what is new is downloaded in the background and opens with Reload, or the next time you open Cortex. Your data is not touched. Settings → About says which version you have.')
                ])
            ]
        },
        {
            id: 'settings', title: 'Settings',
            intro: 'Settings in the header, {,}, or `settings`. What each section holds:',
            groups: [
                G('Sections', [
                    R('General', 'Start screen, day hours (top and bottom of every timeline), your own pages and saved views, this help.'),
                    R('Devices', 'The phone, the tablet and the computer: which are open, and Edit to change the first two from here.'),
                    R('Appearance', 'Of this device: what the dock holds; theme (Terminal or Glass); cards and menus of liquid glass, frosted or solid, how clear, and their corners; course colours; font; width; density; the strip of the day; glass window, blur and tint (desktop).'),
                    R('Focus & study', 'How study windows plan, what Cortex learned (Forget), places and timetables, tasks and routines, reminders and notifications.'),
                    R('HUD', 'Compact, the shortcuts from any app (desktop), the HUD’s cards and their order.'),
                    R('Desktop', 'Windows app: App or Immersive, edit the desktop, start with Windows, the primary screen and the dock’s edge (top or bottom), the situations and their names, and how the widgets look (like Cortex, or their own glass, clearness and corners).'),
                    R('Background', 'What moves behind the app on this device, around the cards or through them: a vector field, with its particles, colours and how the cursor stirs it, or a lattice, a real function on the integers drawn as a moving 3D surface. In a full screen focus session it is always there, slower. Changing one turns it slowly into the next; Change every… walks through them. What the cards let through is in Appearance.'),
                    R('Modules', 'What you use: how often you open each module, and whether Cortex adapts to it. Switch modules on or off; Today is always on.'),
                    R('Account & sync', 'Sign in, sync now, saved conflicts, calendars (Apple, Google, Outlook), sync through a GitHub Gist.'),
                    R('iPhone', 'Alarm, Reminders and Notes through Apple Shortcuts: switch, link, test and guide.'),
                    R('Claude', 'Cortex in the Claude app: the link, what Claude can see and change, what it changed.'),
                    R('Data', 'Export everything, restore from a backup, export notes as Markdown, storage on this device.'),
                    R('AI', 'Who answers in AI: the NVIDIA key (free, build.nvidia.com) and the Gemini key (also for the notes, the voice and the sentences the command bar does not understand); reading the answers aloud.'),
                    R('Commands', 'Your own commands: one word that runs several.'),
                    R('About', 'The version you have and its updates (desktop app), send feedback, privacy.')
                ])
            ]
        },
        {
            id: 'data', title: 'Your data',
            intro: 'Where it lives and how to take it with you.',
            groups: [
                G('Your data', [
                    R('Where', 'On each device and, signed in, in your account. Bank keys and the Apple password stay only on the computer.'),
                    R('Backup', 'One JSON file with everything: Settings → Data → Export, or type it. Restore replaces the data on this device.', ['export']),
                    R('Notes', 'One Markdown file for each note, in a .zip, with links that work in Obsidian: Settings → Data, or Import and export in Notes. A zipped Obsidian vault or a Notion export comes in from there too.'),
                    R('Feedback', 'Something broken or missing: your email app opens with the message ready.', ['feedback the timer froze'])
                ])
            ]
        }
    ];

    // ------------------------------------------------------------------ text
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const md = (s) => esc(s)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\{([^}]+)\}/g, (m, k) => k.split(' · ').map(x => `<kbd class="cx-kbd">${x}</kbd>`).join(' '));
    const plain = (s) => String(s || '').replace(/[`{}]/g, '');
    const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

    function rowText(ch, g, r) {
        return fold([ch.title, g.title, r.k, r.c, r.d, ...(r.ex || []), ...(r.aka || [])].map(plain).join(' '));
    }

    // Every row with where it is, for search
    function allRows() {
        const out = [];
        CHAPTERS.forEach(ch => ch.groups.forEach(g => g.rows.forEach(r => out.push({ ch, g, r, text: rowText(ch, g, r) }))));
        return out;
    }
    // The page is in English; you can search it in Italian too
    const IT = {
        sveglia: 'alarm wake', promemoria: 'remind', ricorda: 'remind', avvis: 'remind notification',
        notific: 'notification', impostazion: 'settings', scorciatoi: 'shortcut keys', tast: 'keys',
        annulla: 'undo', ripristin: 'restore redo', cerca: 'search', ricerca: 'search', aiuto: 'help',
        calendari: 'calendar', giorn: 'day', settiman: 'week', mese: 'month', oggi: 'today', domani: 'tomorrow',
        sposta: 'move', rimanda: 'postpone', cancell: 'delete', elimin: 'delete', rinomin: 'rename', color: 'colour',
        allung: 'longer', accorci: 'shorter', ripet: 'repeat', ogni: 'every repeat', evento: 'event', appuntament: 'event',
        compit: 'task', attivit: 'task', abitudin: 'habit', fatto: 'done', finit: 'done', priorit: 'priorit',
        studi: 'study', esam: 'exam', appell: 'exam', tass: 'fee', universit: 'university', lezion: 'lectures',
        libr: 'reading book', lettur: 'reading', legg: 'reading', pagin: 'pages', matematic: 'math', eserciz: 'practice',
        ripass: 'review', sessione: 'session', pausa: 'break', paus: 'break', concentr: 'focus', timer: 'timer',
        nota: 'note', note: 'note', cartell: 'folder',
        soldi: 'money', spes: 'expense spend', spend: 'spend', entrat: 'income', stipendi: 'income', saldo: 'balance',
        salvadanai: 'piggy', risparmi: 'piggy save', banca: 'bank', conto: 'bank balance', abbonament: 'subscription',
        bollett: 'bill', desider: 'wishlist', comprar: 'wishlist buy', categori: 'category',
        palestra: 'gym', allenament: 'workout gym', scheda: 'split', dieta: 'diet', pasti: 'meals', pasto: 'meal',
        cibo: 'food', peso: 'weight', bilancia: 'scale', farmac: 'medicine', medicin: 'medicine', costanza: 'consistency',
        dispositiv: 'devices', sincron: 'sync', account: 'account', access: 'sign', tema: 'theme', sfondo: 'background',
        vetro: 'glass', trasparen: 'glass transparen', carattere: 'font', rosso: 'red',
        modul: 'modules', sezion: 'section', schede: 'tabs', finestr: 'window', esport: 'export', backup: 'backup',
        dati: 'data', privacy: 'privacy', segnal: 'feedback', comand: 'command', frase: 'sentence', scriv: 'type',
        luogh: 'places', post: 'places', orari: 'timetable', mattin: 'morning', pomerigg: 'afternoon', sera: 'evening',
        iphone: 'iphone', livell: 'layer', schermo: 'screen', mela: 'apple', telefon: 'phone', computer: 'desktop'
    };
    function alternatives(w) {
        const alts = [w];
        Object.keys(IT).forEach(k => {
            if (w.startsWith(k) || (w.length >= 3 && k.startsWith(w))) alts.push(...IT[k].split(' '));
        });
        return alts;
    }
    function search(q) {
        const words = fold(q).split(/\s+/).filter(Boolean);
        if (!words.length) return [];
        const sets = words.map(alternatives);
        return allRows().filter(x => sets.every(alts => alts.some(a => x.text.includes(a))));
    }

    // ------------------------------------------------------------------ drawing
    function rowHtml(r) {
        const k = r.c ? `<code>${esc(r.c)}</code>` : md(r.k);
        const aka = r.aka.length ? `<span class="hx-aka">also ${r.aka.map(a => `<code>${esc(a)}</code>`).join(' ')}</span>` : '';
        const ex = r.ex.length ? `<span class="hx-ex">${r.ex.map(x => `<button type="button" class="hx-try" data-try="${esc(x)}" title="Put it in the command bar">${esc(x)}</button>`).join('')}</span>` : '';
        return `<div class="hx-row"><div class="hx-k">${k}</div><div class="hx-d">${r.d ? `<span>${md(r.d)}</span>` : ''}${aka}${ex}</div></div>`;
    }
    function groupHtml(title, rows, note) {
        return `
            <section class="cx-group">
                ${title ? `<h3 class="cx-group-title">${esc(title)}</h3>` : ''}
                <div class="cx-group-body">${rows.map(rowHtml).join('')}</div>
                ${note ? `<p class="cx-group-note">${md(note)}</p>` : ''}
            </section>`;
    }

    let current = 'start';
    let query = '';
    let phoneDetail = false;
    const isPhone = () => typeof isMobileViewMode !== 'undefined' && isMobileViewMode;
    const chapter = (id) => CHAPTERS.find(c => c.id === id) || CHAPTERS[0];

    function mainHtml() {
        if (query.trim()) {
            const hits = search(query);
            if (!hits.length) return `<h2 class="cx-main-title">Nothing for “${esc(query)}”</h2><p class="hx-intro">Try another word, in English or Italian: “sveglia”, “salvadanaio”, “annulla”, “sfondo”.</p>`;
            const byGroup = [];
            hits.forEach(h => {
                const last = byGroup[byGroup.length - 1];
                if (last && last.g === h.g) last.rows.push(h.r);
                else byGroup.push({ ch: h.ch, g: h.g, rows: [h.r] });
            });
            return `<h2 class="cx-main-title">${hits.length} result${hits.length === 1 ? '' : 's'} for “${esc(query)}”</h2>
                ${byGroup.map(b => groupHtml(`${b.ch.title} › ${b.g.title}`, b.rows, '')).join('')}`;
        }
        const ch = chapter(current);
        return `<h2 class="cx-main-title">${esc(ch.title)}</h2>
            ${ch.intro ? `<p class="hx-intro">${md(ch.intro)}</p>` : ''}
            ${ch.groups.map(g => groupHtml(g.title, g.rows, g.note)).join('')}`;
    }
    function navHtml() {
        const counts = {};
        if (query.trim()) search(query).forEach(h => { counts[h.ch.id] = (counts[h.ch.id] || 0) + 1; });
        return CHAPTERS.map(c => {
            const active = !query.trim() && c.id === current;
            const n = counts[c.id];
            return `<button type="button" class="cx-nav-item ${active ? 'active' : ''} ${query.trim() && !n ? 'is-dim' : ''}" data-ch="${c.id}" ${active ? 'aria-current="page"' : ''}>${esc(c.title)}${n ? `<span class="cx-nav-hint">${n}</span>` : ''}<span class="cx-nav-chev" aria-hidden="true">›</span></button>`;
        }).join('');
    }

    function renderBody(page, { scrollTop = true } = {}) {
        page.classList.toggle('is-detail', phoneDetail || Boolean(query.trim()));
        page.querySelector('.cx-nav').innerHTML = navHtml();
        const main = page.querySelector('.cx-main');
        main.innerHTML = mainHtml();
        if (scrollTop) main.scrollTop = 0;
        const sec = page.querySelector('.cx-title-sec');
        if (sec) sec.textContent = query.trim() ? 'Search' : chapter(current).title;
    }

    function open(chapterId, q) {
        if (typeof closeModals === 'function') closeModals();
        if (typeof closeTerminal === 'function') closeTerminal();
        if (typeof closeMoreSheet === 'function') closeMoreSheet();
        document.getElementById('cx-settings')?.remove();
        if (chapterId && CHAPTERS.some(c => c.id === chapterId)) { current = chapterId; phoneDetail = true; } else phoneDetail = false;
        query = q || '';
        let page = document.getElementById('cx-help');
        if (!page) {
            page = document.createElement('div');
            page.id = 'cx-help';
            page.className = 'cx-settings-overlay cx-help-overlay';
            page.setAttribute('role', 'dialog');
            page.setAttribute('aria-modal', 'true');
            page.setAttribute('aria-label', 'Help');
            page.tabIndex = -1;   // a click anywhere keeps the keys inside the page
            page.innerHTML = `
                <div class="cx-settings">
                    <header class="cx-head">
                        <button type="button" class="cx-back" data-back aria-label="Back to the chapters">${cxIcon('left', 18)}</button>
                        <h2 class="cx-title"><span class="cx-title-root">Help</span><span class="cx-title-sec"></span></h2>
                        <input type="search" class="cx-input hx-search" data-hx-search placeholder="Search the help…" aria-label="Search the help" autocomplete="off" spellcheck="false">
                        <button type="button" class="cx-close" data-close aria-label="Close help">${cxIcon('close', 18)}</button>
                    </header>
                    <div class="cx-body">
                        <nav class="cx-nav" aria-label="Help chapters"></nav>
                        <main class="cx-main"></main>
                    </div>
                </div>`;
            (document.getElementById('modals-root') || document.body).appendChild(page);
            bind(page);
            page.classList.add('cx-opening');
            setTimeout(() => page.classList.remove('cx-opening'), 300);
        }
        const input = page.querySelector('[data-hx-search]');
        input.value = query;
        renderBody(page);
        if (!isPhone()) input.focus({ preventScroll: true });
        else page.querySelector('.cx-close')?.focus({ preventScroll: true });
    }
    function close() {
        const page = document.getElementById('cx-help');
        if (page && window.CortexMotion) CortexMotion.leave(page, () => page.remove());
        else if (page) page.remove();
    }
    const isOpen = () => Boolean(document.getElementById('cx-help'));

    // An example goes into the command bar, typed but not run
    function tryIt(text) {
        close();
        if (typeof openTerminal === 'function') openTerminal();
        setTimeout(() => {
            const input = document.getElementById('terminal-input');
            if (!input) return;
            input.value = text;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.focus();
        }, 60);
    }

    function bind(page) {
        page.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.stopPropagation();
                const input = page.querySelector('[data-hx-search]');
                if (query) { query = ''; input.value = ''; renderBody(page); input.focus(); }
                else if (isPhone() && phoneDetail) { phoneDetail = false; renderBody(page); }
                else close();
                return;
            }
            // the command bar opens in front: the page steps aside
            if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'k' || e.code === 'Space')) { close(); return; }
            // the app's single-key shortcuts stay behind the page
            if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) e.stopPropagation();
        });
        page.addEventListener('input', (e) => {
            if (!e.target.matches('[data-hx-search]')) return;
            query = e.target.value;
            renderBody(page);
        });
        page.addEventListener('click', (e) => {
            const t = e.target;
            if (t === page || t.closest('[data-close]')) { close(); return; }
            if (t.closest('[data-back]')) { phoneDetail = false; query = ''; page.querySelector('[data-hx-search]').value = ''; renderBody(page); return; }
            const nav = t.closest('.cx-nav-item[data-ch]');
            if (nav) { current = nav.dataset.ch; query = ''; page.querySelector('[data-hx-search]').value = ''; phoneDetail = true; renderBody(page); return; }
            const tr = t.closest('[data-try]');
            if (tr) tryIt(tr.dataset.try);
        });
    }

    // ? anywhere goes through openShortcutsHelp (js/ai/terminal-ui.js)
    root.CortexHelp = { CHAPTERS, open, close, isOpen, search };
})(typeof window !== 'undefined' ? window : globalThis);
