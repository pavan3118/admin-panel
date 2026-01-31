# Admin Panel – Why Everything Shows Null/Zero (Root Cause Analysis)

This document explains why admin dashboards show empty or zero data and what fixes apply.

---

## 1. Dashboards and Their Data Sources

| Dashboard | Location | Data source | Table(s) |
|-----------|----------|-------------|----------|
| **Main dashboard** | `pages/admin/dashboard.tsx` | SOS events, responders, hospitals | `sos_alerts`, `responders` (+ `users` join), hospitals |
| **Realtime SOS** | `RealtimeSOSDashboard.tsx` | Active SOS alerts, stats | `sos_alerts` via `SOSDataService.fetchActiveSOSAlerts()` |
| **WebRTC / Live Stream** | `WebRTCPlayerDashboard.tsx` | Streams, alerts | `sos_sessions`, `sos_alerts`, `sos_media` |
| **SOS History** | `SOSHistoryDashboard.tsx`, `sos-history-dashboard.tsx` | All/past alerts | `sos_alerts` via `SOSDataService.fetchAllSOSAlerts()` |
| **SOS Report** | `SOSReportDashboard.tsx` | Resolved events | `sos_alerts` via `SOSDataService.getResolvedSOSEvents()` |
| **Emergency Mission** | `EmergencyMissionDashboard.tsx` | Active events | `sos_alerts` via `SOSDataService.getActiveSOSEvents()` |
| **Debug** | `DebugDashboard.tsx` | Test queries | `sos_alerts`, orchestrator |

All of these ultimately depend on:

- **`sos_alerts`** (SOS events)
- **`sos_sessions`** (MediaSoup/WebRTC streams)
- **`responders`** (often with **`users`** join)
- **`users`** (for enriching alerts and responder names)

---

## 2. Root Causes of Null/Zero Data

### A. Supabase RLS infinite recursion (main cause)

**Symptom:**  
`500 Internal Server Error` and errors like:

- `infinite recursion detected in policy for relation "users"`
- `infinite recursion detected in policy for relation "sos_alerts"`

**What happens:**

1. **`sos_alerts`**  
   - Any query to `sos_alerts` (e.g. from `SOSDataService.fetchAllSOSAlerts()` or `fetchActiveSOSAlerts()`) is evaluated against RLS.  
   - If the policy for `sos_alerts` (or a policy it calls) eventually references `sos_alerts` again, or triggers a chain that does, Postgres detects recursion and fails the query.  
   - Result: **all dashboards that use SOS alerts get no rows** → counts and lists are zero/empty.

2. **`sos_sessions`**  
   - `orchestratorAPI.getActiveSOSStreams()` and `getSOSStreamInfo()` query `sos_sessions` only (no `users` join in app code).  
   - If the RLS policy on `sos_sessions` references **`users`**, and the policy on **`users`** references `sos_sessions` (or another table that leads back), you get “infinite recursion for relation users”.  
   - Result: **WebRTC / Live Stream dashboard** gets no sessions → “Available Streams” and related data are empty.

3. **`users`**  
   - Used when:
     - Enriching alerts: `SOSDataService.enrichAlertsWithUserData()` does `supabase.from('users').select(...).in('id', userIds)`.
     - Responders: `responderDataService` queries `responders` with `users:user_id (...)`.
   - If the RLS policy on `users` is recursive (e.g. checks `sos_alerts` or `sos_sessions`, which in turn check `users`), any query touching `users` can fail with recursion.  
   - Result:  
     - Enrichment can fail → alerts may still load but **without user names/details**.  
     - Responder query can fail → **0 responders** on main dashboard.

**Conclusion:**  
The **single main reason** “everything is zero” is **Supabase RLS policies** that introduce recursion (table A → table B → … → A, or similar cycles). The app code does not create this; it comes from how policies are defined in the Supabase project.

---

### B. Missing / wrong columns in queries

**Symptom:**  
e.g. `column users_1.first_name does not exist` (or similar).

**What happened:**  
- `responderDataService` was selecting `first_name` and `last_name` from the `users` join.  
- In your schema, `users` may not have those columns (or they are under another alias/table), so the query failed.  
- Result: **responders query failed** → 0 responders, “No available responders”.

**Fix applied in code:**  
- Removed `first_name` and `last_name` from the `users:user_id (...)` select in responder queries.  
- Added a fallback that loads responders **without** the `users` join if the main query fails (e.g. RLS or column errors).

---

### C. Missing methods on SOSDataService (fixed in code)

**Symptom:**  
- **Emergency Mission** and **SOS Report** dashboards showed no data (or only after errors).  
- They were calling `SOSDataService.getActiveSOSEvents()` and `SOSDataService.getResolvedSOSEvents()`, which **did not exist** on `SOSDataService`.

