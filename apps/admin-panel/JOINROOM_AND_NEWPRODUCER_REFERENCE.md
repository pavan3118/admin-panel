# Admin Panel: joinRoom + existingProducers + newProducer Reference

Reference for debugging "admin not consuming existing producers". All code is in the **admin panel** repo.

---

## File locations

| File | Path |
|------|------|
| WebSocket / joinRoom / newProducer | `apps/admin-panel/src/lib/services/mediasoupConsumerService.ts` |
| UI component that uses the service | `apps/admin-panel/src/components/admin/LiveStreamConsumer.tsx` |

---

## Pattern 1: Handling existingProducers (joinRoom response)

**File:** `mediasoupConsumerService.ts`  
**Method:** `joinRoom()` — after `device.load()` and `createRecvTransport()`.

### 1a) Normalize existingProducers (object → array)

```typescript
// Lines ~381-389
if (res?.existingProducers && !Array.isArray(res.existingProducers)) {
  console.warn('⚠️ ExistingProducers received as object, converting to array...');
  const producersObj = res.existingProducers;
  res.existingProducers = Object.keys(producersObj)
    .sort((a, b) => parseInt(a) - parseInt(b))
    .map(key => producersObj[key]);
  console.log('✅ Converted existingProducers to array, length:', res.existingProducers.length);
}
```

### 1b) Queue existing producers and consume first to trigger connect

```typescript
// Lines ~475-511
// Queue existing producers
const producers = res.existingProducers || [];
console.log('📦 Received', producers.length, 'existing producers');

for (const p of producers) {
  const producerId = p.producerId || p.id;
  const kind = p.kind;

  if (!this.consumedProducerIds.has(producerId)) {
    console.log('📦 Queuing existing producer:', kind, producerId);
    this.producerQueue.push({ producerId, kind, retryCount: 0 });
  }
}

// ✅ MANDATORY TRANSPORT LIFECYCLE (A):
// 1. createRecvTransport (done above)
// 2. transport.connect = triggered by first consume (bootstrap)
// 3. wait for connectionstatechange === 'connected'
// 4. THEN consume remaining producers (in connectionstatechange handler)

if (this.recvTransport) {
  this.enableVerboseWebRtcLogging();
  if (this.producerQueue.length > 0) {
    console.log(`🔥 Transport created with ${this.producerQueue.length} queued producers - consuming first to trigger ICE/DTLS`);
    const firstProducer = this.producerQueue.shift()!;
    console.log('🚀 Consuming first producer to trigger connect callback:', firstProducer.kind, firstProducer.producerId);
    this.consumeProducer(firstProducer.producerId, firstProducer.kind).catch(err => {
      console.error('❌ First consume failed:', err);
      this.producerQueue.unshift(firstProducer); // Re-queue on failure
    });
  } else {
    console.log('✅ Transport created, no producers queued yet (will trigger connect on first newProducer)');
  }
}
```

**Potential bug:** If server sends producer objects without `kind` (or with `type` instead of `kind`), `kind` is `undefined` and:
- Queue entry is `{ producerId, kind: undefined, retryCount: 0 }`.
- `consumeProducer(producerId, undefined)` can fail (expects `'audio' | 'video'`).
- **Fix:** Only queue items that have a valid `producerId` and `kind` (or normalize `p.type` → `kind`), and skip invalid entries.

---

## Pattern 2: Handling newProducer WebSocket event

**File:** `mediasoupConsumerService.ts`  
**Method:** `handleMessage(msg)`.

```typescript
// Lines ~238-273
if (msg.type === 'newProducer') {
  if (!msg.data || !msg.data.producerId || !msg.data.kind) {
    console.error('❌ Invalid newProducer message:', msg);
    return;
  }

  const producerId = msg.data.producerId;
  const kind = msg.data.kind;
  console.log('🆕 New producer available:', { producerId, kind });

  if (this.consumedProducerIds.has(producerId) || this.consumeProducers.has(producerId)) return;

  // 🔥 Consume immediately if transport is connected, otherwise consume first to trigger connect
  if (this.transportReady && this.recvTransport?.connectionState === 'connected') {
    console.log('📹 Consuming on newProducer (transport connected):', kind, producerId);
    this.consumeProducer(producerId, kind).catch(err => {
      console.error('❌ Consume on newProducer failed:', err);
      this.producerQueue.push({ producerId, kind, retryCount: 0 });
      this.consumeAllProducers().catch(e => console.error('❌ Error consuming queue:', e));
    });
    return;
  }

  // Queue producer
  this.producerQueue.push({ producerId, kind, retryCount: 0 });

  // 🔥 If this is the first producer and transport not connected yet, consume it to trigger connect callback
  if (this.recvTransport && !this.hasConnectCompleted && this.producerQueue.length === 1) {
    console.log('🚀 Consuming first producer to trigger DTLS connect:', kind, producerId);
    this.consumeProducer(producerId, kind).catch(err => {
      console.error('❌ First consume failed (will retry when connected):', err);
    });
  } else {
    console.log(`⏳ Queued producer ${producerId} - will consume when transport connects`);
  }
}
```

