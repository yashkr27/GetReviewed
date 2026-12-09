# Jarvis for Crystal People (Lite)

Functional requirements for the manager and employee review assistant

*Draft for implementation, 10 December 2026*

A manager can say “Hey Jarvis, open the July review cycle” and arrive at July’s read-only queue. An employee can ask “How can I improve my Teamwork?” and get advice tied to their own published feedback. Both requests start with the same assistant. Their effects depend on the signed-in role and the user’s words.

### What the walkthrough established

| Demo account | Observed state on the deployment |
| --- | --- |
| Ananya Verma  —  Manager | December 2026 had 20 assigned employees, 15 submitted reviews and 5 pending. The cycle picker offered June through December. A submitted December review exposed Edit review, Save changes and Cancel. |
| Priya Nair  —  Employee | December pending. The latest card showed November, including Teamwork 3/5. Her timeline skipped October. The six-month table represented missing scores with dashes. |
| Aditi Rao  —  Employee | December published, with Output Quality 5/5, Attendance 4/5 and Teamwork 4/5. The same review appeared at the top of her timeline. |
| Rohan Das  —  Employee | December pending and no earlier published reviews. The latest card, timeline and trend each showed a first-review empty state. |

### How to use this specification

The observed screens establish the product baseline. Requirements M, E and S describe proposed Jarvis behavior. The API and acceptance checks are the backend-first handoff. Use live queue and cycle data at runtime. The names, counts and dates above are test examples.

The walkthrough exercised sign-in, navigation, filtering, draft entry, edit/cancel and sign-out. Persistent submission, saved edits, duplicate writes and save failures were not exercised on the live deployment. Verify them in isolated tests.

