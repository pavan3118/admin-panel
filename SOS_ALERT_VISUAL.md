# SOS Alert Visual Guide - Recent Triggers Only

## 🔔 Alert Behavior

```
┌─────────────────────────────────────────────────────────────┐
│              RED BLINKING ALERT LOGIC                       │
└─────────────────────────────────────────────────────────────┘

                    Current Time: 2:30:00 PM
                           │
                           ↓
        ┌──────────────────┴──────────────────┐
        │  Check Event Creation Time          │
        └──────────────────┬──────────────────┘
                           │
        ┌──────────────────┴──────────────────┐
        │  Calculate Time Difference          │
        │  Difference = Now - Created At      │
        └──────────────────┬──────────────────┘
                           │
        ┌──────────────────┴──────────────────┐
        │  Is Difference <= 2 minutes?        │
        └──────────────────┬──────────────────┘
                           │
                  ┌────────┴────────┐
                  │                 │
                 YES               NO
                  │                 │
                  ↓                 ↓
        ┌─────────────────┐  ┌─────────────────┐
        │  🚨 SHOW ALERT  │  │  ⏭️ SKIP ALERT  │
        │  Red Blinking   │  │  Silent Process │
        │  Notification   │  │  No Notification│
        └─────────────────┘  └─────────────────┘
```

## ⏱️ Time-Based Filtering

```
Timeline (Current Time: 2:30:00 PM)
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1:00 PM                2:00 PM                3:00 PM
   │                      │                      │
   │                      │                      │
   │                      │    ┌─────────────┐   │
   │                      │    │   ALERT     │   │
   │                      │    │   WINDOW    │   │
   │                      │    │  (2 min)    │   │
   │                      │    └─────────────┘   │
   │                      │         2:28 - 2:30  │
   │                      │              ↑       │
   ▼                      ▼              NOW     ▼
   
❌ Too Old              ❌ Old          ✅ Recent
(No Alert)             (No Alert)      (Show Alert)
```

## 📊 Event Classification

```
╔════════════════════════════════════════════════════════════╗
║                    EVENT TIMELINE                          ║
╠════════════════════════════════════════════════════════════╣
║                                                            ║
║  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  ║
║                                                            ║
║  ←─────────────────────┬──────────┬───────────→           ║
║                        │          │                        ║
║    HISTORICAL DATA     │  RECENT  │  NOW                  ║
║    (>2 minutes old)    │(≤2 min)  │                       ║
║                        │          │                        ║
║  ❌ No Alert           │ ✅ Alert │                        ║
║  📋 Silent Process     │ 🚨 Notify│                        ║
║                        │          │                        ║
╚════════════════════════════════════════════════════════════╝
```

## 🎯 Decision Flow

```
New SOS Event Detected
        │
        ↓
   ┌─────────────────┐
   │ Event Status    │
   │ = "active"?     │
   └────────┬────────┘
            │
        YES │ NO → Skip
            ↓
   ┌─────────────────┐
   │ Has Valid       │
   │ Coordinates?    │
   └────────┬────────┘
            │
        YES │ NO → Skip
            ↓
   ┌─────────────────┐
   │ Already         │
   │ Processed?      │
   └────────┬────────┘
            │
         NO │ YES → Skip
            ↓
   ┌─────────────────┐
   │ Created Within  │
   │ Last 2 Min?     │   ← ✅ NEW FILTER
   └────────┬────────┘
            │
       ┌────┴────┐
       │         │
      YES       NO
       │         │
       ↓         ↓
   🚨 SHOW    ⏭️ SKIP
    ALERT      ALERT
```

## 🔴 Red Blinking Alert UI

### When Alert Shows
```
┌─────────────────────────────────────────────────┐
│  🚨 NEW SOS TRIGGER!                            │
│                                                 │
│  Medical Emergency - John Doe                  │
│  Priority: HIGH                                │
│                                                 │
│  [📍 View Trigger] [👁️ OK] [❌ Dismiss]        │
└─────────────────────────────────────────────────┘
     ▲
     │
     └─ Only shows for events <2 minutes old
```

### When Alert Does NOT Show
```
(No visible alert - event processed silently)

Console:
📋 Skipping old trigger (15.7 min old): Medical Emergency
```

## 📈 Example Scenarios

### Scenario A: Real-Time Emergency
```
┌──────────────────────────────────────┐
│ Time: 2:30:00 PM                     │
│ Event Created: 2:29:45 PM            │
│ Age: 15 seconds                      │
│                                      │
│ ✅ RESULT: SHOW RED ALERT            │
│                                      │
│ 🚨 Blinking red notification appears │
│ 🔔 Sound/vibration (if enabled)      │
│ 📍 Map auto-focuses to location      │
└──────────────────────────────────────┘
```

