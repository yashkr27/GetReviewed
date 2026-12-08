# Crystal People (Lite) · DESIGN.md

**Design scope:** three visible pages: Sign in, Manager Dashboard, Employee Dashboard. The review form is an open state of the Manager Dashboard, not a fourth page. The root URL only redirects. No marketing landing page, no sign-up, and no AI UI in this pass. The hiring brief still requires a meaningful AI integration for the final submission; it is not part of this design spec.

## Visual direction

Make this look like Crystal Group’s internal review tool. Borrow the company’s visual identity, not its marketing layout. Use one strong heading, direct labels, compact rows, clear dividers, and a single primary action per panel. Make the page feel complete through useful detail, not decoration.

- Use the official, unmodified horizontal logo in the header on a near-white surface. Start at 135–155 px wide on desktop, preserve its aspect ratio, and leave breathing room. Show “Crystal People (Lite)” separately as the product name. Do not recolor, stretch, trace, or place the logo on a low-contrast background.
- Use Poppins for headings and interface copy. Use normal sentence case. Use tabular numerals if the selected font supports them.
- No giant headlines, gradient washes, floating ornament, stock imagery, card grids, decorative pill labels, or long product copy. Save visible status badges for actual states.
- Use navy for primary actions and critical text. Use the brand yellow sparingly to pick out pending work or an active focus area. Pair yellow with dark navy text; do not set yellow text on white or white text on yellow.

| Token | Value | Use |
|---|---|---|
| Brand navy | `#0F2854` | Primary buttons, active controls, dark text |
| Brand yellow | `#FAC212` | Limited emphasis, never the only status cue |
| Brand near-white | `#FEFFFE` | Page and header surface |
| Brand cool surface | `#F8F9FF` | Review context and subtle grouping |
| UI secondary text | `#475569` | Supporting labels and hints |
| UI divider | `#D8DFEA` | Row separators and quiet panel borders |
| UI error | `#991B1B` | Error text with a written recovery action |

Website colors and typeface come from [Crystal Group’s site stylesheet](https://www.crystalgroup.in/_astro/_slug_.B4H6QSa0.css). The secondary text, divider, error color, and dashboard spacing are product-specific additions, not official Crystal brand standards. Check text contrast against [WCAG 2.2 AA](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).

## Layout and components

- Desktop starting frame: 1440 px. Use a 64 px header, a centered content area up to 1280 px, and 32–48 px side gutters. Use one restrained product header with role/account and Sign out; don’t invent a full sidebar for one role-specific page.
- Type: page titles 28–32 px/600; section titles 18–20 px/600; body and form labels 13–15 px; captions 12–13 px. Spacing steps: 4, 8, 12, 16, 24, 32, 48 px. Typical corner radius 4–6 px. Reserve shadows for floating elements, not the main layout.
- Reuse: brand header, primary and secondary buttons, status labels, review cycle selector, queue row, labeled score control, and own-review timeline entry. Include hover, visible focus, disabled and error states for controls.
- At 360 px, stack the review form below the queue or present it as a full-height panel on the same route. Keep labels and feedback readable without sideways page scrolling. Guide keyboard focus into the open review and back to the triggering row when closed. Never rely on color, hover, or a chart alone.

## Screen 1 · Sign in

A small, branded sign-in screen, not a homepage. Put the logo, product name, one-line explanation, and sign-in controls together. Make the intended reviewer path unmistakable: **Try Manager demo** and **Try Employee demo** may use only the existing, restricted synthetic accounts if already supported by the app. Otherwise, show the existing sign-in form and put demo credentials/instructions in the review handoff, not privileged keys in browser code. Keep visible loading and incorrect-credentials states. Do not let a role choice set authorization: the signed-in account determines the role.

## Screen 2 · Manager Dashboard (design this first)

Design the dashboard with **one pending employee’s review already open** so the critical workflow can be reviewed in one Figma frame.

- **Queue and cycle:** current month by default; show “12 of 20 submitted · 8 remaining” as a compact line, not metric cards. Make remaining count a pending filter. Show All, Pending, Submitted. List pending first with a clear **Review** action; submitted rows say **View**. Clicking **Review** opens the form immediately, without an intermediate profile screen. Earlier cycles are read-only.
- **Required actions:** (1) choose 1–5 separately for Output Quality, Attendance and Teamwork; (2) write one feedback comment, with a 500-character count; (3) submit the review. Anchor the scale in plain language (3 = Meets expectations); do not prefill a current score. On desktop, aim for a roughly 55:45 split between queue and review area.
- **Context:** show the selected employee’s name and review month, then a compact previous review with its scores and comment. Prior feedback should support the form, not compete with it. Mark “No prior review” explicitly when relevant.
- **States:** keep typed input on save failure. Disable repeated submission while saving. Confirm only after save, update the pending count, and show **Review next** if another item is pending. If the review already exists, show the saved version rather than overwriting it.

## Screen 3 · Employee Dashboard

- **Latest scores:** lead with the current month and the three individual scores; no blended score. Show an explicit Pending or Published label.
- **Full feedback:** show the manager’s entire comment without an accordion. When the current month is pending, say so and keep the last submitted review visible, clearly dated. On a first review, explain that no feedback has been published rather than showing zeroes.
- **Timeline:** put earlier reviews below the latest feedback, newest first, with month, three scores and comment. A trend chart is optional and secondary; use a fixed 1–5 scale and represent missing months as gaps, never zeroes. Employees only see their own reviews; no comparisons, rankings or AI widgets.

## App boundaries and review checklist

- Visible routes: `/sign-in`, `/manager`, `/employee`. Guest at `/` goes to Sign in. Signed-in users at `/` go to their own dashboard. Keep server-side route, API, and data permissions; hiding a link is not authorization.
- Submission stack in the brief: React or Next.js and Supabase. The earlier Vue offline file is a visual prototype only.
- Figma first pass: one Manager Dashboard frame, form open, using the included logo and tokens. Don’t start the other pages until this screen feels right. Show the queue, all three rating fields, the comment field and **Submit review** together at desktop size.
- Check the complete path: reviewer can get into either role; manager can find a pending employee and submit once; the right employee can read the review after signing in. Show empty, pending, error and success states without exposing anyone else’s data.

## Sources and assets

- [Crystal Group website](https://www.crystalgroup.in/) and [official header logo PNG](https://www.crystalgroup.in/_astro/crystal-logo-black-1.CW5iOGs0.png), preserved in `assets/brand/`.
- [Google Fonts Poppins source and license](https://github.com/google/fonts/tree/main/ofl/poppins), bundled in `assets/fonts/poppins/`.
- [Culture Amp: manager review workflow](https://support.cultureamp.com/en/articles/10423065-manager-s-guide-to-performance-reviews) and [15Five: review cycle overview](https://success.15five.com/hc/en-us/articles/50988666373659-Understand-the-Overview-tab-in-a-review-cycle) informed the queue structure, not its visuals.
- No dashboard photos, icon pack, or custom imagery are needed. Use the existing project’s accessible icons, if any, rather than introducing a second system. Do not invent asset URLs or download stock filler.