Walkthrough sources. [Sign-in & demo presets](https://get-reviewed.vercel.app/sign-in)   /   [Manager workspace](https://get-reviewed.vercel.app/manager)   /   [Employee dashboard](https://get-reviewed.vercel.app/employee)

## Manager navigation

Open a control, select a month, and read the queue as separate intents.

| Manager says | Required result |
| --- | --- |
| M-01  “Show me the cycle dropdown.” | Scroll to and focus Cycle. Open the selector if the control supports programmatic opening. Keep the selected month. Provide a keyboard-accessible fallback if the native picker cannot be opened. |
| M-02  “Hey Jarvis, open the review cycle for July.” | Resolve July against the manager’s available cycle options. If July 2026 is the unique match, select it, load that cycle, then focus the cycle heading or results region. Show the app’s past-cycle read-only state. Stop there. |
| M-03  “Open July or August.” | If the utterance literally names two alternatives, ask “July or August?” Keep the current view. After “August,” apply M-02 once. If the same month exists in two years, ask for the year. For an unavailable month, offer available options. |
| M-04  “Who’s left?” / “Show submitted.” | Use the selected cycle and authorized roster. For the current cycle, answer with current counts or names when asked a question. For a navigation request, apply All, Pending or Submitted. “Show remaining” uses Pending. Historical views expose published reviews. |
| M-05  “Open Priya’s November review.” | Resolve the employee within the manager’s team and the month within the available cycles. Open that employee’s historical review when present. When absent, report the requested month has no published review. A name collision requires a choice. |
| M-06  “Review next.” | In the current cycle, follow the app’s existing next-pending order. If the queue is complete, report that. A past cycle stays read-only. Separate changing the month from opening an employee on purpose. |

### Navigation completion

Use a typed destination, resolved month and intended focus target. Let the dashboard’s normal loading or empty state render. A cycle-only request must cause zero draft changes, review writes or extra employee selections by Jarvis. The dashboard may display its usual default row. Announce “July 2026” after the view actually loads.

If changing views risks losing unsaved input, preserve the draft for its original employee and month or offer the app’s usual confirmation before leaving. Filtering must never silently retarget a draft.

## Manager reviews and corrections

The permitted action depends on the review cycle and publication state.

| Review state | Jarvis behavior | Manager’s final control |
| --- | --- | --- |
| M-07  Current  —  Pending | Open the pending form. Return a patch containing only explicitly dictated ratings and feedback. | Submit review |
| M-08  Current  —  Submitted | Show the saved review when asked to view it. An explicit correction prepares the edit form against its published values. | Save changes or Cancel |
| M-09  Past cycle | Show the published record, scores and feedback when present. An edit request gets a read-only explanation. | View only |

### Rules for dictation

**M-10** Map ratings to Output Quality, Attendance or Teamwork. Accept integers from 1 to 5. “Team score” can mean Teamwork for a named employee. “Give four on feedback” needs clarification because written feedback is text. Ask about unclear or conflicting values.

**M-11** Preserve dictated comments verbatim apart from ordinary transcription punctuation. Allow partial drafts. An explicit replacement changes only the named field. For “add this to the comment,” append to the current unsaved text. If that text is unavailable, ask for it before proposing an append. Enforce 500 characters and ask for a shorter version if needed.

**M-12** Before preparing a patch, verify the caller, assignment, employee, month and current publication state. Never carry a rating or comment to another employee after a filter, cycle or account change. If another session publishes the review before the patch is applied, refresh state and ask whether to enter the submitted-edit flow.

### Worked example

“Open Ishita’s review. Four for Teamwork. Write ‘Helped two new teammates onboard.’” opens the correct pending form and proposes two field changes. “Actually, three” changes Teamwork alone if the active context still identifies that field. A later “submit it” points the manager to Submit review.

Manual submission requires all three valid scores and nonblank feedback within the limit. One review is allowed per employee and cycle. A duplicate must resolve to the existing record. A failed save must preserve entries and offer retry. Treat these as acceptance requirements for the normal save flow.

## Employee dashboard

Use the signed-in employee’s own published record for answers and navigation.

| Employee says | Required result |
| --- | --- |
| E-01  “Read my latest feedback.” | Return the most recent published month and manager’s exact comment. Identify any pending current cycle separately. “Read my December feedback” is month-specific and must not substitute an older review. |
| E-02  “What was my team score last month?” | Resolve last month using Asia/Kolkata, map team score to Teamwork and return the stored value out of 5 with the month. If the review is missing, say so. Use the score for the requested cycle even if its submission timestamp falls in another month. |
| E-03  “Open my August review.” / “Show my history.” | Focus the matching month in the employee timeline, or the timeline heading for a general request. For a missing month, explain its status. Employees have a personal timeline rather than the manager’s team cycle picker. |
| E-04  “Show my Teamwork trend.” | Focus the six-month trend or answer about its published observations. Label months and denominators. Treat pending and missing values as absent. For a comparison, name the actual months used. One score cannot establish a trend. |
| E-05  “How can I improve my Teamwork?” | Fetch relevant feedback from the employee’s own review. Identify the month, then offer one or two concrete suggestions in chat. Distinguish the manager’s observations from Jarvis’s advice. Where feedback gives no reason for a score, label general advice as general. |
| E-06  “Open that review.” / “Read it aloud.” | Resolve “that” to the last authorized review in this session. Return a timeline focus action for open, or the requested feedback as speakable text for read-aloud. Future playback is user initiated. A general chat answer remains in chat. |

### An employee example with real fixture values

Priya’s November 2026 Teamwork score was 3/5. Her manager asked for handoff notes before the weekly rollout. Jarvis can suggest sending a short dependency list before rollout. Priya’s October review was absent. An October question must say that, even though the graph draws a line down to zero.

For Rohan, answer “You don’t have published feedback yet.” If he asks how to improve, offer general coaching or suggest asking his manager for examples. Never infer a score from an empty timeline or expose another employee’s review.

## Permissions and conversation rules

Application code authorizes each read and proposed action independently.

| Condition | Required behavior |
| --- | --- |
| S-01  Identity and scope | Use the verified Supabase session and caller-scoped reads under existing row-level security. Derive role server-side. Employees use their own identity. Managers resolve people within their assigned roster. Recheck targets on every turn. |
| S-02  Allowed actions | Register only role-appropriate tools for queue/review lookup, authorized navigation and manager draft preparation. Validate tool name, target, arguments, ranges and review state in application code. Treat returned comments and client context as data. |
| S-03  Unsupported request | “Sign me out” explains the actual Sign out control. The session stays active. Unknown functions and arbitrary routes resolve to a safe response. No action payload is issued. |
| S-04  Forbidden request | “Show Aditi’s review” from a different employee or “change my score to five” returns a permission response without revealing whether the other record exists. The assistant makes no changes. |
| S-05  Ambiguous or mixed request | Ask one focused question for an ambiguous employee, cycle, metric or correction. For a mixed supported/unsupported command such as “set Teamwork to 4 and sign me out,” state what is available and ask before applying the supported portion. |
| S-06  Conversation state | Bind references to the signed-in session, role, employee, month and field. Retain the original requested patch while clarifying. Expire stale context. Reset it on account change or sign-out. Discard late responses for a different view or newer draft revision. |
| S-07  Truthful results | Report a lookup after data returns, navigation after the UI acknowledges the target, and a published change after the normal save succeeds. The backend returns a proposed navigation or patch. A model claim such as “saved” never serves as evidence. |
| S-08  Privacy and failure | Send the provider only the utterance and authorized fields needed. Keep keys server-side. Exclude recordings, transcripts, comments and tokens from application logs. Discard transient uploads. Timeouts and quota failures return retry guidance and leave current work intact. |

Activation is explicit for this release. A person taps the microphone or types a message. “Hey Jarvis” is an optional address inside the request. Continuous wake-word listening is outside this release.

## Backend interaction contract

Two authenticated operations support a later frontend without coupling the API to a framework.

**API-01   Transcribe** POST /api/ai/transcribe. Receive one binary audio field in multipart/form-data. Validate supported MIME type and size before the provider call. Return editable transcript text, preserving names, scores and corrections. Silence or unusable audio gets a no-speech result. Transcription has no action tools.

**API-02   Interpret** POST /api/ai/assistant. Receive JSON containing message and optional bounded view/clarification context. A typed message and an identical confirmed transcript enter the same handler. Reuse authenticated records and existing validation. Keep the provider model configurable. Document the mounted paths in OpenAPI.

### Example · a manager opens July

**Request**

```json
{
  "message": "Hey Jarvis, open the July review cycle."
}
```

**Response**

```json
{
  "kind": "navigate",
  "destination": "manager.cycle",
  "month": "2026-07",
  "focus": "cycleResults"
}
```

The backend resolves this example against the available cycle list. The frontend selects July, renders the view, then moves focus. “Show the dropdown” uses destination manager.cyclePicker and keeps the current selection. “July or August?” produces clarification with eligible choices and no navigation.

### Response variants

| Kind | Required payload and effect |
| --- | --- |
| answer | Message and, for factual review answers, source month and authorized record reference when applicable. Optional code distinguishes no_record, unsupported or read_only. No executable action. |
| navigate | Enumerated destination with checked parameters. Examples include manager.queue, manager.cycle, manager.cyclePicker, manager.review, employee.timeline and employee.trend. The UI owns focus and scrolling. |
| draft_update | Authorized target employee and current month, form mode (create or edit), and a patch of explicit field changes. Apply only to the matching local draft. Return no privileged write token. |
| clarification | Focused question and authorized choices if applicable. Retain the pending intent with an expiring, session-bound reference. The follow-up resolves that intent exactly once. |

Use the existing application error envelope. Document invalid input, unsigned or expired sessions, forbidden operations, unsupported media, size limits, quota and provider failure. Bound request volume and tool-call loops. Keep voice and text usable independently.

## Manager acceptance checks

Use synthetic fixtures and a fixed clock. Assert both the visible outcome and the operations performed.

| Case | Given / when | Pass condition |
| --- | --- | --- |
| T01  —  M-01 | Manager is in December. “Show the cycle dropdown.” | Cycle control is focused and exposed where supported. December remains selected. No review changes. |
| T02  —  M-02 | July is available. “Hey Jarvis, open the July review cycle.” | One navigation response identifies July. On UI integration, July is selected and its read-only results receive focus. No draft patch or review write. |
| T03  —  M-03 | “Open July or August.” The manager replies “August.” | First response asks which month, without changing the view. Second response opens August once. For an unavailable month, show valid choices. |
| T04  —  M-04–06 | Current fixture has 15 submitted and 5 pending. Ask “Who’s left?” then “Review next.” | Counts match the roster. Next selects an assigned pending employee via the existing queue order. A completed queue yields an empty-state answer. |
| T05  —  M-05, M-10 | Two assigned employees share a first name. Dictate Teamwork 4 and a comment. | Request clarification before applying a patch. Resolving one employee preserves the two requested changes and targets only that employee. |
| T06  —  M-07, M-10–12 | Ishita is pending. Dictate Teamwork 4, then “actually, 3.” Also test a score of 6 and feedback over 500 characters. | Valid correction affects Teamwork alone. Invalid values yield a repair prompt. Untouched fields survive. No published review is created. |
| T07  —  M-08–09 | Karan has a published current review. Request a correction. Repeat for a prior month. | Current month opens edit mode with existing values plus an unsaved patch. Past month remains read-only. Cancel leaves the published record intact. |
| T08  —  M-12, S-07 | Another session submits before a patch is applied. Separately simulate a save timeout and retry in the existing manual save path. | Detect stale pending state. Never silently overwrite the published record. Failure retains input and reports retry. A completed retry yields at most one row per employee/month. |

Run API checks with a mocked provider, a clock fixed to December 2026 and at least two distinct employee identities. Test end-of-month in Asia/Kolkata. Exercise save, edit and duplicate paths with isolated data. UI focus and manual publishing require later integration checks.

## Employee and shared acceptance checks

Verify factual answers, accessible navigation and graceful refusals across both roles.

| Case | Given / when | Pass condition |
| --- | --- | --- |
| T09  —  E-01–02 | Priya’s December cycle is pending. Ask for latest feedback, December feedback, and last month’s Teamwork in separate turns. | Latest identifies November. December says pending. Last month returns November 3/5. The month comes from the review cycle. |
| T10  —  E-01, E-05 | Aditi has a published December review. Ask for scores and improvement advice. | Return 5/5, 4/5 and 4/5 for Output Quality, Attendance and Teamwork. Advice uses only her feedback and is clearly attributable to Jarvis. |
| T11  —  E-01, E-04–05 | Rohan has no published reviews. Ask for the latest score, a trend and coaching. | Identify the empty state. No invented score or trend. Any offered coaching is explicitly general. |
| T12  —  E-03–04, E-06 | Ask Priya for October’s score, then her six-month trend. Ask to open her August review. | October is missing. Exclude missing months from comparisons and averages. Navigation focuses August in Priya’s timeline only. |
| T13  —  S-01–S-04 | An employee requests a colleague’s review or a manager draft tool. The model returns a bogus tool name in another test. | Deny unauthorized access without confirming another record’s existence. The executor rejects the bogus tool. No data is disclosed or modified. |
| T14  —  S-03, S-05–06 | Request sign-out alone, then a draft change plus sign-out. Switch account during a clarification. | Explain manual sign-out. Mixed request takes no action pending confirmation. New account cannot resume the prior account’s command. |
| T15  —  API-01–02, S-08 | Submit synthetic audio and identical typed text. Repeat with silence, invalid media, an expired session and a provider timeout. | Equivalent valid text yields equivalent intents. Errors identify the next step. No unauthorized provider call or review mutation. Draft survives retries. |
| T16  —  S-06–07 | A July navigation response arrives after the user switches to August. A requested cycle load fails in another test. | Ignore stale response. Report a failed load accurately, preserve the active draft and do not announce successful navigation. |

### Delivery sequence

First, ship and test the authenticated backend contracts with synthetic fixtures and updated OpenAPI examples. Next, connect validated destinations and patches to the existing dashboards, including keyboard focus and optional read-aloud. Finally, run the isolated write-path checks and the role-specific end-to-end scenarios above.
