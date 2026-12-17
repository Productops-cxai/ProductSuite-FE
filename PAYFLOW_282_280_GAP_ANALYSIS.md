# PAYFLOW-282 and PAYFLOW-280 gap analysis

Sources compared before implementation:

- Jira screenshots for PAYFLOW-282 (Collection Agent Role & Access Management) and PAYFLOW-280 (Customer Replies). The PAYFLOW-280 screenshot text is not fully readable; functional requirements are taken from the backend handoff `docs/CUSTOMER_REPLIES.md` (sections B1–B12), which maps each acceptance criterion to an API, and from the Lovable source.
- Lovable frontend: `account-payflow-ai-main` (communications inbox, reply workspace, roles, client inbound settings).
- Current backend: `ProductSuite-BE-main` (`reply_routes.py`, `reply_schemas.py`, `payflow_permissions.py`, `docs/CUSTOMER_REPLIES.md`).
- Existing ProductSuite frontend (React 18, Vite, React Router 6, Tailwind 4, `api/payflow.ts`, PayFlow access context).

No critical business conflict blocks implementation. Prototype-only Lovable controls (demo role switcher, demo conversation scenarios, reply-domain “Demo outcome”) are not implemented, because they invent events the backend does not accept.

---

## PAYFLOW-282 — Collection Agent Role & Access Management

### What the story requires

| ID | Requirement | Source |
|---|---|---|
| FR-01 | Built-in Collection Agent role in the existing user and role screens | Jira FR-01, BE seeder `collection_agent` |
| FR-02 | Operations Admin assigns the agent to one or more clients through the existing assignment mechanism | Jira FR-02, BE `supervisor_user_ids` |
| FR-03 | Agent permissions: view accounts, communications, replies, history; AI draft and intent codes exist but do nothing yet; send, hold, resume, close | Jira FR-03, `REPLY_PERMISSION_NAMES` |
| FR-04 | Agents must not receive configuration, governance, user, workflow-edit, or audit-trail access. Extra permissions are refused | Jira FR-04, `COLLECTION_AGENT_ALLOWED` |
| FR-05 | Shared inbox: every agent and supervisor on the client or portfolio sees the same conversations | Jira FR-05, conversation APIs |
| FR-06 | Supervisors keep their existing permissions, including the audit trail | Jira FR-06 |
| FR-07 | Existing role switcher extended only as a real role, not a demo switcher | Jira FR-07, BE B11 |
| AC 1–8, 10 | Role appears in the roles list, permissions are editable within the allow-list, menus follow permissions, client assignment includes role fields, portfolio restriction is an Operations Admin action | BE B9 |

### Gaps

| Feature | Requirement | Source | Current implementation | Missing or conflicting | Proposed resolution | Impacted files | Backend change |
|---|---|---|---|---|---|---|---|
| Collection Agent role | Role is listed and editable inside Users & Permissions | Jira FR-01, BE seeder | Roles already load from `GET /payflow/roles` and save with `POST /payflow/roles/{id}/update` | The picker offers every permission. Saving a forbidden one returns 400 | Keep the existing roles screen. When `code === "collection_agent"`, disable permissions outside `COLLECTION_AGENT_ALLOWED` and omit them from the save | `UsersPage.tsx`, `PermissionPicker.tsx`, `src/lib/collection-agent.ts` | No |
| Client assignment | Assign agents where supervisors are assigned | Jira FR-02, BE B9 | Client configuration already assigns every `client_scoped` user via `supervisor_user_ids` | Copy still says “supervisor” only | Keep the same control. Clarify that Collection Agents use it. The API already returns `role_name` | `client-config-sections.tsx` | No |
| Portfolio limit | Operations Admin can restrict a client-scoped user to portfolios | BE B9 | No UI. APIs exist: `GET/POST /payflow/users/{id}/portfolio-access` | Missing screen | Add a panel on the user detail page for Operations Admin | `UserDetailPage.tsx`, `PortfolioAccessPanel.tsx`, `api/replies.ts` | No |
| Navigation | Menus follow permissions | Jira FR-04, existing access context | Menus come from `GET /payflow/menus`. Route guards use permission codes | Customer Replies route is not registered, so a direct URL cannot be gated yet | Register the route and require `view_customer_replies`. Do not hard-code a role name for access | `App.tsx`, `PayFlowAccessContext.tsx` | No |
| Demo role switcher | Lovable header switches the signed-in persona | Lovable `app-shell.tsx` | Real session and role from the API | Conflict: a client-side switch would bypass authorization | Do not build it. Access stays on the authenticated session | None | No |
| AI permissions | `generate_ai_drafts` and `correct_customer_intent` may be granted | BE B1 | Not present | Backend explicitly does nothing with them yet | Show the permissions on the role. Do not pretend the AI actions work | Roles picker; reply workspace disables the buttons | No |

---

## PAYFLOW-280 — Customer Replies, Conversation Management & Automated Acknowledgment

### What the story requires

