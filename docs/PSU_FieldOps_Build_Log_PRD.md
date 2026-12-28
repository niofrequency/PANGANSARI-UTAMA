# PSU FieldOps — Build Log & Current-State PRD

**Product:** PSU FieldOps (PT Pangansari Utama) — field operations app for checklists, sign-offs, issue reports, chat and staff management across PSU's work locations.
**Repo:** `niofrequency/PANGANSARI-UTAMA` · **Live:** https://pangansari-utama.vercel.app · **Firebase project:** `pangansari-utama`
**Covers:** the work merged in PRs #79 – #97 (13 – 16 November 2026), plus the state of the system a follow-up session needs to know about.
**Workstreams so far:** features & roles (#79–#91), storage, monitoring & reporting (#93–#96, see §9.2a), chain of command for logs (#97, see §3.3), paper-form review with stamps and e-signatures (#99 – #100, see §3.4).
**Later workstreams:** work offline (#113, §9.2e), Sport & Recreation department / Camp Gym Inspection (#113–#116, §9.2f), import drag-and-drop and role updates (#115–#116, §3.2), error log review (§9.2g).
**Last updated:** 8 December 2026.

---

## 1. Stack at a glance

| Layer | What | Where |
|---|---|---|
| Web app | React 19 + Vite + Tailwind 4, PWA (service worker `public/sw.js`) | `src/`, deployed by **Vercel** from `main` |
| Auth | Firebase Auth (email/password, Google, custom tokens for Staff ID) | `src/services/authService.ts` |
| Database | Cloud Firestore (default DB), **no persistent local cache** | `src/lib/firebase.ts`, `src/services/*Service.ts` |
| Photos | **Firebase Storage** (new uploads since #93, 1024 px WebP) · Cloudinary (photos uploaded before #93 keep working) | `storage.rules`, `src/services/cloudinaryPhotoService.ts` |
| Server | Cloud Functions, **Node.js 22**, `us-central1` | `functions/src/index.ts` |
| Push | Firebase Cloud Messaging (web push) | `src/lib/pushNotifications.ts`, `public/sw.js` |
| Offline | Dexie (IndexedDB) outbox for submissions | `src/lib/outboxDb.ts` |
| CI | GitHub Actions deploys Functions + Firestore/Storage rules on push to `main` | `.github/workflows/deploy-functions.yml` |
| Demo mode | No Firebase env vars → everything in `localStorage` | `src/store/useAppStore.ts` |

State lives in one hook, `useAppStore` (`src/store/useAppStore.ts`): live Firestore subscriptions in Firebase mode, `localStorage` in demo mode.

---

## 2. Roles and locations (current model)

### 2.1 Roles (`UserRole`, `src/types.ts`)

| Level | Housekeeping | Food Safety | Portal |
|---|---|---|---|
| Admin | `ADMIN` (everything, every site) | | `Admin/AdminPortal.tsx` |
| General Manager | `GENERAL_MANAGER` (both departments, all sites) | | `Portals/ManagerPortal.tsx` |
| Manager | `HOUSEKEEPING_MANAGER` | `FOOD_SAFETY_MANAGER` | `Portals/ManagerPortal.tsx` |
| Supervisor | `HOUSEKEEPING_SUPERVISOR` | `FOOD_SAFETY_SUPERVISOR` | `Portals/SupervisorPortal.tsx` |
| **Leadhand** (new) | `HOUSEKEEPING_LEADHAND` | `FOOD_SAFETY_LEADHAND` | `SupervisorPortal` (Checked-by only; no Inspections / Actions / Warnings) |
| Frontline | `HOUSEKEEPER` (Room Cleaning), `HOUSEKEEPING_JANITOR` (Restroom), `HOUSEKEEPING_LAUNDRY` (Laundryshop) | `FOOD_SAFETY_TECHNICIAN` (kitchen staff) | Technician / Housekeeper / Janitor / LaundryStaff portals |

**Sport & Recreation** (third department, #113): `SPORT_ATTENDANT` (frontline, files the Camp Gym Inspection, `Portals/SportAttendantPortal.tsx`) and `SPORT_SUPERVISOR` (rank 3, checks it, `SupervisorPortal` with Inspections / Action items / Chat). No Leadhand or Manager tier; the GM sees Sport read-only. Gym Inspection chain: Checked → APPROVED. See §9.2f.

Sign-off chain per form: `SIGNOFF_CHAINS` in `src/data/opsLogsCatalog.ts` — frontline fills → Leadhand/Supervisor **Checked by** → Manager **Approved / Verified by**. Since #97 **every chain ends with a Manager step**:

| Form | Chain |
|---|---|
| Temperature Control (UF.10000), Dishwashing (UN.00.51), Restroom (UN.00.45) | Checked → **Approved** (Approved added in #97) |
| Cooking & Service, Hot Packed Meal, Laundryshop, Technician daily log, Room Cleaning | Checked → Approved |
| Mess Hall Hygiene | Checked → Approved → Verified |
| Thawing | Checked → Verified |
| Staff Ready (filed by a Supervisor) | Approved → Verified |
| Gemba Walk (filed by a Supervisor) | Approved |

Chain of command (rank) for returning and deleting logs: Admin 6 › General Manager 5 › Manager 4 › Supervisor 3 › Leadhand 2 › Frontline 1 (`src/lib/submissionAuthority.ts`, mirrored in `firestore.rules`).

### 2.2 Locations (`SITES`, `src/data/mockData.ts`)
- **51 real work locations** from the HR list (LOKASI KERJA), each with `area` (Townsite, 32, 38, 66, 68, 72, 74, PS, BC, KK, HL, LL, GRS, Hotel) and `kind` (kitchen, camp, laundry, cleaning, hotel, sport, warehouse, maintenance, library, office, other).
- Six pre-existing site ids were kept so old data stays attached (`site-townsite`, `site-campservices`, `site-lupalelah`, `site-melatibakery`, `site-melatimess`, `site-mawarmess`).
- **Legacy placeholders still present:** `site-1` "Main Site" and `site-spcs` "SPCS" — neither is a real location (see §8).
- Site pickers are grouped by area via `src/components/SiteOptions.tsx`.
- Site Access (`assignedSites`, `src/lib/siteScope.ts`): unset = own location only, `'ALL'`, or a list.

---

## 3. Features delivered (PR by PR)

| PR | Feature | Key files |
|---|---|---|
| #79 | **Mobile logout fix** (cached "profile missing" snapshot / transient listener error no longer signs people out; re-attach on tab resume; Staff-ID fallback sessions persisted). **Manager "Users" tab** (manage non-admin accounts). | `authService.ts` (`watchAuthAndProfile`), `useAppStore.ts`, `Admin/UserManagementPanel.tsx`, `firestore.rules` (`isManager`) |
| #80 | **Paper-replica print sheets** for every Ops Log form (PSU logo, document-control box, paper grid). Forms now also save raw readings in `meta` (`cookingRows`, `hotPackRows`, `thawRows`, `staffReadyRows`). **Functions → Node 22.** | `components/OpsLogs/print/*`, `paperShared.tsx` |
| #81–#82 | CI: `--force` for Artifact Registry cleanup policy; **rules deploy added to the workflow**. | `.github/workflows/deploy-functions.yml` |
| #83 | **Per-form "Print form" button** for every role (replaced the generic header Print). Sheet is portalled outside `#root` while printing. | `OpsLogs/print/PaperPrintButton.tsx` |
| #84 | **In-app chat** (role-scoped) + **Managers see wrench-icon issue reports**. | `Chat/ChatTab.tsx`, `lib/chatPolicy.ts`, `services/chatService.ts`, `firestore.rules` (`messages`) |
| #85 | Chat: **Admins talk to everyone**; **Technicians only with their location's Supervisor** (home-site match, both directions). | `chatPolicy.ts`, `firestore.rules` (`canChatUsers`, `chatTechSiteOk`) |
| #86 | **Push notifications** (FCM) + unread badges (tab icon, header icon, app icon). | `lib/pushNotifications.ts`, `public/sw.js`, function `notifyChatMessage`, `firestore.rules` (`pushTokens`) |
| #87 | Chat: **edit / delete for everyone / delete for me / clear chat**. | `ChatTab.tsx`, `chatService.ts`, `firestore.rules` |
| #88 | Chat: **15-minute edit window** (server-set `sentAt`). | `chatPolicy.ts`, `firestore.rules` |
| #89 | **51 locations as sites** + **Leadhand roles**. | `mockData.ts`, `SiteOptions.tsx`, `types.ts` |
| #90 | **Bulk staff import** from the HR employee list (Admin → Import). Staff ID + password login for imported accounts. | `Admin/ImportStaffPanel.tsx`, `lib/employeeImport.ts`, `lib/spreadsheetReader.ts`, function `bulkImportStaff`, `StaffIdGate.tsx` |
| #91 | **Personnel**: two-column cards, filter by location/role, sort, Staff ID search, "Show more" paging, **possible-duplicates** finder. | `Admin/UserManagementPanel.tsx` |
| #92 | This document. | `docs/PSU_FieldOps_Build_Log_PRD.md` |
| #93 | **Storage & speed**: submissions scoped to the last 60 days + PENDING + the user's sites ("Load older records" on demand); persistent Firestore cache (cleared on logout); daily/weekly Firestore backups; new photos to Firebase Storage at 1024 px WebP. Details §9.2a. | `services/submissionsService.ts`, `LoadOlderHistory.tsx`, `firestore.indexes.json`, `lib/firebase.ts` |
| #93 | **Missed-check alerts**: check schedules per site/asset (Admin/Manager → Checks); `checkMissedChecks` runs every 30 min, records misses and pushes alerts to the site's supervisors, leadhands and managers. Also fixed forms saving before-09:00 WIT entries on the previous day (UTC date bug). | `functions/src/missedChecks.ts`, `checkSchedules` / `missedChecks` |
| #93 | **Export to Excel/CSV** for any date range (Admin → Activity, Manager/Supervisor History): Submissions + Answers sheets. | `Export/ExportPanel.tsx`, `lib/xlsxWriter.ts` |
| #93 | **Automated security-rules tests** (`npm run test:rules`, Firestore emulator); run on PRs touching rules and before every rules deploy. | `tests/rules/firestore.rules.test.mjs`, `.github/workflows/rules-tests.yml` |
| #94 | **Monitoring**: app + server errors reported to `appErrors`; hourly `errorDigest` groups them, alerts Admins and deletes reports older than 30 days; Admin → Analytics "App health". **Trend analytics**: problem rate and missed checks by site and month (3/6/12 months). | `functions/src/monitoring.ts`, `lib/problemRate.ts` |
| #95 | Install banner hides itself after one minute. | `PWAInstallPrompt.tsx` |
| #96 | **Print form fills in what's been entered** on the audit forms too (Food Safety Inspection, Gemba Walk, Daily Food Handler); Room Cleaning sheet prints Y / T / blank correctly; the Technician log no longer prints "false". | `Inspections/*`, `OpsLogs/print/*` |
| #97 | **Chain of command for logs**: every chain ends with a Manager step; Supervisor and above can **Return for correction** (any status) and **delete** logs of people ranked below them; "Sent back — waiting for fix" list; filer can "Fixed — send back for review"; a log opens as a **full page** (not a popup) with Back / browser Back. See §3.3. | `OpsLogs/SubmissionDetailPage.tsx`, `lib/submissionAuthority.ts`, `OpsLogsTab.tsx`, `Admin/AdminPortal.tsx`, `firestore.rules` |
| #99 | **Review on the paper form**: the review page shows the filled-in PSU paper sheet (the Print layout) instead of answer cards, for every form, at every level. See §3.4. | `OpsLogs/SubmissionDetailPage.tsx` |
| #100 | **Stamps, e-signatures and a better viewer**: a rubber stamp (step, job title, name, date) on the sheet's signature line for every reviewer; optional e-signature when stamping; zoom / pinch / full-screen / rotate viewer for phone and desktop. See §3.4. | `OpsLogs/PaperViewer.tsx`, `OpsLogs/SignatureStampDialog.tsx`, `OpsLogs/print/*`, `store/useAppStore.ts` |

| #113 | **Work offline** (whole app cached after one online visit, no duplicate logs on reconnect — §9.2e); **Gemba Walk A-1** wording adds plastic curtains; **Sport & Recreation** department wired end-to-end (rules, notifications, portals, import — §9.2f). Supersedes #114. | `public/sw.js`, `vite.config.ts`, `data/gembaWalkData.ts`, `firestore.rules`, `functions/src/index.ts` |
| #115 | **Import: drag the employee list onto the box** (highlights while dragging). | `Admin/ImportStaffPanel.tsx` |
| #116 | **Import: update roles of people already in the app** — "Already in the app — role to update" card (old → new, one button; Admin accounts never changed). Used to move the 9 Sport Supervisors off the Housekeeping roles the first import gave them. | `lib/employeeImport.ts` (`roleUpdatesFor`), `Admin/ImportStaffPanel.tsx` |
| #117 | **Error log review** (§9.2g): reload into the new release instead of erroring on old code files; monthly export permission documented and the deploy step no longer stops before photo soft delete. | `lib/staleBuild.ts`, `lib/errorReporter.ts`, `deploy-functions.yml`, `docs/BACKUP_AND_RESTORE.md` |
| #118 | **Import: SITE ACCESS column.** An optional `SITE ACCESS` / `AKSES LOKASI` column (site names separated by commas, or `ALL`) sets Site Access for people already in the app, from a "Site access to update" card. The home site is always kept; unknown names are listed and ignored. Used to give the seven 68 Sport Supervisors BC and KK Sport & Rechall. | `lib/employeeImport.ts` (`parseAccess`, `accessUpdatesFor`), `ImportStaffPanel.tsx` |
| #119 | **Error log fix:** the #117 reload made a failed screen load resolve to nothing, so lazy screens crashed ("reading 'AdminPortal'") while the phone reloaded. Fixed, with an E2E test that reproduces it (§9.2g). | `lib/staleBuild.ts`, `lib/errorReporter.ts`, `tests/e2e/staleBuild.spec.ts` |

### 3.1 Chat rules (summary)
- Admin ↔ everyone. Manager ↔ Supervisor/Leadhand, Manager. Supervisor/Leadhand ↔ Manager, Supervisor/Leadhand, frontline. Frontline ↔ Supervisor/Leadhand only.
- Same department except GM/Admin. Food Safety Technicians only with a Supervisor/Leadhand whose **home site** is one of the Technician's sites.
- One Firestore doc per message; `participants: [from, to]`; recipient sets `read`; sender may edit within 15 min (server `sentAt`) or delete for everyone (text blanked); either side can hide (`hiddenFor`).

### 3.2 Bulk import (how it behaves)
- Accepts `.xlsx` / `.csv` (old `.xls` → "Save As .xlsx" message). Finds the `NO. ID / NAMA / LOKASI KERJA / JABATAN` table.
- Role = job title + location kind (`roleFor()` in `employeeImport.ts`). Unmapped jobs are skipped and listed.
- `bulkImportStaff` (admin only, ≤100 rows/call): synthetic email `<id>@staff.psu.local`, random 8-char password, writes `users/{email}` + `staffCodes/{ID}` **before** creating the Auth user, sets `requirePassword: true`. Existing IDs are skipped → re-runs are safe. Passwords returned once → CSV download.
- Result of the 5 Nov 2026 list: **1,589 rows → 1,381 imported, 208 skipped** (no matching role). Import was run successfully in production.
- **Sport & Recreation (Dec 2026):** Sport job titles now map (Sport Attendant I–III, Instruktur Gym, Sport Technician, Gym & Rechall Attendant → `SPORT_ATTENDANT`; Supervisor / Asst. Manager / L/H Instructor at a Sport & Rechall → `SPORT_SUPERVISOR`). **25 Sport Attendants imported** in production; the **9 Sport Supervisors** were already in the app from the first import (as Housekeeping Supervisor / Manager / Leadhand) and were **moved to Sport Supervisor** with the new role-update card (#116).
- The box accepts a dragged file (#115). Rows already in the app are never created twice; if their job title now maps to a different role, the preview offers **Update roles (N)** (#116).

### 3.3 Chain of command for logs (how it behaves, #97)
- **Who:** a Supervisor, Manager, General Manager or Admin, on a log filed by someone ranked **below** them, in their **own department** (Admin and GM: both) and within their site access. Peers and Leadhands can't. Enforced in `firestore.rules` (`outranksSubmitter()`); site access is checked in the app only.
- **Review:** the log opens as its own page showing everything the filer entered (readings, Pass/Fail, remarks, photos, who / where / when, sign-off progress, the "not fit to work" warning) plus **Print**. The next reviewer in the chain gets **Stamp** / **Reject**.
- **Return for correction:** works from any status, even APPROVED, and needs a note. Sets `status: REJECTED`, `rejectionReason`, `meta.returned = { name, role, at, note, fromStatus }` and clears every sign-off stamp except `draftedBy`, so after the fix the log climbs the **whole chain again**.
- **Resolve:** the filer sees the note (and the notification bell) and either uses **Edit & resubmit** (Restroom, Laundryshop and the frontline portals' own edit flows) or **"Fixed — send back for review"** with a note (`meta.fixNote`), which puts it back to PENDING at the first step. Once re-approved, the page shows "Was sent back by … — fixed" as a record.
- **Reject = sent back down the chain (#102):** the Stamp step's **Reject** now behaves exactly like Return for correction — records `meta.returned` (who, role, note), clears every stamp except `draftedBy`, so the fixed log climbs the whole chain again. Previously it only set `REJECTED` and left old stamps on.
- **Filer is told and taken to the fix (#102):** push notification "Fix needed: <form>" (function `notifySubmissionReturned`; tapping opens the log), a red **"Sent back to you — Fix now"** banner at the top of every portal, and the bell (now showing who sent it back). **Fix now** opens the log as a page with the note; **Edit & resubmit** hands it to the portal's own form (`lib/fixEditors.ts` — Housekeeper, Technician daily log, Janitor/Restroom, Laundry, Gemba Walk, Ops Logs Restroom/Laundry); other types use **Fixed — send back for review** with a note. Reviewers see "Waiting for <name> to fix it". When it's resent, the person who sent it back gets a "Fixed & resent" push and it's back in the queue marked "Was sent back by … — fixed".
- **Receiving logs up the chain (#107):** `reviewQueueFor(user, submissions)` in `lib/logLifecycle.ts` decides what is waiting for whom — Leadhands / Supervisors receive "Checked by", Managers / GM "Approved / Verified by", by department (GM: both) and site access. It drives:
  - a red **count badge on the Ops Logs tab** (Supervisor and Manager portals) and the **app-icon badge** (added to unread chat);
  - **"New today"** markers and an "N new today" count in the queue;
  - a **"Waiting for another reviewer"** list for logs at your level that someone else must stamp (your own log, or you stamped an earlier step) — before, these vanished from Ops Logs and only showed in History;
  - push notifications from the new **`notifyReviewers`** function (Firestore onWrite): when a log reaches a step (submitted, stamped up, or fixed and resubmitted), everyone who can stamp that step and covers the site gets "New log to check: …" / "Ready for your approval: …" (tap opens Ops Logs, `/?tab=opslogs`); one collapsing notification per site + department + step. Never the filer or someone who stamped another step.
  - Note: a Supervisor's own log needs another Leadhand / Supervisor at that site to check it.
  - **#108:** separation of duties narrowed to **the same level** — a Manager still can't both approve and verify one log, but someone who checked a log as Supervisor may approve it as Manager (and it counts in their badge / gets them the push). Applied in `stampProblem` and in `notifyReviewers`.
- **Operations dashboard (#110)** — `components/Dashboard/OpsDashboard.tsx` replaces the old AnalyticsDashboard for **Admin (Analytics tab, with its site / department filters), Manager / GM (Analytics, default tab) and Supervisor / Leadhand (new Dashboard tab)**, scoped to the viewer's department(s) and sites. Audit of the old one: "Success Rate" averaged a score most forms don't have (so ~0%); "Active Alerts" was the all-time count of disciplinary warnings; "Staff Active · Live" counted every active account company-wide; "Total Logs" had no period; the 7-day trend plotted days without logs as 0% with no axes; "By Site" listed every site as "Active"; and department managers saw the other department's logs. New screen:
  - Period: Today / 7 days / 30 days; KPIs with change vs the previous period — **Logs submitted**, **Problem rate** (lib/problemRate.ts), **Waiting for review** (+ how many over 24h), **Time to approval** (median submitted → final stamp), **Missed checks**, **Open issues** (+ overdue action items). Tapping a KPI opens the matching tab.
  - **Needs attention**: overdue reviews, logs waiting for *your* stamp, problems today, missed checks today, unacknowledged issues, overdue action items — each a button to the right tab (per role).
  - **Logs per day** (OK vs with a problem, stacked, real axes), **By form** (logs, problem rate, waiting) and **By site** (worst first: overdue reviews, missed checks, problem rate; plus "N sites with no logs" for the period).
  - The monthly Trends panel stays below it.
- **Whole-app pass (#109)** — same standard as the log system, for every other area:
  - **Rules:** warnings only by an active Supervisor+; action items created only by an active Supervisor+ in that department; reported issues acknowledged / resolved only by an active Leadhand+ in that department (`activeAtLeast`, `coversDept`). Rules tests 26/26.
  - **No silent failures:** chat (send / edit / delete / clear), checks schedules, warnings, reported issues, action items, trainings and user management (role, site, site access, active, delete) now show a toast in the user's language when a write fails (`reportLogError`). Only background retries (offline outbox, read receipts, loading older records) stay quiet.
  - **Badges:** Reports / Issues tab = unacknowledged issues in scope (Leadhand+); Action Items tab = items you assigned that are marked done, to verify; frontline History tab = open action items assigned to you. All added to the app-icon badge.
  - **Push:** `notifyFieldReport` (new issue → that department's Leadhands / Supervisors / Managers covering the site, opens Reports) and `notifyActionItem` (assigned → assignee; done → creator to verify; sent back → assignee; opens Action Items / History). Notification taps open any tab via `OPEN_TAB` (`useOpenTabSignal`).
  - **Excel export:** Submissions sheet adds Sent back by / to / note and Fix note; new **Activity** sheet = full audit trail (one row per event).
- **Office portals on phones (#108):** Admin, Manager and Supervisor portals use a slim left icon rail (icon + tiny label, badges included, sticky while scrolling) instead of the top pill bar, with the page title above the content; frontline portals (Technician, Housekeeper, Janitor, Laundry) keep their top tabs. `DesktopSidebar` / `DesktopShell`.
- **Log system hardening (#106)** — `lib/logLifecycle.ts` is the single source of the rules of a log's life:
  - **One stamp per step, in order, no overwrites:** `stampSubmissionTx` stamps inside a Firestore transaction against the live document; a second reviewer a moment later gets "already stamped" instead of silently overwriting.
  - **Separation of duties:** one person never stamps two steps of the same log (e.g. the Manager who approved a Mess Hall log can't also verify it — another Manager / the GM does). Queues only list logs the person can actually stamp (never their own).
  - **Activity history:** every log keeps an append-only `meta.history` (submitted, stamped, sent back — to whom and why, fixed, edited), shown as an **Activity** timeline on the log page. Older logs get a timeline rebuilt from their stamps.
  - **Honest feedback:** every log action reports failure as a toast in the user's language (offline, already stamped, no permission…) and confirms success ("Stamped — sent up", "Approved", "Sent back to …", "Log deleted"); store actions resolve `null` on failure instead of throwing (`guard` in useAppStore.ts, `lib/logMessages.ts`).
  - A filer editing a log that had been sent back to a reviewer also settles that send-back.
- **Choose who fixes it (#104):** Reject (at a stamp step) and Return for correction now open one box: the note + **"Who should fix it?"** — the person who filled it in, or any reviewer below who had stamped it (e.g. the Supervisor who checked it). Store: `sendBack(id, note, target)`.
  - To the filer → `REJECTED`, all stamps but Drafted cleared (as before).
  - To a reviewer (e.g. Manager → Supervisor) → stays `PENDING`, stamps from that step on are cleared so it's back in that reviewer's queue; `meta.returned = { …, to: 'reviewer', toStep, toUserId, toName }`. The reviewer gets a push + the "Fix now" banner; the page shows "Sent back to <Supervisor> by <Manager>" with two choices: **Fixed — send back up to <Manager>** (note + optional e-signature → `resolveReturned`: records `returned.resolved` and re-stamps their step, so it goes straight back to the Manager) or **Reject** to pass it down to the technician. The Manager is pushed "Fixed & sent back up", and sees the fix note on the log.
  - Rules: branch 4 (superior sends back) now allows `status` `REJECTED` **or** `PENDING`; new rules test (22/22).
- **Rejected tab (#103):** Technician, Housekeeper, Janitor and Laundry portals have a **Rejected** tab (red count badge): "Needs fixing" (each with the Supervisor/Manager comment, who and when, and **Open & fix**) and "Fixed & resent" (comment, fix note, waiting for review / approved). `components/Portals/RejectedLogsTab.tsx`. Also since #103 the app always loads the signed-in user's own REJECTED logs (`subscribeSubmissions` third listener: `userId == me && status == REJECTED`), whatever site they were filed under or how old — before, a log filed under a site the person had since moved off (e.g. "Main Site" before the import) never reached them.
- **Visibility:** Ops Logs (Supervisor / Manager / GM) shows **"Sent back — waiting for fix"** with every returned log in scope until it's resolved.
- **Delete:** superiors can soft-delete (`deletedAt` / `deletedBy`) behind the type-DELETE confirmation. Records stay in Firestore.
- **Navigation:** the detail is a page on every screen size (Ops Logs and Admin → Activity). `useBackToClose()` pushes a history entry, so the phone/browser Back returns to the list.
- **Limitation:** Temperature Control / Dishwashing are one sheet per asset per day; a frontline filer can only reopen **today's** form. A returned sheet from an earlier day is resolved with "Fixed — send back for review" plus an explanation, or deleted by a superior.

### 3.4 Review on the paper form, stamps and e-signatures (#99 – #100)
- **Paper form on screen (#99):** the review page renders the same PSU paper sheet used for Print (`OPS_PRINT_COMPONENTS`), filled with what the worker entered, for every form type and at every level of the chain. Photos are listed under the sheet.
- **Viewer (`OpsLogs/PaperViewer.tsx`, #100):** opens fit-to-width; − / + with a % readout, **Fit**, pinch-to-zoom and double-tap on phones, Ctrl/⌘ + scroll (or trackpad pinch) and double-click on desktop. **Full screen** fills the screen and pans both ways; on a portrait phone a landscape form is turned sideways automatically (Rotate button toggles). Esc or the phone's Back closes full screen without leaving the log.
- **Stamps on the paper (#100):** once a step is stamped, its signature line shows a coloured rubber stamp — "✓ CHECKED / APPROVED / VERIFIED BY <job title>", name, date (blue / green / purple). Every sheet's signature lines use it (`StampMark` in `print/paperShared.tsx`; `OpsPrintSignoff` for Room Cleaning, Technician log and Gemba Walk). Temperature Control and Dishwashing show both stamps on their single "Mengetahui" line. New stamps store `role`; older stamps get the job title filled in from the user list (`withStampRoles`). Since #101 the filer gets a **DRAFTED** stamp too (slate), so a finished log carries three stamps — Drafted | Checked (Supervisor) | Approved (Manager) — and each person's **full name** (first + last from the user list) is printed on their signature line under the stamp. Mess Hall, Staff Ready and Restroom gained Prepared-by / Checked-by stamp spots.
- **E-signature (optional, #100):** pressing Stamp opens **Sign & stamp** (`OpsLogs/SignatureStampDialog.tsx`): draw with finger / stylus / mouse, reuse the saved signature, or **Stamp without signature**. The signature is cropped and shrunk to ≤ 300×100 PNG (~10 KB) and saved on the stamp as `meta.signoff.<step>.signature`; it appears inside the stamp on screen and in print. "Remember on this device" keeps it in that browser's localStorage only (not synced between devices). No rules change was needed (reviewers may already change `meta`).

---

## 4. Data model (Firestore collections)

| Collection | Doc | Written by | Read by clients | Notes |
|---|---|---|---|---|
| `users/{email}` | profile: name, role, site, assignedSites, uid, staffCode, isActive, requirePassword | Admin/Manager, self-signup, import fn | **Whole collection, every signed-in user** | ~1,400 docs |
| `staffCodes/{CODE}` | `{ email }` | Admin/Manager, import fn | single `get` (public) | Staff ID → email index |
| `submissions/{id}` | type, items[], meta{… signoff (each step: userId, name, at, role, signature?), returned, fixNote}, status, timestamps | frontline/supervisors; superiors (return / delete) | Last 60 days + PENDING, user's sites (older on demand) | Grows daily; soft-delete only (`deletedAt`) |
| `warnings/{id}` | supervisor warnings | supervisors | whole collection | |
| `fieldReports/{id}` | wrench-icon issue reports (+ photo URL) | anyone | whole collection | |
| `correctiveActions/{id}` | CAPA items | supervisors/managers | whole collection | |
| `trainings/{id}` | modules + `completedBy[]` | admin / self | whole collection | |
| `messages/{id}` | chat message | sender | **only own** (`participants array-contains uid`) | Never deleted (hidden/blanked instead) |
| `pushTokens/{token}` | `{ uid, email, userAgent, updatedAt }` | own device | none (function only) | Dead tokens pruned by `notifyChatMessage` |
| `checkSchedules/{id}` | which form is due when, per site / asset / section | Admin, Managers | signed-in | Drives missed-check alerts |
| `missedChecks/{id}` | a past-due slot (and "done late") | `checkMissedChecks` only | signed-in | |
| `appErrors/{id}` | app / server error reports | any signed-in user (create-only, capped) | Admin only | Deleted after 30 days by `errorDigest` |
| `errorFingerprints/{id}` | grouped error kinds | `errorDigest` only | Admin only | |

Rules: `firestore.rules` (deployed automatically by CI). Storage rules: `storage.rules` (legacy uploads only).

---

## 5. Cloud Functions (`functions/src/index.ts`, Node 22, us-central1)

| Function | Type | Purpose |
|---|---|---|
| `createStaffAccount` | callable v2 | Legacy admin account creation |
| `reclaimAbandonedSignup` | callable v2 | Frees orphaned Auth accounts on signup |
| `mintStaffCodeToken` | callable v2 | Staff ID → custom token (refuses `requirePassword` accounts) |
| `createUserProfile` | Auth onCreate (1st gen) | Backstop profile creation (never overwrites) |
| `adminResetCredentials` | callable v2 | Admin/Manager resets another user's email/password |
| `mintCloudinaryUploadSignature` | callable v2 | Signed Cloudinary uploads (secret stays server-side) |
| `notifyChatMessage` | Firestore onCreate `messages/{id}` (1st gen) | FCM push to recipient's devices |
| `notifySubmissionReturned` | Firestore onUpdate `submissions/{id}` (1st gen) | → REJECTED: push the filer "Fix needed" (opens `/?fix=<id>`) and anyone below who'd stamped it; REJECTED → PENDING: push whoever sent it back "Fixed & resent" |
| `bulkImportStaff` | callable v2 (540 s, 512 MiB) | HR list import |
| `checkMissedChecks` | scheduled, every 30 min (WIT) | Records missed checks, pushes alerts (`missedChecks.ts`) |
| `errorDigest` | scheduled, hourly | Groups errors, alerts Admins, prunes reports older than 30 days (`monitoring.ts`) |

---

## 6. Deployment & configuration

- **App:** Vercel builds `main` automatically.
- **Functions + rules:** `.github/workflows/deploy-functions.yml` on push to `main` touching `functions/**`, `firestore.rules`, `storage.rules`, `firebase.json` (or manual *Run workflow*). Uses `firebase-tools@14 … --force` (creates the Artifact Registry cleanup policy for old function images).
- **Service account** (`FIREBASE_SERVICE_ACCOUNT` secret): `firebase-adminsdk-fbsvc@pangansari-utama.iam.gserviceaccount.com` — roles include Cloud Functions Admin, Editor, Firebase Rules Admin, Storage Admin.
- **Vercel env vars:** `VITE_FIREBASE_*` (config) and `VITE_FIREBASE_VAPID_KEY` (web push, Config-type, public by design).
- `src/vite-env.d.ts` added so `import.meta.env` is typed.

---

## 7. Security decisions worth keeping

- **Every Staff ID login is Staff ID + password (#120).** The Staff ID is resolved to its login email by the `lookupAccount` function, then it's a normal email/password sign-in. `mintStaffCodeToken` (Staff ID alone → session) and the local-only "Staff ID session" are removed. Anyone who never had a password gets one from Admin / Manager (Users → Reset login).
- **Open sign-up waits for approval (#120).** A self-signup (email or Google) can only create a Food Safety Technician profile at `site-1` with `isActive: false, pendingApproval: true`; it sees nothing until an Admin or Manager turns it on. Before, the rules accepted any non-ADMIN role (e.g. General Manager).
- **Reads need an active profile (#120):** `isMember()` (signed in + active profile) gates every read of company data, `users` and `staffCodes`. Profiles and Staff IDs are no longer readable before sign-in. Not done: limiting reads to your own department/sites (needs every query rewritten to match).
- **`adminResetCredentials` checks the real target (#120):** it loads the account by `uid` and refuses if its email ≠ `currentEmail`; the Admin-account check runs on that account. Before, a Manager could pass a staff email with an Admin's uid.
- Managers cannot create/edit/delete ADMIN accounts or point a Staff ID at an Admin (rules + `adminResetCredentials`).
- Chat pairs and the 15-min edit window are enforced in `firestore.rules`, not just the UI.
- Returning or deleting someone else's log requires outranking the filer in the same department (`outranksSubmitter()`); a superior can't change the answers while sending a log back. Covered by rules tests.
- **Rules tests** (`npm run test:rules`; 21 tests at #97) run in CI on rule changes and before every rules deploy.
- **Reviewer rule tightened (#106):** stamping / rejecting a PENDING log now requires `canReview()` — an active Leadhand or above, in the filer's department (Admin / GM: any), ranked at least as high as the filer. Frontline staff, the other department and deactivated accounts are refused (rules tests 24/24). Step order, "already stamped" and "one person, one step" are enforced by the app inside a Firestore transaction (`stampSubmissionTx`), not by rules.

---

## 8. Open items / decisions pending (from this session)

1. **Retire "Main Site" (`site-1`) and "SPCS" (`site-spcs`)** — not real locations. Proposal: remove from pickers, flag users on them as "No location set", add a "No location" filter, stop defaulting self-signups to `site-1` (`authService.ts` + `createUserProfile`).
2. **Clearer Site Access labels**: "Home Site" → "Only <their location>", "All Sites" → "All locations", "Custom" → "Choose locations"; hide Site Access for frontline roles.
3. **12 duplicate accounts** from the import (hand-made originals without Staff IDs). Clean-up: delete the `@staff.psu.local` copy, set original's site + Staff ID. Personnel → "Possible duplicates" lists them.
0. ~~BC and KK Sport & Rechall have no Sport Supervisor~~ — **done 9 Dec**: the seven 68 Sport Supervisors were given 68 + BC + KK through the import SITE ACCESS column (#118). **Monthly export permission** — one-time Cloud Shell command by a project Owner (§9.2g).
4. **208 staff not imported** (drivers 53, clerks 51, maintenance 36, sport & rec 35 — the Sport Attendants and Supervisors among them are now in, Dec 2026 — SSO 22, office 4, 68 SGH leads 3, storemen 3, artist 1). Proposals: *Maintenance* role that resolves wrench-icon reports; *Support Staff* (chat + issues only); Sport & Rec under Housekeeping. Visual: "PSU FieldOps Role Pyramid" artifact.
5. **14 Leadhands from support jobs** (L/H Clerk 9, L/H Driver 2, L/H Electrician 2, L/H Instructor 1) — confirm or move.
6. **Townsite Asst. Managers (4)** imported as FS Manager; **Head of General Services / Manager COC** imported as GM — confirm.
7. **68 SGH** is mixed (kitchen + camp); treat kitchen jobs → FS, camp jobs → HK.
8. Paper forms still missing: **UN.00.65 Room Cleaning**, **Technician daily log**, clear photo of **UN.00.45** title; Temperature Control / Dishwash assets only cover Melati.
9. Personnel "possible duplicates" check and Staff ID-only security gap (§7).
10. **Document Control (SOPs) and Inventory Management**: requested; waiting for PSU to describe their current system (numbering, approval, revisions; items, stores, counts, requests and reorders) before building.
11. **Staff notification**: email drafted 15 Nov 2026 for Mark to send (imported / not-imported Excel lists, how to log in, Print form, Document Control / Inventory request).
12. ~~Tighten the submissions reviewer rule~~ (done in #106). Still open: enforce site access for stamp / return / delete server-side (department and rank are enforced; site scope is app-only).
13. A returned Temperature Control / Dishwashing sheet from an earlier day can't be reopened by the filer (§3.3 limitation).

---

## 9. Storage & capacity — everything the next session needs

### 9.1 Where data lives today

| Store | What | Growth driver | Current safeguards |
|---|---|---|---|
| **Firestore `submissions`** | Every checklist, with items/meta (now also raw readings) | ~1,150 frontline staff + supervisors filing daily; Temp Control = 1 doc per asset per day; Restroom = 1 doc per slot (3/day/section) | Soft delete only — **nothing is ever removed** |
| **Firestore `messages`** | Chat | Grows with use; deletes are logical (blank/hide), docs remain | None |
| **Firestore `users`** | ~1,400 profiles | Imports, hires | None needed |
| **Firestore `fieldReports`, `correctiveActions`, `warnings`, `trainings`** | Small docs | Steady | None |
| **Cloudinary** | All new photos (submission items, field reports) | Every photo taken | Client compresses to **max 1280 px, quality 0.7** (`PhotoCapture.tsx`); views use auto-optimised URLs (`utils/cloudinaryUrl.ts`) |
| **Firebase Storage** | Legacy photos only (`submissions/{uid}/…`) | No new uploads | 5 GB free tier; `storage.rules` blocks deletes |
| **Artifact Registry** | Function container images | Every functions deploy | Cleanup policy set by `--force` |
| **Browser `localStorage`** | Demo-mode data; UI prefs; staff-session fallback; push token id | Demo mode only (photos as base64 there!) | `safeSetItem` + "storage full" banner (`Layout.tsx`) |
| **Browser IndexedDB (Dexie)** | Offline submission outbox | Only while offline | Entries removed once written |
| **Service worker cache** | App shell + static assets (`psu-fieldops-v3`) | Each deploy (old caches deleted on activate) | Versioned cache name |

### 9.2 Known capacity risks (highest first)
1. **Every client subscribes to the entire `submissions` collection** (`subscribeSubmissions` in `services/submissionsService.ts` — no `where`, no `limit`, no date range). With ~1,400 users this means: each app open downloads all submissions ever filed; Firestore **document reads** scale as *users × total submissions*; phone memory and load time grow every day. Same pattern (smaller) for `users`, `fieldReports`, `correctiveActions`, `warnings`, `trainings`.
2. **No retention/archiving** for submissions or messages (soft delete keeps everything).
3. **No persistent Firestore cache** (`initializeFirestore` without `persistentLocalCache`) — every load is a full re-download.
4. Photos: compressed once on upload; Cloudinary free-tier storage/bandwidth limits unknown vs. current usage — needs a dashboard check.
5. Demo mode stores photos as base64 in `localStorage` (quota ~5–10 MB) — only matters if demo mode is used in practice.

### 9.2b Scale pass for ~1,000 daily users (#111)
What each phone loads is now decided per role in `lib/dataScope.ts`, through `services/liveQuery.ts`'s `listenMerged` (several bounded queries, merged; a failing slice is logged and treated as empty — never widened to an unbounded read):
| Data | Frontline (Housekeeper, Laundry, Janitor, Technician) | Leadhand / Supervisor | Manager / GM / Admin |
|---|---|---|---|
| Submissions | own (live window + any sent back) + this month's **shared sheets** at their sites (Temp Control, Dishwash, Mess Hall, Restroom, Laundry) | own + their sites, **14 days** + every PENDING / REJECTED at any age (sites chunked ≤30 / ≤15 per query) | same; with access to every site: **3 days** + every open item |
| Users | their Leadhands / Supervisors + Admin (chat) | their department's staff + managers / GM / Admin | everyone (Personnel) |
| Warnings | own | last 90 days | last 90 days |
| Reported issues | own | open + last 60 days | open + last 60 days |
| Action items | assigned to them | open / done + last 60 days | same |
| Missed checks | — | last 7 days (dashboard fetches more on demand) | same |
| Chat | newest 1,000 messages | same | same |
- **Before:** every client subscribed to the whole `users` collection (1,400+ docs) and whole `warnings` / `fieldReports` / `correctiveActions`; technicians loaded their whole site's last 60 days (≈18k logs at a busy site); anyone with all sites or >30 sites got **no site filter at all** (≈180k logs at 3,000 logs/day).
- Older history pages in on demand ("Load older records": frontline pages only their own logs; always `limit`ed — the unfiltered index-building fallback was removed). Monthly sheets (Temp / Dishwash / Mess Hall) fetch that site + form + month on open (`fetchMonthSheets`), so a sheet never shows blank days just because they're outside the window. The dashboard fetches the extra days for 30-day / previous-period figures on demand (capped at 20,000 logs, flagged if hit).
- **Functions:** staff-by-role lookups cached 10 min per instance (`usersWithRoles`); push-token lookups batched 30 uids per query.
- **App size:** each portal is code-split (`React.lazy`), libraries split into cached `react` / `firebase` / `vendor` / `motion` / `charts` files; first open ≈ 580 KB gzip (was ≈ 770 KB in one file) and charts (≈ 90 KB) load only with a dashboard.
- New indexes: `submissions (userId, timestamp desc)`, `messages (participants contains, createdAt desc)`.

### 9.2e Working with no signal (#113)
Staff without mobile data fill forms offline; they sync on reconnect.
- **Whole app cached for offline:** the build writes this release's id and the list of every file (each role's screens, every form) into `dist/sw.js` (`precacheServiceWorker` in `vite.config.ts`); the service worker caches them all on install, so after one online visit any screen / form opens with no connection — not only screens already visited (needed since #111 split the app into per-role downloads). Cache name changes per release, old caches removed.
- **Blank-screen-offline bug fixed:** cache lookups now `ignoreVary` — a server answering with `Vary: Origin` made every offline lookup miss.
- The service worker only handles the app's own files; Firebase (live data, auth, photos) manages its own connection and offline queue.
- **No duplicate logs after reconnecting:** a log's Firestore id is now chosen on the phone at submit time (`newSubmissionId`); the offline outbox and Firestore's own pending-write queue write the same document, and the outbox checks the server (`submissionOnServer`) before re-sending. Before, a log submitted offline could be saved twice.
- On submit with no connection: toast "Saved on this phone — it will be sent automatically when you're back online"; header shows "Offline — N pending".
- Photos taken offline are kept inside the log (the upload is retried, the local copy is used if it can't upload).
- Needs one online visit after each install/login (to download the app and sign in); reviewing/stamping needs a connection (stamps are checked against the live log).
- Test: `tests/e2e/offline.spec.ts` — one online visit, then offline: app and never-opened forms load.

### 9.2f Sport & Recreation department (Camp Gym Inspection, from #114)
Third department beside Housekeeping and Food Safety. Roles `SPORT_ATTENDANT` (files) and `SPORT_SUPERVISOR` (checks); no Leadhand or Manager tier. Form `GYM_INSPECTION` (40 items, C / NC / NA, rating bands), chain `['checkedBy']` → APPROVED. GM sees it read-only. Integration fixed after #114 (it only changed screens):
- **Rules:** Sport Supervisor ranked 3 (can check / reject / send back / delete Attendant logs, assign and verify action items); new dept code `SR` (`roleDept`, `deptCode`, `coversDept`) so Sport is no longer treated as Food Safety; an Attendant may raise a Sport action item only from an inspection (`sourceType: 'SUBMISSION'`); chat Attendant ↔ Sport Supervisor.
- **Functions:** `notifyReviewers` knows the Gym chain and pushes Sport Supervisors at the site (`checkerRoles` / `managerRoles` per department); issue reports route the same way; bulk import accepts both Sport roles.
- **App:** Sport Supervisor queue, badge (Inspections tab) and push link; `reviewDepartments` includes Sport (GM / Admin dashboard too); Attendants load as frontline (own logs, own action items, Sport contacts only — not the whole site); Attendant portal: Inspections, Sent back, Action items (assigned to me + raised by me to verify), Chat, Training; "Edit & resend" from the fix page works from any tab; Sport in the Excel export.
- **Import mapping:** Sport Attendant I–III / Gym Instructor / Sport Technician → Attendant; Supervisor / Asst. Manager / L/H Instructor at a Sport & Rechall → Supervisor.
- **Done (9 Dec):** BC and KK Sport & Rechall are covered by the seven 68 Sport Supervisors (Site Access 68 + BC + KK, set by import, #118).
- Tests: `tests/unit/sportRecreation.test.ts`, 4 Sport rules tests, `tests/e2e/sport.spec.ts` (file → NC action item → check; send back → fix).

### 9.2g Error log review (App health, 8 Dec 2026)
No app errors in the 21 days before the review. Each entry in Admin → Analytics → App health, with its cause:
| Error | Version | Cause | Status |
|---|---|---|---|
| `monthlyFirestoreExport: 7 PERMISSION_DENIED` (server, 1 Dec) | — | The function's account (`<number>-compute@developer`) lacks `roles/datastore.importExportAdmin`. The deploy step that grants it is refused: the deploy account has no Project IAM Admin, and the step then stopped before photo soft delete too. | **Needs a project Owner once** — Cloud Shell commands in `docs/BACKUP_AND_RESTORE.md` ("One-time setup"), which also take the missed December export. The deploy step now applies soft delete first and prints the command as a warning. |
| `'text/html' is not a valid JavaScript MIME type` (×2) | f5d23b3 (17 Nov) | A phone on an older release asked for a screen's code file the new release replaced; the server answered with the page HTML. | Fixed: `lib/staleBuild.ts` reloads once into the new release (max once a minute) instead of an error screen; #113's full offline precache also makes it rare. |
| `Minified React error #300` (×6) | f5d23b3 | Hooks after early returns in checklists (Food Safety Supervisor crash). | Fixed in #112; ESLint rules-of-hooks in CI. |
| `undefined is not an object (evaluating 't.filter')` | 53dfa0c (a direct commit to `main`, live a few hours) | History passed `items=` instead of `submissions=`. | Fixed in #112. |
| `Missing or insufficient permissions` (×1) | dc212e4 (#112 deploy) | One-off while the new rules were rolling out. | Not seen since. |
| `Cannot read properties of undefined (reading 'AdminPortal')` (×1, 9 Dec) | 73ae08b (#117) | Caused by #117's own reload: on `vite:preloadError` it called `preventDefault()`, which makes Vite resolve the failed screen import to `undefined`; the lazy screen then crashed and was reported while the phone was still reloading. | Fixed in #119: no `preventDefault` (the import fails with the real error) and nothing is reported from a page that is already reloading (`isReloading`). E2E `staleBuild.spec.ts` serves the Admin screen file as HTML once and reproduces the old crash. |

### 9.2h System audit — Critical and High fixes (#120, Dec 2026)
| Finding | Fix |
|---|---|
| Critical: self-signup could pick any non-ADMIN role | Rules + client + `createUserProfile`: pending, inactive frontline profile only; "waiting for approval" message (EN/ID). |
| Critical: `adminResetCredentials` checked the email, changed the uid | Target loaded by uid; email and profile uid must match; Admin check on that account. |
| High: Staff ID alone gave a session; Staff IDs publicly readable | Password always; `lookupAccount` callable; `mintStaffCodeToken` + local fallback removed. |
| High: any signed-in account could read everything | `isMember()` on all reads; no pre-sign-in reads of `users` / `staffCodes`. |
| High: offline photos stored inline → log over 1 MB, retried forever | `lib/inlinePhotos.ts` uploads them before the write; permanent refusals marked `failed` in the outbox with a toast. |
| High: 618 KB catch-all `vendor` file at start-up | Removed; QR decoder and photo compression load on use; shared helpers split so charts no longer load at start. Start-up JS+CSS 2,056 → 1,639 KB (580 → 443 KB gzip). |
Tests: rules 31/31 (new: signed-out reads, pending signup, no-profile/deactivated reads), unit 46/46 (`inlinePhotos.test.ts`), e2e 90/90.

### 9.2i System audit — Medium fixes (#121, Dec 2026)
| Finding | Fix |
|---|---|
| Missing `/assets/*.js` answered with the app page (200) | `vercel.json` rewrites everything except `/assets/`, so a missing code file is a 404; `/assets/*` cached `immutable`, `sw.js` `no-cache`. |
| Service worker cached any response, one page copy per link | Caches only `ok` responses, never HTML in place of a code file; pages kept under one `/index.html` key. |
| Email change left the Staff ID on the old email | `adminResetCredentials` moves the profile and repoints `staffCodes` in one batch. |
| Deactivated Admin kept Admin powers | `isActive != false` in rules `isAdmin()` and functions `isAdminCaller()`. |
| New log's role/site not checked | Rules: `role` must equal your profile role, `siteId` must be a site you work at (same as `lib/siteScope.ts`). |
| Manager could point a Staff ID at another Manager | Managers can't create/change/delete Staff IDs for Admin, GM or Manager accounts. |
| Unused packages, 17 audit issues (3 critical) | Removed `@google/genai`, `express`, `dotenv`, `react-router-dom`, `autoprefixer`, `esbuild`, `tsx`, `@types/express`, duplicate `vite`, `bun.lock` (Vercel now installs from `package-lock.json`); renamed to `psu-fieldops`. 4 high left, all in Firebase's server-only `@grpc/grpc-js` (needs Firebase 13). |
| No functions lockfile | `functions/package-lock.json` committed; CI and deploy use `npm ci`. |
| Tiny, faint text; unlabeled icon buttons | 8/9 px → 10/11 px; grey text /30–/70 → /85 (≈4.8:1 on white); spoken names (EN/ID) on icon-only buttons. |
| Whole app re-rendered on every store change | **Fixed in #123:** `store/StoreBridge.tsx` + `store/useStore.tsx`. `useAppStore()` runs once in `AppStoreProvider`; screens get a tracking stand-in via `useStore()` and redraw only when a field they read changes. Portals (`withOwnStore`) and the big tabs (`ownStore`: Chat, Ops Logs, Action Items, Reports, Inspections, Checks, Dashboard, Trends, Export, Users, Import, Rejected) subscribe on their own and are memoized, so e.g. a chat message only redraws Chat. Actions come back as stable functions. Derived values (`submissions`, `messages`, `olderHistory`) are memoized. Unit test `tests/unit/storeBridge.test.tsx` (happy-dom). |
Tests: rules 34/34 (new: own role/site on a new log, deactivated Admin, Manager Staff IDs), unit 46/46, e2e 90/90.

### 9.2j System audit — Low fixes (#122, Dec 2026)
| Finding | Fix |
|---|---|
| Super-admin's personal email in the public app code | Removed from `src/` (0 matches in `dist/`). The login screen gets `bootstrap: true` from `lookupAccount`; the Users screen reads a server-set `superAdmin` flag on that profile (set by `createUserProfile` and on that account's next email login via `lookupAccount`). Rules: only the bootstrap profile may carry the flag. The email stays in `functions/src/index.ts` and `firestore.rules` (server-side, not shipped to browsers). |
| `reclaimAbandonedSignup` open, revealed account state | Same answer shape either way (`{ reclaimed }`); it and `lookupAccount` limited to 30 calls/min per address per instance; App Check enforced when `ENFORCE_APP_CHECK=true` in `functions/.env` (off until `VITE_APPCHECK_SITE_KEY` is set on Vercel). |
| No security headers | `vercel.json`: nosniff, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy (camera/location: self), HSTS, CSP `frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`. Full script/connect CSP not added (needs testing against live Firebase/Sentry). |
| Update listener never removed; prompt language fixed at start | `App.tsx`: listener and update timer cleaned up; the toast uses the current language. |
| `any` in app code | 0 left in `src/` (typed tab IDs, events, errors). Functions still use `any` for Firestore document data. |
| Inter from Google Fonts | The app actually renders in the system font (`font-sans` on the root), so the download was unused: removed. |
| Functions deployed before rules tests | Rules tests now run first; a failure stops functions and rules. |
Tests: rules 35/35 (new: superAdmin flag), unit 46/46, e2e 90/90.

### 9.2k Custom checklists + AI assistant (Dec 2026)
A SafetyCulture-style checklist builder, with Claude drafting checklists. First AI feature in the app.

| Part | What |
|---|---|
| Checklists tab | Manager Portal and Admin Portal (`components/Checklists/ChecklistsTab.tsx`). Make, edit, pause, delete checklists: name (EN + ID), department, who fills it (roles), where (all sites or chosen sites), items. Item kinds: Yes/No, Number (unit + OK range), Text, Photo; sections; required/optional. Publish or save not live. |
| Who makes them | Admin and GM: Food Safety + Housekeeping. Department Managers: their own department. Sport & Recreation not offered yet (its Supervisor reviews in Inspections, not Ops Logs). Enforced in `firestore.rules` (`checklistTemplates`) and the function. |
| Draft with the assistant | Describe it, or add a photo of a paper form. `draftChecklist` callable (`functions/src/aiAssistant.ts`) calls Claude Opus 5.6 with structured JSON output (bilingual items, limits only where a standard applies) and server-side refusal fallback. Returns a draft only; the Manager checks it and publishes. 30 drafts per person per day (`aiUsage`, server-only). Key: `ANTHROPIC_API_KEY` secret. Demo mode returns a sample draft. |
| Filling | "Your checklists" at the top of the Technician, Housekeeper, Janitor, Laundry portals and the Supervisor's Ops Logs tab (`MyChecklists.tsx`); hidden when nothing is published. Out-of-range readings are flagged and counted as problems in Trends. |
| Review | Each fill is a `CUSTOM_CHECKLIST` log (`meta.checklist` holds template, title, department): Checked by → Approved by in the department's Ops Logs queue, push notifications, send back / fix and resend, History, Export — shown under the checklist's own name. |
Tests: rules 37/37 (new: who makes checklists; AI usage server-only), unit 51/51 (`tests/unit/checklists.test.ts`), e2e 94/94 (`tests/e2e/checklists.spec.ts`: draft → publish → fill → supervisor queue).

### 9.2d Approval-chain audit and fixes (#112)
- **Crash fixed — Supervisors / Leadhands couldn't open any checklist** (React error #300 "Rendered fewer hooks than expected"): `useBackToClose` in `OpsLogsTab` ran after the early return that opens a form (introduced in #97). Same class of bug in `RestroomForm` (Janitor: four `useState` after the editing-mode return). Both fixed; **ESLint `react-hooks/rules-of-hooks`** now runs in CI (`npm run lint:hooks`, 0 findings) so this can't ship again.
- **Managers couldn't see logs waiting for their approval:** a Manager's site scope defaulted to their home site (usually an office where no logs are filed). Department Managers now cover **every site in their department** by default, like the GM (`ALWAYS_UNSCOPED_ROLES`); Admin can still narrow them (Personnel → Site Access → Home Site / Custom). Same default applied to push notifications (`coversSite`, `userCoversSite`).
- **No log can get stuck in the chain:** a Supervisor-filed log (Mess Hall, Cooking, Hot Packed, Thawing, Staff Ready) can be "Checked" by another Leadhand / Supervisor **or the Manager** (`tierSteps`); the same Manager may stamp consecutive steps (Approved + Verified) — the #106 one-person-per-level block is removed because a department usually has one Manager. Every stamp is still recorded by name in the activity history.
- **Full chain test** (`tests/e2e/chains.spec.ts`): all 14 chains — Housekeeping (Room Cleaning, Restroom, Laundry, HK Gemba) and Food Safety (Daily Log, Temp, Dishwash, Mess Hall, Cooking ×2 filers, Hot Packed, Thawing, Staff Ready, FS Gemba) — walked from the real filer through every real reviewer (Supervisors at the site, Managers at the office) to APPROVED via the UI. Plus `forms.spec.ts`: every fill form opens for every role that fills it.
- **Location filter** on Ops Logs (queue, waiting lists, history) and the dashboard for anyone covering more than one site.
- **Staff ID on desktop:** the ID is a real text field — type or paste (Ctrl/⌘+V), letters and numbers, cleaned to A–Z/0–9 upper-case; phones keep the on-screen keypad.
- **Dashboard wording:** Compliant / Non-compliant, Non-compliance rate, Pending review, Median time to approval, Open issue reports, Corrective actions overdue, By checklist / By location.

### 9.2c Quality, monitoring and backups (#111)
- **0 TypeScript errors** (was 68; `ListCard` typing, auth result narrowing). `npm run typecheck` (app + functions).
- **Tests:** Vitest unit tests (`tests/unit/`, 27) for stamping rules, review routing, problem detection, data scope, chat policy; Playwright E2E (`tests/e2e/`, 20 = 10 × phone + desktop) on the production build in demo mode. CI workflow `ci.yml` runs type check, unit tests, build and E2E on every PR / push to main.
- **Sentry** (`lib/sentry.ts`) — on when `VITE_SENTRY_DSN` is set (Vercel env); captures crashes and failed saves (not offline/expected ones); role + anonymous id only; 10% tracing.
- **Update prompt** — open apps show "A new version is ready — Update" after a release and check for updates every 30 min.
- **App Check** — on when `VITE_APPCHECK_SITE_KEY` (reCAPTCHA Enterprise) is set; enforce in the console only after metrics show ~all traffic verified. See `docs/SECURITY_AND_OPERATIONS.md`.
- **Backups** — four layers set up by the deploy workflow: PITR (any minute, 7 days) + delete protection; managed daily (7d) / weekly (14w) backups; monthly full export to `gs://<project>-firestore-exports` (function `monthlyFirestoreExport`, kept 400 days); 30-day soft delete on photos. Restore steps + quarterly restore test in `docs/BACKUP_AND_RESTORE.md`.

### 9.2a Fixed (storage workstream, branch `claude/gifted-mayer-ohigvv`)
- **Scoped submissions:** each device now live-listens only to the last 60 days plus anything still `PENDING`, limited to the user's sites (`siteId in …` when ≤30 sites). Older history loads on demand, 300 at a time, from a "Load older records" button under every history list and Admin → Activity. Composite indexes are in `firestore.indexes.json` (deployed by CI); if an index is still building, queries fall back to the unfiltered form instead of showing nothing.
- **Persistent Firestore cache** (IndexedDB) enabled; wiped on logout so shared phones don't keep the previous person's data (logout now reloads the page).
- **Backups:** CI creates Firestore backup schedules if missing (daily kept 7 days, weekly kept 14 weeks).
- **Photos:** new uploads go to **Firebase Storage** (project is on Blaze); saved at max 1024 px, WebP 0.7 (JPEG 0.7 where WebP encoding isn't supported) instead of JPEG 0.85 at 1280 px, roughly half the size. Cloudinary photos already stored keep working.
- **Not changed (on purpose):** Staff ID-only login for pre-import accounts stays as-is until PSU supplies details for those users.
- **Still open:** `users`, `warnings`, `fieldReports`, `correctiveActions`, `trainings` are still whole-collection listeners (small today); dashboards/analytics only see what's loaded (60 days by default).

### 9.3 Directions to evaluate (not started)
- Scope subscriptions: by **site** (`where('siteId','in', userSites)`), **department**, **date window** (e.g. last 30–60 days), and **role** (frontline only needs their own submissions). Needs composite indexes and matching `firestore.rules`.
- Paginated / on-demand history (load older months only when asked).
- Enable `persistentLocalCache` (IndexedDB) to cut repeat reads.
- Retention policy: archive submissions older than N months (e.g. scheduled function → BigQuery/Cloud Storage export, or monthly summary docs) and purge chat older than N months.
- Monitor: Firestore usage dashboard (reads/writes/storage), Cloudinary usage, Firebase Storage usage; set budget alerts in Google Cloud Billing.
- Firestore indexes file (`firestore.indexes.json`) does not exist yet — add when queries get `where` + `orderBy`.

---

## 10. Verification notes
- Every PR passed `vite build`; no new TypeScript errors vs. the pre-existing baseline (the repo has pre-existing `ListCard` generic typing errors).
- Features were exercised in **demo mode** with Playwright (screenshots/PDF renders). Production-only paths (FCM delivery, `bulkImportStaff`) were verified by successful deploys and the user's live import.
- Firestore rules: automated tests since #93 (`npm run test:rules`, emulator; 21/21 passing at #97), run in CI before every rules deploy. They also run in the cloud dev environment (Java + emulator available).
- #97 was exercised in demo mode on a phone-size screen: page view, browser Back, Stamp, Return for correction, "Sent back" list, Manager delete. Its deploy run (rules tests + rules publish) passed.
