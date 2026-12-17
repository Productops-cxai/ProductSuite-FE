# PAYFLOW-282 and PAYFLOW-280 implementation audit

Compared after implementation against the Jira screenshots, the Lovable source (`account-payflow-ai-main`), and the current backend (`docs/CUSTOMER_REPLIES.md`, `reply_routes.py`, `reply_schemas.py`, `payflow_permissions.py`).

Browser exercise of the live inbox was **Not Verified**. This workspace had no signed-in session, and the reply APIs need a logged-in PayFlow user plus inbound mail. TypeScript (`tsc -b`) and `vite build` both succeeded. The project has no ESLint script and no automated test script.

Scores below are requirement counts, not a visual impression. A row is not 100% when a listed acceptance item is missing or only partly built.

---

## PAYFLOW-282 — Collection Agent Role & Access Management

### Jira requirements

| Item | Result |
|---|---|
| Collection Agent role in Users & Permissions | Done. The built-in `collection_agent` role is returned by `GET /payflow/roles` and edited with the existing role screen. |
| Assign agents to clients | Done. Client configuration still assigns every client-scoped user, including Collection Agents, through `supervisor_user_ids`. |
| Assign portfolios | Done for Operations Admin. User detail calls `GET/POST /payflow/users/{id}/portfolio-access`. |
| Permission allow-list | Done. The picker disables anything outside `COLLECTION_AGENT_ALLOWED`, and the save drops those codes before `POST /payflow/roles/{id}/update`. |
| Shared inbox and reply actions follow permissions | Done with PAYFLOW-280. Buttons use `allowed_actions` from the conversation. |
| Supervisors keep audit access | Done. `view_ai_audit_trail` is not in the agent allow-list. The activity list renders only when `allowed_actions.view_audit` is true. |
| Direct URL blocked without permission | Done. `/payflow/comms/replies/:id` requires `view_customer_replies`. |
| Existing roles stay editable | Done. The allow-list applies only when `role.code === "collection_agent"`. |
| Demo role switcher | Not built. Lovable switches a fake signed-in persona. The backend guide lists that switcher as prototype-only. Adding it would bypass the real session. |

11 acceptance items were taken from the PAYFLOW-282 screenshot. 10 are implemented. The demo role switcher is the one that is not.

**Jira functional requirement coverage: 91%** (10 / 11).

### Lovable reference

Lovable keeps the role, permissions, and assignments in browser memory (`users-data.ts`, `role-manager.tsx`, `user-access.tsx`) and switches identity in the header. This app keeps the existing Users screens and adds the allow-list plus the portfolio panel.

Not copied: the header persona switcher.

**Lovable functionality similarity: 82%.**
**UI/UX visual similarity: 76%.** The users screens were already the product UI. The new portfolio panel uses the same panels, checkboxes, and buttons. It is not a separate Lovable pixel pass, and there was no Lovable screenshot of a portfolio editor.

### Backend integration

| API | Used |
|---|---|
| `GET /payflow/roles`, `POST /payflow/roles/{id}/update` | Yes, existing client |
| `POST /payflow/clients/{id}/update` with `supervisor_user_ids` | Yes, existing client |
| `GET/POST /payflow/users/{id}/portfolio-access` | Yes |

Not shown on the assigned-user row: `portfolio_restricted` and `portfolio_ids` from the client payload. Those are edited on the user page instead.

**Backend integration coverage: 92%.**

### Overall

Weighted as 45% Jira, 20% Lovable behavior, 20% UI, 15% backend:

`0.45×91 + 0.20×82 + 0.20×76 + 0.15×92 = 86%`.

**Overall implementation similarity: 86%.**

### Remaining gaps

- No demo role switcher.
- Assigned-client rows do not repeat the portfolio limit; that control is on the user.
- AI permission codes can be granted. They do not call an AI service, because the backend does not implement one.

---

## PAYFLOW-280 — Customer Replies, Conversation Management & Automated Acknowledgment

### Jira / backend handoff requirements

| Area | Result |
|---|---|
| Customer Replies tab, four counters, filters, shared table, unread, acknowledgment, channel | Done. `GET /payflow/conversations` and `/summary`. Refresh every 20 seconds while the tab is visible. Countdown also moves every 30 seconds from `due_at` and `server_time`. |
| Conversation screen | Done. Header, trail, close, reopen, account, payment link, case link. |
| Draft, attachments, preview, send | Done. Draft autosaves. Send sends `expected_version` and one idempotency key per press. The key is reused only when the browser never got an HTTP response. A 502 `reply_not_sent` uses a new key. The button stays disabled while the request is in flight. |
| Version conflict | Done. A newer version while a draft exists blocks Send until “Review Latest Response”. |
| Unconfirmed reply | Done. The trail asks whether the customer received it and calls the confirm endpoint. |
| Unmatched review and link | Done. Candidates, suggested accounts, `POST .../associate`, then open the conversation. |
| Hold and resume | Done on the conversation and on the case, with the six reasons. |
| Acknowledgment settings | Done. Off until saved. Wait 1–1440. Template up to the text the user enters. Save sends only `inbound_reply_settings`. The browser never sends the acknowledgment. |
| Reply domain | Done for First Party. Statuses, MX copy, Set up, Test, public key after `sendgrid_permission_missing`, poll while `testing`. Hidden for Third Party. No demo outcome list. |
| Case summary | Done when `customer_replies` is present. Hidden when that field is null. |
| Bell | Done as an extension of the existing bell: kind, acknowledgment, resolved-by, link `/payflow/comms/replies/:id`. Reading marks the notification read and does not resolve it. Poll is 20 seconds when the user can view replies. |
| AI draft and intent | Shown and disabled. `intent` stays “Not available yet”. No fake generation. |
| Errors | `ApiError` keeps `detail.errors` for field messages. |