| Area | Requirement | Source |
|---|---|---|
| Inbox | Customer Replies tab on Communications, counters, filters, shared list, unread, acknowledgment, channel | BE B2, Lovable `customer-replies-panel.tsx`, screenshots |
| Conversation | Trail, composer, close/reopen, account panel, workflow hold, audit for supervisors | BE B3–B6, Lovable `reply-workspace.tsx`, screenshot |
| Unmatched | List, review, link to an account | BE B4 |
| Acknowledgment | Client setting (off until saved, 1–1440 minutes, template). Backend sends it. UI only displays status | BE B8, Lovable inbound card |
| Reply domain | First Party card only. No demo outcome list | BE B8 |
| Case | `customer_replies` and `workflow_hold` on the account | BE B7 |
| Bell | `customer_reply` payload, read vs resolved, link `/payflow/comms/replies/:id` | BE B10 |
| Refresh | Visible inbox, conversation, and bell refresh about every 20 seconds | BE B1 |
| AI | Draft and intent buttons hidden or disabled until the AI service exists | BE B11 |
| Demo scenarios | Lovable injects fake replies | Lovable only | Not a product requirement |

### Gaps

| Feature | Requirement | Source | Current implementation | Missing or conflicting | Proposed resolution | Impacted files | Backend change |
|---|---|---|---|---|---|---|---|
| Customer Replies tab | Tab, KPIs, filters, table | Jira / BE B2 / screenshots | Communications has Communications and Unsubscribers only | Entire inbox missing | Add the tab when `view_customer_replies` is held. Data from `GET /payflow/conversations` and `/summary` | `CommsPage.tsx`, `CustomerRepliesPanel.tsx` | No |
| Conversation page | Route before the communication id route | BE B10 | `comms/:communicationId` only | Missing page | Add `/payflow/comms/replies/:conversationId` | `App.tsx`, `ConversationPage.tsx`, `ReplyWorkspace.tsx` | No |
| Send, draft, files | Real send with version and idempotency key | BE B5 | None | Missing | Composer calls draft, attachment, and reply endpoints. One in-flight send. New idempotency key per press; reuse only if the network drops | `ReplyWorkspace.tsx`, `api/replies.ts` | No |
| Acknowledgment timer | Backend sends the message. UI shows countdown | BE B1, B8 | None | Lovable sends the acknowledgment in the browser | Display `acknowledgment` from the API. Do not send it from the browser | Reply UI, client settings card | No |
| Client acknowledgment | Save `inbound_reply_settings` | BE B8 | Client update already accepts unknown future fields only if the payload includes them | Settings UI missing. Branding is locked after activation, but this setting must stay editable | Self-saving card beside email configuration. `POST /payflow/clients/{id}/update` with only `inbound_reply_settings` | `BrandingSection`, `InboundReplySettingsCard.tsx` | No |
| Reply domain | First Party setup and test | BE B8 | None | Missing. Lovable demo outcome list has no API | Card calls the three reply-domain endpoints. Hide for Third Party. Omit the demo list | `ReplyDomainCard.tsx` | No |
| Unmatched link | Review and associate | BE B4 | None | Missing | Unmatched list plus link dialog using candidates and `POST .../associate` | `CustomerRepliesPanel.tsx` | No |
| Hold / resume | Reasons and remarks on the conversation and the case | BE B6, B7 | Workflow engine has no agent hold control | Missing | `WorkflowHoldCard` calls the account hold and resume endpoints | `WorkflowHoldCard.tsx`, `CaseDetailPage.tsx` | No |
| Case summary | Show replies when the field is present; hide when it is null | BE B7 | Case page has no replies panel | Missing | Read `customer_replies` and `workflow_hold` from the account payload | `CaseDetailPage.tsx`, `types` | No |
| Notifications | Rich customer-reply rows; reading does not resolve | BE B10 | Bell lists notifications and marks read. It does not render `customer_reply` | Missing fields and 60s poll | Render reply kind, acknowledgment, and resolved-by. Poll every 20s when the user can view replies. Keep existing adaptive notifications | `PayFlowLayout.tsx`, `types` | No |
| AI suggest / intent | Lovable composer generates text locally | Lovable vs BE B11 | N/A | Conflict | Disable the controls and say AI replies are not available. Do not call a missing endpoint | `ReplyWorkspace.tsx` | No |
| Demo scenarios | Header menu fabricates replies | Lovable screenshot | N/A | Would simulate success | Omit | None | No |
| SMS replies | “SMS · Coming Soon” pill | Screenshot, BE B11 | N/A | Channel is email only | Show the pill. Do not send SMS | Inbox and composer | No |
| Structured errors | `detail.code` and `detail.errors` | BE B1 | `ApiError` keeps `message` and `code` only | Field errors for send would be flattened | Keep `errors` on `ApiError` | `api/client.ts` | No |

### Conflicts recorded, not silently chosen

1. Lovable runs acknowledgment, matching, and notifications in the browser. The backend owns all three. The UI refreshes and displays server state.
2. Lovable’s demo role switcher and demo scenarios are prototype tools. They are not part of the authenticated product.
3. `generate_ai_drafts` and `correct_customer_intent` are permission codes only. The conversation `intent` field is null until a later AI release.
4. Reply-domain “Demo outcome” exists only in Lovable and is excluded by the backend guide.
5. Branding edits are draft-only in this app. Acknowledgment and reply-domain setup must work after activation, so those two cards save through their own endpoints instead of the branding Save button.

### Reuse

- Communications page, `TabBar`, `DataTable`, `KpiCard`, `StatusPill`, `Modal`, `Pagination`.
- Users, roles, and `PermissionPicker`.
- Client assignment (`supervisor_user_ids`) and `updatePayflowClient`.
- Notification bell and `markPayflowNotificationRead`.
- `usePayFlowAccess` / `allowed_actions` for buttons. Frontend hiding is not treated as authorization.