### Scenario B: Recent But Delayed
```
┌──────────────────────────────────────┐
│ Time: 2:30:00 PM                     │
│ Event Created: 2:28:30 PM            │
│ Age: 1.5 minutes (90 seconds)        │
│                                      │
│ ✅ RESULT: SHOW RED ALERT            │
│                                      │
│ 🚨 Still considered "recent"         │
│ 🔔 Notification appears              │
│ 📍 Map focus enabled                 │
└──────────────────────────────────────┘
```

### Scenario C: Slightly Old
```
┌──────────────────────────────────────┐
│ Time: 2:30:00 PM                     │
│ Event Created: 2:27:30 PM            │
│ Age: 2.5 minutes (150 seconds)       │
│                                      │
│ ❌ RESULT: NO ALERT                  │
│                                      │
│ 📋 Marked as processed silently      │
│ 🔇 No notification shown             │
│ 📊 Still visible in SOS list         │
└──────────────────────────────────────┘
```

### Scenario D: Historical Data
```
┌──────────────────────────────────────┐
│ Time: 2:30:00 PM                     │
│ Event Created: 1:15:00 PM            │
│ Age: 75 minutes                      │
│                                      │
│ ❌ RESULT: NO ALERT                  │
│                                      │
│ 📚 Old historical trigger            │
│ 🔇 No notification                   │
│ 📊 Available in SOS History          │
└──────────────────────────────────────┘
```

## 🎨 Visual Indicators

### Active Event (Recent - Shows Alert)
```
╔═══════════════════════════════════╗
║  🚨 SOS TRIGGER                   ║
║  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  ║
║                                   ║
║  Status: 🔴 ACTIVE (NEW!)         ║
║  Created: 23s ago ← ✅ Recent     ║
║                                   ║
║  🔔 Alert: SHOWN                  ║
║  🗺️ Map: Auto-focused             ║
║  🔊 Sound: Enabled                ║
╚═══════════════════════════════════╝
```

### Active Event (Old - No Alert)
```
╔═══════════════════════════════════╗
║  ⚠️ SOS TRIGGER                   ║
║  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  ║
║                                   ║
║  Status: 🟡 ACTIVE (old)          ║
║  Created: 15m ago ← ❌ Too old    ║
║                                   ║
║  🔕 Alert: SKIPPED                ║
║  📋 Listed: Available             ║
║  🔇 Sound: Disabled               ║
╚═══════════════════════════════════╝
```

## 🔄 System Behavior Matrix

```
┌─────────────┬──────────┬──────────┬──────────┬───────────┐
│   Event Age │  Alert   │  Sound   │  Focus   │   List    │
├─────────────┼──────────┼──────────┼──────────┼───────────┤
│   0-30s     │    ✅    │    ✅    │    ✅    │     ✅    │
│  30s-1m     │    ✅    │    ✅    │    ✅    │     ✅    │
│   1m-2m     │    ✅    │    ✅    │    ✅    │     ✅    │
│   2m-5m     │    ❌    │    ❌    │    ❌    │     ✅    │
│  5m-1hr     │    ❌    │    ❌    │    ❌    │     ✅    │
│   >1hr      │    ❌    │    ❌    │    ❌    │     ✅    │
└─────────────┴──────────┴──────────┴──────────┴───────────┘

Legend:
✅ = Active/Enabled
❌ = Disabled/Skipped
```

## 📱 User Experience

### Before Filter
```
User Opens Dashboard
        │
        ↓
   ┌─────────────────┐
   │ Load All Active │
   │ SOS Events      │
   └────────┬────────┘
            │
            ↓
   ┌─────────────────┐
   │ 🚨 ALERT! x 15  │  ← 😫 Overwhelming
   │ (All events)    │
   └─────────────────┘
            │
            ↓
   User confused about
   which are actually new
```

### After Filter
```
User Opens Dashboard
        │
        ↓
   ┌─────────────────┐
   │ Load All Active │
   │ SOS Events      │
   └────────┬────────┘
            │
            ↓
   ┌─────────────────┐
   │ Filter by Age   │
   │ (≤2 minutes)    │
   └────────┬────────┘
            │
            ↓
   ┌─────────────────┐
   │ 🚨 ALERT! x 2   │  ← 😊 Manageable
   │ (Recent only)   │
   └─────────────────┘
            │
            ↓
   User knows exactly
   which are new emergencies
```

## ✨ Summary

```
╔══════════════════════════════════════════════════════════╗
║           RED BLINKING ALERT - SMART FILTERING           ║
╠══════════════════════════════════════════════════════════╣
║                                                          ║
║  ✅ Shows: Real-time triggers (≤2 minutes old)           ║
║  ❌ Hides: Historical data (>2 minutes old)              ║
║                                                          ║
║  🎯 Result: Clear signal for NEW emergencies             ║
║  🚀 Benefit: Better admin experience                     ║
║                                                          ║
╚══════════════════════════════════════════════════════════╝
```