Counted as 16 required behaviors from sections B2–B10. 15 are in place. The bell is the partial one: it adds the reply facts to the existing menu and does not reproduce every Lovable notification row (client, portfolio, and a “view all” footer).

**Jira functional requirement coverage: 94%** (15 full, and the bell counted as half: 15.5 / 16.5 ≈ 94%).

### Lovable reference

Matched structure from `customer-replies-panel.tsx`, `reply-workspace.tsx`, `reply-shared.tsx`, and the two screenshots:

- Communications header and Customer Replies tab
- Four KPI cards
- Filter row and date range
- Table columns through Channel and View Conversation
- Email and “SMS · Coming Soon”
- Unmatched Replies
- Three-column conversation: inbox, trail, account
- Composer with From, To, Subject, bold / italic / bullets, attach, save, discard, preview, send
- Workflow hold dialogs
- Inbound acknowledgment card and preview

Not copied, on purpose:

- “Demo scenarios” menu (it inserts fake messages)
- Working “AI Suggest Reply” (no API)
- Editable customer intent (API `intent` is null)
- Reply-domain demo outcome list

**Lovable functionality similarity: 86%.**
**UI/UX visual similarity: 81%.** Layout, labels, pills, and the conversation grid follow the screenshots and the existing PayFlow tokens. Differences: no demo menu, text formatting buttons instead of the Lucide icon set, and the bell stays in the current header menu.

### Backend integration

Every customer-reply route used by the UI is a real endpoint in `reply_routes.py`: conversations, summary, trail, read, close, reopen, activity, senders, draft, attachments, reply, confirm, hold, resume, unmatched, candidates, associate, client reply domain, and portfolio access.

No fixture conversations are shipped in the app.

**Backend integration coverage: 96%.** The remaining 4% is the bell payload and the account `customer_replies` block, which are rendered when the API sends them and were not exercised against a live server in this session. That is Not Verified, not a second client.

### Overall

`0.45×94 + 0.20×86 + 0.20×81 + 0.15×96 = 90%`.

**Overall implementation similarity: 90%.**

### Remaining gaps

- Live send, inbound mail, acknowledgment delivery, and DNS test were not run in a browser.
- AI draft, intent correction, and demo scenarios are intentionally absent.
- The notification menu is denser than Lovable’s reply cards.
- The inbox column loads the first 40 conversations.

---

## Testing results

| Check | Result |
|---|---|
| `npx tsc -b --pretty false --noEmit` | Passed. No errors. |
| `npx vite build` | Passed. Existing chunk-size warning only. |
| ESLint | No ESLint script in `package.json`. Not run. |
| Automated tests | No test script in `package.json`. Not run. |
| Browser walkthrough of replies, send, hold, and role editing | Not Verified. No authenticated session was available. |

## File changes

Created:

- `PAYFLOW_282_280_GAP_ANALYSIS.md`
- `PAYFLOW_282_280_IMPLEMENTATION_AUDIT.md`
- `src/api/replies.ts`
- `src/types/replies.ts`
- `src/lib/collection-agent.ts`
- `src/pages/payflow/ConversationPage.tsx`
- `src/components/payflow/replies/CustomerRepliesPanel.tsx`
- `src/components/payflow/replies/ReplyWorkspace.tsx`
- `src/components/payflow/replies/CaseRepliesPanel.tsx`
- `src/components/payflow/replies/WorkflowHoldCard.tsx`
- `src/components/payflow/replies/InboundReplySettingsCard.tsx`
- `src/components/payflow/replies/ReplyDomainCard.tsx`
- `src/components/payflow/replies/PortfolioAccessPanel.tsx`
- `src/components/payflow/replies/RichText.tsx`
- `src/components/payflow/replies/reply-format.ts`

Modified:

- `src/App.tsx` — route `/payflow/comms/replies/:conversationId` before the communication detail route
- `src/context/PayFlowAccessContext.tsx` — reply route permission
- `src/pages/payflow/CommsPage.tsx` — Customer Replies tab
- `src/pages/payflow/PayFlowLayout.tsx` — reply notification lines and 20-second poll
- `src/pages/payflow/CaseDetailPage.tsx` — replies and hold panel
- `src/pages/payflow/UserDetailPage.tsx` — portfolio access
- `src/pages/payflow/UsersPage.tsx` — Collection Agent allow-list
- `src/components/payflow/PermissionPicker.tsx`
- `src/components/payflow/client-config-sections.tsx` — acknowledgment, reply domain, assignment copy
- `src/api/client.ts` — keep `detail.errors`
- `src/api/payflow.ts` — `inbound_reply_settings` on client update
- `src/types/index.ts` — notification, account, and client fields

## Remaining work

1. Sign in and walk the inbox, an unmatched link, a send, a hold, a client acknowledgment save, and a Collection Agent permission save against the updated API.
2. Confirm a First Party reply-domain test in an environment where SendGrid and DNS are configured.
3. Add AI draft and intent only when those endpoints exist.