---

## Pattern 3: "Will trigger connect on first newProducer"

That log appears when **existingProducers is empty** (or none were queued):

```typescript
// Line ~510
console.log('✅ Transport created, no producers queued yet (will trigger connect on first newProducer)');
```

So if the server **does** send existingProducers but the admin still shows that message, either:
1. `res.existingProducers` is empty or missing, or
2. Every item was skipped (e.g. already in `consumedProducerIds`, or invalid shape so not queued), or
3. Server sends a different shape (e.g. `id`/`type` instead of `producerId`/`kind`) and we don’t normalize it.

---

## When transport becomes connected: process remaining queue

**File:** `mediasoupConsumerService.ts`  
**Where:** Inside the recvTransport `connectionstatechange` handler when `state === 'connected'`.

```typescript
// Lines ~785-792 (inside connectionstatechange handler)
queueProcessTimeout = setTimeout(() => {
  if (this.producerQueue.length > 0 && !this.processingQueue) {
    console.log(`📦 Transport connected, processing ${this.producerQueue.length} remaining queued producer(s)...`);
    this.processProducerQueue().catch(err => {
      console.error('❌ Error processing queue after connection:', err);
    });
  }
}, 0);
```

`processProducerQueue()` (lines ~1010-1070) only runs when:
- `this.recvTransport.connectionState === 'connected'`
- `this.transportReady === true`
- Queue is non-empty and not already processing.

---

## Flow summary

1. **joinRoom()**  
   - Normalize `res.existingProducers` (object → array if needed).  
   - For each producer: `producerId = p.producerId || p.id`, `kind = p.kind`; if not already consumed, push to `producerQueue`.  
   - If queue has items: **shift first**, call `consumeProducer(first)` to trigger DTLS connect.  
   - If queue is empty: log "will trigger connect on first newProducer".

2. **newProducer**  
   - Validate `msg.data.producerId` and `msg.data.kind`.  
   - If transport already connected: call `consumeProducer(producerId, kind)` (and on failure re-queue).  
   - Else: push to queue; if it’s the first producer and connect not done yet, call `consumeProducer` to trigger connect.

3. **connectionstatechange === 'connected'**  
   - Set `transportReady = true`, then `setTimeout(..., 0)` to call `processProducerQueue()` so remaining queued producers are consumed.

---

## LiveStreamConsumer.tsx (relevant usage)

The component does **not** handle joinRoom or newProducer directly. It:

- Creates `MediasoupConsumerService` with config (signaling URL, roomId, token).
- Calls `consumerService.connect()` then `consumerService.joinRoom()`.
- Registers callbacks: `onStream`, `onConsumer`, `onTransportState`, `onError`.

All joinRoom response and newProducer handling is inside **mediasoupConsumerService.ts** as above.

---

## Suggested fix if existingProducers are not consumed

1. **Log server payload**  
   Right after `const producers = res.existingProducers || [];` log `producers` (or at least one item) to confirm shape (e.g. `id` vs `producerId`, `kind` vs `type`).

2. **Normalize and validate before queueing**  
   When iterating existingProducers, only push if you have a valid `producerId` and `kind`:
   - `producerId = p.producerId ?? p.id`
   - `kind = p.kind ?? (p.type === 'audio' || p.type === 'video' ? p.type : null)`
   - If `!producerId || !kind` skip or log and skip.

3. **Ensure first consume runs**  
   If the first `consumeProducer(firstProducer.producerId, firstProducer.kind)` throws (e.g. bad kind), the first producer is re-queued but transport may never reach "connected" until a newProducer arrives. So validating/normalizing `kind` when queueing existingProducers avoids that.

Apply these in `mediasoupConsumerService.ts` in the existingProducers loop and the first-producer consume block.
