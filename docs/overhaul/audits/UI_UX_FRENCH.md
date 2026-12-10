# UI/UX, accessibility, responsive, and French-localization audit

Date: 2026-12-10
Branch: `elsa/kairo-overhaul`

## Verdict

French is currently a partial shell translation, not a complete locale. The safe route is to build localization/design foundations first, then localize by domain. Translating screens before fixing the runtime, formatters, account persistence, and shared accessible primitives would create rework.

## Quantified baseline

- English and French catalogs each contain 130 leaf keys with matching key sets.
- Only 9 application files import `useTranslation`; about 44 static `t()` calls were found.
- Three referenced keys are missing from both catalogs: `common.viewing`, `common.back_to_today`, and `tasks.added`.
- The translator has no interpolation, plurals, select/gender, rich text, typed keys, or missing-key enforcement. An existing `{{count}}` placeholder would render literally.
- An AST scan found roughly 1,725 hardcoded user-facing string occurrences across 102 TSX files: about 1,115 JSX text occurrences, 278 user-facing attributes, 317 label/message-like properties, and 15 feedback strings. This includes duplicates/fragments and some false positives, but establishes the scale.
- Accessibility copy is mostly English: 35 literal English `aria-label`s, 95 literal `title`s, and 107 literal placeholders were found.
- Locale is stored only in local storage. Existing `user_settings.locale` is unused, so language does not follow the account or reliably reach server notifications/emails.
- There is no pre-auth/onboarding language selector, browser-language first-run detection, or dynamic `<html lang>` update.
- Daily Log speech recognition is fixed to `en-US`.
- About 43 display date patterns lack explicit locale handling; 26 `.toFixed()` calls bypass locale number/currency formatting. Several formatters follow browser locale instead of Kairo's selected language.
- French needs Monday-first calendars, 24-hour time, decimal commas, narrow no-break spaces, localized currency placement, accent-insensitive search, and locale-aware sorting.
- Eight email templates, six scheduled notification types, database-trigger notifications, push fallbacks, Android widgets, PWA/install copy, and export copy need localization. Notifications currently store rendered English title/body, preventing later language switching from translating existing items.
- Hosted Supabase Auth email templates are outside the repo and must be included in the French completion scope.
- Raw server error messages are shown in several flows and need localized error-code mapping.

## Accessibility findings

- 64 of 138 detected icon-only buttons lack an accessible name.
- 159 labels but only 10 `htmlFor` attributes; most inputs rely on adjacent text or placeholders.
- Interactive state semantics (`aria-expanded`, `pressed`, `selected`, `current`) are largely absent; tabs/segmented controls and SheetSelect need proper semantics and keyboard behavior.
- Many custom overlays bypass Radix focus trapping, Escape handling, labelled dialog semantics, background inertness, and scroll locking.
- Hover/gesture-only actions need visible keyboard-operable equivalents.
- `focus:outline-none` appears 148 times and can defeat the global focus-visible style.
- Many touch targets are below 44×44 CSS px.
- Muted text contrast is below WCAG AA in every theme; several accent/status colors also fail on some surfaces.
- Hundreds of labels use 8–11px text; French must not be solved by shrinking type.
- No reduced-motion handling was found; global `user-select: none` impairs copying/accessibility.
- Charts/heatmaps lack localized text alternatives and summaries.
- Save/sync/offline/error states are not consistently announced; native `alert`/`confirm` remain in several flows.

## Design-system and responsive findings

Strengths to preserve: mobile-first shell, safe areas, bottom navigation, contextual FAB, bottom-sheet/dialog pattern, theme tokens, five themes, zoom allowed, and many responsive grids.

Gaps:

- Almost no shared primitive layer; buttons, inputs, cards, tabs, chips, sheets, icon buttons, and section headers are repeatedly hand-built.
- Hundreds of arbitrary Tailwind values, direct palette colors, and hex colors bypass tokens.
- Radius, shadow, z-index, page max-width, and navigation labels are inconsistent/duplicated.
- French copy creates overflow risk in bottom navigation, segmented tabs, desktop topbar/sidebar, dashboard fixed-height widgets, settings rows, modals, notification panel, calendars, agenda, finance summaries, and conversation/composer layouts.
- Inactive tab labels are hidden on mobile in several domains, harming discoverability and accessible names.
- Dashboard breakpoints create an awkward tablet range; desktop widgets can clip longer French content.
- Conversation height/keyboard/safe-area/offline-banner interactions need `dvh`/visual-viewport testing.

## Implementation sequence

1. **Foundation**
   - ICU-style interpolation/plurals/select/rich text, typed keys, extraction/hardcoded-string lint, locale parity CI, pseudo-localization.
   - Account locale persistence plus local pre-auth mirror and browser-language detection.
   - Central date/time/relative/number/currency/percent/compact/list/plural formatters.
   - French glossary/tone and correction of awkward existing translations.
   - Shared accessible primitives and semantic design tokens; fix contrast before screen translation.

2. **Global shell/account**
   - Navigation, auth, onboarding, recovery, settings, profile, More, install, offline/sync/error/confirmation states.
   - Pre-auth language switching and localized server-error mapping.
   - Recovery-phrase words remain unchanged; instructions localize.

3. **Core daily loop**
   - Dashboard/widgets, Daily Log/history, tasks/agenda/inbox/quick capture, notes/search/trash.

4. **Major domains**
   - Finance, goals/projects, books, friends/messages/sharing attachments.
   - Separate stable category/status IDs from localized display labels; preserve custom/user content verbatim.
   - Respect selected currency rather than assuming French means EUR.

5. **Off-screen communication**
   - Structured notification type/parameters rendered in recipient locale.
   - Push, email, hosted auth templates, Android `values-fr`, widgets, PWA/export copy.

6. **French quality pass**
   - Native-speaker review, terminology/formality/punctuation/capitalization consistency, screenshot review across widths/themes.

## Acceptance criteria

- No hardcoded user-facing strings outside an explicit allowlist for brand names, user content, external metadata, and recovery words.
- Locale parity and required message parameters enforced in CI; missing French fails rather than falling back silently.
- Switching language updates visible UI, accessibility labels, placeholders, tooltips, dialogs/menus/toasts/errors, document language, dates/times/relative times, numbers/currency/percents, speech recognition, notifications/emails/push, and Android widgets.
- Language persists across devices through the account.
- French screenshots pass at 320, 360, 390, 768, 1024, and 1440px plus 200% zoom/text scaling.
- Pseudo-localized +35% text does not clip critical actions or hide labels.
- Keyboard-only completion of auth, navigation, task creation, note editing, finance entry, settings, dialogs, and dashboard reordering.
- French contextual screen-reader names/states; WCAG AA contrast; reduced-motion support.
- Notification/email singular/plural snapshot tests.
- Accent-insensitive French search.
- Existing user content, custom categories, book metadata, and recovery words remain unchanged.