**What happened:**  
- At runtime, `SOSDataService.getActiveSOSEvents` / `getResolvedSOSEvents` are undefined → call throws → catch blocks set missions/reports to `[]`.  
- So even when `sos_alerts` was fine, these two dashboards would still show null/zero.

**Fix applied in code:**  
- Implemented:
  - `SOSDataService.getActiveSOSEvents()` → uses `fetchActiveSOSAlerts()` and returns event-shaped objects.
  - `SOSDataService.getResolvedSOSEvents()` → uses `fetchResolvedSOSAlerts()` and returns event-shaped objects.

---

## 3. Data Flow Summary (Why zeros appear)

```
Main dashboard
  → SOSDataService.fetchActiveSOSAlerts()
      → fetchAllSOSAlerts() → supabase.from('sos_alerts')  ← RLS recursion → []
  → getRespondersWithLocations()
      → supabase.from('responders').select(..., users:user_id(...))  ← RLS or column error → []

Realtime SOS
  → SOSDataService.fetchActiveSOSAlerts()  ← same as above

WebRTC / Live Stream
  → orchestratorAPI.getActiveSOSStreams() → supabase.from('sos_sessions')  ← RLS recursion (users) → []
  → supabase.from('sos_alerts')  ← RLS recursion → []

SOS History / SOS Report / Emergency Mission
  → fetchAllSOSAlerts() or getResolvedSOSEvents() / getActiveSOSEvents()
  → all depend on sos_alerts (and optionally users)  ← RLS recursion → []
```

So:

- **If `sos_alerts` RLS is recursive** → every dashboard that reads SOS events gets **zero events**.
- **If `sos_sessions` or `users` RLS is recursive** → streams and/or responders (and sometimes user enrichment) get **zero or failed queries**.

---

## 4. What Was Fixed in the App (Resilience)

- **orchestratorAPI.getActiveSOSStreams()**  
  - On RLS error (e.g. 42P17): tries fallback query without status filter; if that also fails, returns `[]` instead of throwing.

- **SOSDataService.fetchAllSOSAlerts()**  
  - On RLS recursion error: returns `[]` and logs a clear warning instead of throwing.

- **SOSDataService.enrichAlertsWithUserData()**  
  - On `users` query error (including RLS recursion): returns alerts without user enrichment and logs a warning.

- **responderDataService.getRespondersWithLocations()**  
  - Removed `first_name` / `last_name` from the users join.  
  - On failure (RLS or “column does not exist”): fallback query without `users` join and return responders with basic fields.

- **WebRTCPlayerDashboard**  
  - When `sos_alerts` fails: still builds streams from MediaSoup sessions if `getActiveSOSStreams()` returns data.

- **SOSDataService**  
  - Added `getActiveSOSEvents()` and `getResolvedSOSEvents()` so Emergency Mission and SOS Report dashboards have valid data sources.

These changes prevent crashes and give you empty arrays or degraded data instead of broken UI, but **they do not fix the root cause**: recursive RLS still prevents real data from loading.

---

## 5. What You Must Fix in Supabase (To Get Real Data)

To actually fix null/zero data:

1. **Open Supabase Dashboard**  
   Project → **Authentication / Database** → **Policies** (or Table Editor → select table → RLS policies).

2. **For `sos_alerts`:**
   - Inspect every RLS policy that applies to `SELECT`.
   - Remove any policy that references `sos_alerts` again (directly or via another table), or that creates a cycle (e.g. `sos_alerts` → `users` → `sos_alerts`).
   - Ensure policies do not call functions or other tables that eventually query `sos_alerts` again.

3. **For `sos_sessions`:**
   - Same idea: ensure no policy creates a cycle.
   - If the policy references `users`, ensure the **`users`** policy does **not** reference `sos_sessions` (or anything that leads back to it).

4. **For `users`:**
   - Ensure no policy on `users` references `sos_alerts`, `sos_sessions`, or any chain that leads back to `users`.
   - Often “infinite recursion for relation users” comes from `users` policy checking another table that again checks `users`.

5. **Optional – service role for admin:**
   - If the admin panel is backend-only or uses a dedicated admin key, you can use the **service_role** key for these admin queries (bypasses RLS).  
   - Do **not** use service_role in frontend or public clients.

After fixing RLS (and ensuring no missing columns in queries), all dashboards that read from `sos_alerts`, `sos_sessions`, and `responders`/`users` should stop showing “everything zero” and display real data.

---

## 6. Quick Checklist

- [ ] Fix RLS on `sos_alerts` (no recursion).
- [ ] Fix RLS on `sos_sessions` and `users` (no cycle between them).
- [ ] Confirm `users` table has the columns you select (e.g. no `first_name`/`last_name` in join if not in schema).
- [ ] App-side: `getActiveSOSEvents` / `getResolvedSOSEvents` and responder fallbacks are already in place.

Once RLS is fixed in Supabase, the null data issue across admin dashboards should be resolved.
