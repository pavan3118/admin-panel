# Admin Panel Live Stream — Verification

Orchestrator New is implemented as a **Supabase Edge Function** (`orchestrator-new`). This doc verifies what the admin panel needs for the live stream to work.

---

## 1. RTC metadata (room ID) — when admin opens Live SOS

### What admin panel does
- Calls **`orchestratorAPI.getSOSStreamInfo(sosId)`**.
- Implemented as either:
  - A **Supabase read** from `sos_sessions` for that `sos_id`, or
  - An **orchestrator action** `sos/stream-info` with body `{ sos_id }`.

### What orchestrator / DB provide

| Field     | Required | Example / format        | Used for                          |
|----------|----------|--------------------------|-----------------------------------|
| **sos_id** | Yes      | e.g. UUID                | Identify SOS                      |
| **room_id** | Yes      | `sos_<SOS_ID>`           | ZEGOCLOUD room ID; admin joins this room |
| **status**  | Optional | `ACTIVE`                 | Prefer to join only when session is active |

### Verification
- When a user **triggers** an SOS, the orchestrator creates/updates a row in **`sos_sessions`** with:
  - **sos_id** = that SOS's ID
  - **room_id** = ZEGOCLOUD room name: **`sos_<SOS_ID>`** (exactly; no suffix/timestamp)
- All inserts into `sos_sessions` set **room_id = getZegoRoomId(sos_id)** = `sos_<SOS_ID>`.
- Admin panel uses **room_id** from orchestrator/DB as-is (does not derive room names locally when using orchestrator data).

### getSOSStreamInfo
- **If admin reads from Supabase:**  
  Query `sos_sessions` where `sos_id = <sosId>`. Use **room_id** from the row (format `sos_<SOS_ID>`).
- **If admin calls orchestrator:**  
  POST with **action**: `sos/stream-info` (or `sos/stream-info` in event), body: `{ sos_id }`.  
  Response **data** includes: **sos_id**, **room_id**, **roomId**, **streamId**, **rtc_backend**, **token_endpoint**. Use **data.room_id** (or **data.roomId**).

---

## 2. ZEGOCLOUD token — when admin joins the room

### What admin panel does
- Calls **`orchestratorAPI.getZegoToken(sosId, userId)`**.
- Sends **POST** to Orchestrator New:
  - **Endpoint:** same orchestrator-new base URL (e.g. `https://<project>.supabase.co/functions/v1/orchestrator-new`).
  - **Body (JSON):**
    ```json
    {
      "action": "rtc/zego/token",
      "event": "rtc/zego/token",
      "userId": "<admin_user_id>",
      "role": "admin",
      "sosId": "<SOS_ID>"
    }
    ```

### What orchestrator does
- Handles **action** (or **event**) **`rtc/zego/token`** (and **`get_zego_token`**).
- Uses **sosId**, **userId**, **role** to decide which ZEGOCLOUD room/token to issue.
- Generates a token for that room and user (ZEGOCLOUD token04).
- Responds with **HTTP 200** and JSON containing the token.

### Response shape (supported)
Orchestrator returns the **preferred** form:

| Form              | Example                          | Supported |
|-------------------|----------------------------------|-----------|
| **token** (top-level) | `{ "token": "<kit_token>", "expiresAt": 1234567890 }` | Yes (current) |
| kitToken          | `{ "kitToken": "<kit_token>" }`  | No (use **token**) |
| data.token        | `{ "data": { "token": "<kit_token>" } }` | No (use **token**) |

Admin panel reads **`token`** from the response. **`expiresAt`** (Unix timestamp) is also returned.

### Verification
- Orchestrator implements POST handler for **rtc/zego/token** (action or event).
- Request body is read as above: **userId**, **role**, **sosId** (camelCase or snake_case).
- Response is JSON and includes **token** at top level (and **expiresAt**).
- Token is valid for the same ZEGOCLOUD room as **room_id** from **sos_sessions** (same app/project as user app).

---

## 3. CORS and auth

### CORS
- Orchestrator-new Edge Function allows:
  - **Origin:** `*` (all origins). To restrict to admin panel only, set `Access-Control-Allow-Origin` to e.g. `http://localhost:8081` or `https://your-admin-domain.com` in deployment/config.
  - **Methods:** **POST**, **GET**, **OPTIONS**.
  - **Headers:** **Content-Type**, **Authorization** (and **authorization**, **content-type**).

### Auth
- If the admin panel sends an **Authorization** header (Supabase session JWT), the orchestrator accepts it (optional auth checks). It does **not** require the JWT to generate the ZEGO token; token is generated from **userId**, **role**, **sosId** in the body.

---

## 4. End-to-end checklist (live stream)

| Check | Status |
|-------|--------|
| SOS session exists when user triggers SOS | Row in **sos_sessions** with correct **sos_id** and **room_id** = ZEGOCLOUD room name (`sos_<SOS_ID>`). |
| getSOSStreamInfo(sosId) returns that session | Admin gets **room_id** from orchestrator/DB; no local derivation of room name. |
| Orchestrator exposes **rtc/zego/token** | POST, body: **userId**, **role**, **sosId**; admin sends **action** (and optionally **event**) **rtc/zego/token**. |
| Token response format | JSON with **token** (and **expiresAt**) at top level. |
| Token is for the same room | Token's room = **room_id** from **sos_sessions** (same ZEGOCLOUD app as user app). |
| User app uses same room | User app joins ZEGOCLOUD room **sos_<SOS_ID>** and publishes; admin (viewer) joins same room. |
| CORS | Orchestrator allows admin panel origin and POST. |

---

## 5. Quick test (Supabase Edge Function)

Replace `<PROJECT_REF>`, `<ANON_OR_SERVICE_KEY>`, `<SOS_ID>`, `<ADMIN_USER_ID>` with real values.

**1. getSOSStreamInfo (orchestrator action)**
```bash
curl -s -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/orchestrator-new" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ANON_OR_SERVICE_KEY>" \
  -H "apikey: <ANON_OR_SERVICE_KEY>" \
  -d '{"action":"sos/stream-info","sos_id":"<SOS_ID>"}'
```
Expect: `data.room_id` = `sos_<SOS_ID>` (or equivalent), `data.sos_id`, `status`, etc.

**2. Get ZEGO token (admin panel style)**
```bash
curl -s -X POST "https://<PROJECT_REF>.supabase.co/functions/v1/orchestrator-new" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ANON_OR_SERVICE_KEY>" \
  -H "apikey: <ANON_OR_SERVICE_KEY>" \
  -d '{"action":"rtc/zego/token","event":"rtc/zego/token","userId":"<ADMIN_USER_ID>","role":"admin","sosId":"<SOS_ID>"}'
```
Expect: `{ "token": "<string>", "expiresAt": <number> }`.

**3. Direct read from sos_sessions (Supabase client)**
If admin uses Supabase read instead of orchestrator action:
```sql
SELECT sos_id, room_id, status FROM sos_sessions WHERE sos_id = '<SOS_ID>';
```
Expect: **room_id** = `sos_<SOS_ID>`.
