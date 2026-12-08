# Coding-agent prompt · Remove the landing page

Work in the existing Crystal People repository. Make this focused routing change only. The public marketing **landing/home page** is being removed. Do **not** remove a language selector, locale routes, translations, or other localization code.

Read the current route tree, authentication checks and `design.md` before editing. Identify the page actually served at `/` and the actual existing route for each role. Use the names already in the repo unless a small alias is needed; do not rebuild the framework, rewrite the dashboards, or migrate the database for this ticket.

## Required behavior

1. Replace the marketing content at `/` with a redirect. If there is no valid session, send the visitor to the existing sign-in route. If there is a valid session, resolve its role using the existing trusted server-side mechanism and send the visitor to the Manager or Employee Dashboard.
2. Keep the sign-in page as the demo entry point. Preserve existing role-specific access rules, direct links, API authorization, logout and Supabase row-level security. Do not trust a query string, selected UI role, or client-side store for authorization. If a valid session has no known role, use the existing access-denied/account error handling instead of guessing or creating a redirect loop.
3. Make Logo/Home links and post-logout navigation resolve to Sign in or the correct dashboard, with no links to the removed marketing page. Remove copy, components and assets that were used **only** by that page; keep shared brand assets. No new sign-up, AI, or public dashboard.

## Acceptance checks

- Signed out: opening `/` leads to Sign in. Opening a dashboard URL directly does not reveal protected data.
- Signed-in manager: opening `/` lands in the Manager Dashboard. Signed-in employee: opening `/` lands in the Employee Dashboard.
- Wrong-role deep links are denied or safely redirected according to existing policy. An expired session or a session without a recognized role does not loop.
- Signing out from either dashboard returns to Sign in; browser Back does not re-expose protected review data.
- Existing dashboards, demo accounts, and API behavior are unchanged. No locale features were removed.

Run the project’s relevant tests and build. Report the routes/files you changed, the checks that passed, and anything you could not verify. If you only find an offline HTML prototype, say so: change the demo’s initial route without implying it has real authentication.

