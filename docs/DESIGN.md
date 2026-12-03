# Auxa design language

Read this before you build or change any screen. Tokens live in `src/tokens.css`; use them, and do not add new raw sizes, corners, colours or easings. If something here is wrong for a screen, change this file first, then the screen.

## 1. Who Auxa is

**Genre: character, with a quiet practice room.**
- Auxa is a learning app: people come back every day because something is waiting for them.
- That something is the **guide hands**. They are not decoration: they show every finger on every key, so without them the app stops teaching.
- Around the hands, the practice screen stays **quiet**: paper-white score and keys, one accent, nothing that competes with the music.

**The material we own: teal light.**
- The hands, the key glow, the rings when a note lands, the "now" marker: all are teal light on a night stage.
- Warm amber (`--warm`) is lamplight: streaks, wins and the certificate. It is never used for errors.

**The gap we fill.**
- The big piano apps either feel like a children's game (scrolling coloured notes, cartoon rewards) or like a quiet adult library with no one there.
- Auxa is a warm adult teacher who sits beside you and shows you with its hands, for church, gospel and the songs people already sing.

## 2. Principles

1. **One job per screen.** Each screen has one main action, styled as the primary button. Everything else is secondary.
2. **The music is paper.** Sheet music and piano keys stay paper-white in both themes; they are read like paper.
3. **Calm everywhere, one moment to remember.**
   - Practice is quiet.
   - The win (a mastered piece, a sealed certificate, a level theme) is big, warm and worth a screenshot.
4. **The character needs you.** The hands react to what you do: they wait, show again and celebrate. Your care (streak, practice) makes them glow brighter.
5. **Numbers come with meaning.** Never show a score alone. Pair it with one plain sentence ("Steady rhythm. Bar 9 needs slower hands.").
6. **Copy sounds like a person.** Short, specific and kind. No "Error", "Invalid", "Access denied" or "Failed".
7. **Design the moments that get skipped.** The empty screen, the error, the first time and the win are designed, not left to defaults.

## 3. Tokens

### Colour

| Token | Use |
|---|---|
| `--accent` (also `--lime`) `#1ee3dc` | The one accent: primary actions, live state, the hands' light |
| `--accent-2` (also `--lime2`) | Hover and pressed accent, borders on selected items |
| `--on-accent` | Text on accent backgrounds |
| `--warm` `#e8a33d` | Streaks, celebrations, certificates |
| `--ok` / `--ok-soft` | Correct notes, passed |
| `--amber` / `--amber-soft` | Timing or tuning to improve, things to check |
| `--bad` / `--bad-soft` | Wrong notes, destructive actions |
| `--ink`, `--ink2`, `--muted` | Text: main, secondary, quiet |
| `--card`, `--white`, `--soft`, `--hair`, `--line2` | Surfaces and hairlines (themed light/dark) |
| `--glow` | Teal light halo for live or "now" elements |

- Colour carries meaning. Green means right, amber means check, red means wrong. Never use them as decoration.
- The accent goes on at most one main action per view.
- Dark theme is the default stage. Light theme must work too.

### Type

- **Geist** (`--head`) for headings and big numbers.
- **Inter** (`--font`) for everything else.
- Both are bundled, so they work offline in the Android app. No other fonts, except the certificate's serif (a printed document) and Instrument Serif italics on the home page.

| Token | Size | Use |
|---|---|---|
| `--fs-11` | 11 | Tiny labels, key letters (the minimum) |
| `--fs-12`, `--fs-13` | 12, 13 | Captions, meta, chips |
| `--fs-14`, `--fs-15` | 14, 15 | Body, buttons |
| `--fs-16`, `--fs-18` | 16, 18 | Card titles, inputs on phones |
| `--fs-20` – `--fs-28` | 20–28 | Section and page titles |
| `--fs-34` – `--fs-64` | 34–64 | Hero numbers and display |

- Weights: 400 body, 500 headings and labels, 600 emphasis, 700 rare (big numbers).
- Big number, small label: a hero number per screen at most.

### Space

- Scale: `--s-2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32, 40, 48`.
- Cards in a column are 16 apart. The rule `.page > .card + .card` does this for every page, so new cards need no margin of their own.
- Inside a card, sections are 12 to 16 apart.
- Controls in a row are 8 apart.
- Touch targets are at least 40 × 40 on phones.

### Corners

| Token | Use |
|---|---|
| `--r-2` | Thin bars and meters |
| `--r-6` | Tags, small marks |
| `--r-10` | Inputs, small buttons, thumbnails |
| `--r-14` | Buttons, list rows, inner panels |
| `--r-20` | Cards and sheets |
| `--r-28` | Large hero cards |
| `--r-pill` | Chips, pills, round buttons |

Rounded everywhere: no sharp corners on anything you can touch.

### Motion

- `--ease` is the one curve: things settle like real objects. Nothing bounces or overshoots.
- `--t-fast` 120 ms (press, hover), `--t-base` 200 ms (panels, chips), `--t-slow` 400 ms (cards entering, progress), `--t-scene` 700 ms (big moments).
- Respect "reduce motion": the tokens drop to 0.
- The hands move by the hand solver, not by CSS. Their emotional states (see section 6) last 300 to 900 ms and settle.

