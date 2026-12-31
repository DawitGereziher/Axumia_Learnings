# Design system

How the web app's screens share one look in both themes (platform checklist part 10).

## Colours: always use a token

Write colours as theme tokens, never as fixed hex values, so that each screen works in the dark
theme (the default) and the light theme (the sun button in the navigation).

| Use | Token |
|---|---|
| Page background | `var(--bg-primary)` |
| Card or panel | `var(--card-bg)` with `1px solid var(--card-border)` |
| Input, row or chip inside a card | `var(--bg-surface)`, or a faint layer `var(--overlay-1)` / `var(--overlay-2)` |
| Main text | `var(--text-primary)` |
| Secondary text | `var(--text-secondary)` |
| Hints, dates, captions | `var(--text-muted)` |
| Links and highlights in text | `var(--accent-text)`, `var(--highlight-text)` |
| Success, error, warning | `var(--success)`, `var(--error)`, `var(--warning)` |
| Information, "processing" | `var(--info)`, `var(--info-soft)` behind it |
| Gold (admin console accents) | `var(--gold)` |
| Primary button | `className="btn-primary"`; other buttons `btn-ghost`, `btn-outline` |

Each token has a dark and a light value in `globals.css` and `tokens.css`. Fixed colours are
fine only as white or dark text on a solid coloured button or badge, which reads the same in
both themes, and in the video player, which stays dark on purpose.

`npm run colors:check` (in CI) fails when a fixed dark-theme text colour (`#94a3b8`,
`#f8fafc`…) or panel (`#0f172a`, `rgba(15,23,42,…)`) comes back. Files still changed by open
pull requests (the course pages, the course editor, the leaderboard) and the video player are
left out of the check for now.

## Spacing, corners, shadows

`tokens.css` has `--space-1` (0.25rem) to `--space-7` (3rem), `--radius-sm` (8px),
`--radius-md` (12px), `--radius-lg` (16px), `--radius-pill`, and `--shadow-card` and
`--shadow-pop`.

## Loading, empty and error states

Use `components/ui/States.tsx`:

```tsx
{loading ? <LoadingState />
  : error ? <ErrorState onRetry={reload} />
  : items.length === 0 ? <EmptyState title={t('empty')} action={<Link href="/courses">…</Link>} />
  : <List … />}
```

They announce themselves to screen readers (`role="status"` and `role="alert"`) and use the
same spacing everywhere. The notifications page uses them; other pages move over as they are
worked on.

## Phones

`e2e/layout.spec.ts` (in CI) opens the public pages 360 px wide and fails if anything is wider
than the screen. It also runs axe's contrast check on public pages in the light theme. Wide
tables go inside a box with `overflowX: 'auto'`.

## What changed in part 10

- About 60 screens and components moved from fixed dark-theme colours to tokens: about
  1,200 lines (text, panels, inputs, borders and status colours), plus the admin console.
  Before, the light theme showed light grey or white text on white cards on those screens.
- New tokens: `--info`, `--overlay-1`, `--overlay-2`, spacing, corners and shadows.
- New shared states, the colour check and the phone-width and light-theme tests.