## 4. Components

- **Card:** `--card` surface, `--hair` border, `--r-20`, 16 to 20 padding. Title in Geist at `--fs-16` to `--fs-18`, meta in `--muted`.
- **Buttons:**
  - `.btn.dark` is the primary action (ink on dark mode, inverted on light).
  - `.btn.lime` is reserved for the single most important action on a screen: Practice, Continue, Start singing.
  - `.btn` is secondary. Icon-only buttons are 38–40 px, with an `aria-label` and a tooltip.
- **Chips and segmented controls:** pills, `--fs-13`. A selected chip is `--white` on `--pillbg`.
- **Sheets and dialogs:** bottom sheet on phones, centred card on desktop, `--r-20`. Always closable by tapping outside and by a close button.
- **Lists:** rows `--r-14`, one primary tap target per row. Destructive actions are secondary and need a second tap or an undo.
- **Paper surfaces** (score, staff, keys): `#fbfaf7` in both themes, `--r-14` or `--r-20`.

### Phones (≤ 700 px)

- One column. The keyboard bar shows icons only. Toolbars may scroll sideways but never cut a control in half.
- Stacked cards keep the 16 gap.
- Text never below 11 px. Inputs are at least 16 px so the phone does not zoom.

## 5. Voice and copy

We sound like a patient teacher: warm, direct, specific, never cute or cold.

| Moment | Not this | This |
|---|---|---|
| Error | "Error: request failed" | "That didn't save. Check your connection and try again." |
| Permission | "Access denied" | "Auxa needs the microphone to hear your piano. Allow it in settings." |
| Empty | "No items" | "No songs yet. Open a score, or scan a page you own." |
| Wrong note | "Incorrect" | "That was D. Try E, one key to the right." |
| Win | "Level complete" | "Level 2 is yours. Listen to your theme." |
| Reminder | "Don't forget to practise!" | "Bar 9 of Amazing Grace tripped you yesterday. 3 minutes?" |
| Giving up | "You have unread reminders" | "These reminders aren't working. We'll stop for now." |

**Rules**
- Say what happened, then what to do.
- Name the real thing (the bar, the note, the song).
- Use American spelling, no em dashes and no exclamation marks in errors.
- One idea per sentence. Buttons are verbs: "Save", "Try again", "Hear your take".
- Never blame the user. Never fake urgency.
- Errors go through `humanError(e, 'Saving the certificate')` in `src/ui/copy.ts`, so a raw technical message never reaches the screen.
- Exception: spoken lesson lines in `src/curriculum/narration.ts` keep their wording, because the coach's recordings are matched to the exact text.

## 6. The character: guide hands

The hands are teal light (glass with a bright rim) in marketing and real-skin or drawn in practice. They play the real fingering from the hand solver.

| State | When | What the hands do |
|---|---|---|
| Ready | Before a piece | Rest over the first notes, breathing slightly |
| Waiting | "Waits for me" mode | Hold the next finger down softly; a gentle tap after a few seconds |
| Right | Correct note | A soft teal glow on that fingertip |
| Wrong | Wrong note | Lift, then show the right key again, slower |
| Win | Pass or master | A short celebration, then light rises from the keys |
| Care | Streak | Their glow grows brighter with your streak, dims if you stay away |

In code: `src/ui/Hands3D.tsx` runs the states (props `demo`, `correction`, `right`, `win`, `care`); `HandsLayer` reads the streak glow from `progress.careLevel()` and draws the win light (`.hands-win`). With reduced motion the hands keep the glows but skip the breathing, taps and lifts.

**The signature moment:** when you master a piece, the hands fade into light and you play the last bars alone. That's the screenshot.

How it works: on the attempt that can master a piece (you have tried it before, and one more pass masters it; in My Music, a section you have passed before), the hands rise into light and fade out for the last two bars (`src/hands3d/alone.ts`: never more than the second half, at least two notes). The teacher says "The last bars are yours. Play them alone." A wrong note brings the hands back to show it, then they fade again. A pass says "You played the ending alone." on the result. The first time you play anything, the hands stay.

## 7. Outside the app

- **Widget first, notification second, app third.** The home-screen widget shows one number (your streak), today's short piece and one button.
- **Notifications are specific and human, at the right time.** They name the song or the bar. After a week of no response, send one honest "we'll stop" message and stop.

How it works: `src/outside.ts` writes every word while the app is open: the widget's text for today and the next two days, and one reminder per day for the next week. The Android app (`AuxaWidget.kt`, `Notify.kt`) only shows them, and skips the reminder on a day you already practiced. Reminders land on days 1, 2, 4 and 6 after your last practice, and day 7 is the last one ("We'll stop for now"). Nothing more until you play again. The bar that tripped you, your streak and the next lesson stay on the phone.

## 8. Before you ship a screen

- [ ] It has one main action, and only one accent button.
- [ ] It uses only tokens: no new px sizes, radii, colours or easings.
- [ ] It works at 393 px wide and on desktop, in dark and light.
- [ ] It has an empty state, an error state and (if it has one) a win state, written in our voice.
- [ ] Touch targets are at least 40 px, and icon buttons have labels.
- [ ] Numbers come with a sentence that says what they mean.
- [ ] It keeps the score and keys paper-white.
