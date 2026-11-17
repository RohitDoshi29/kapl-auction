# Firebase Migration Guide

## Why Firebase?
- **No egress charges** (you pay for storage + operations, not bandwidth)
- **Higher free tier**: 100GB storage vs Supabase's 5GB
- **Real-time database** built-in
- **Better for live auctions**

## Migration Steps

### Phase 1: Export Data from Supabase
```bash
node scripts/export-supabase-data.mjs
```
This creates `supabase-export-TIMESTAMP.json` with all your data.

### Phase 2: Create Firebase Project
1. Go to https://console.firebase.google.com
2. Click "Add project" → Name it "KAPL-Auction"
3. Enable Google Analytics (optional)
4. Create project
5. Go to Project Settings → Service Accounts → Generate new private key
6. Save as `.env.firebase` (DO NOT COMMIT)

### Phase 3: Install Firebase Dependencies
```bash
npm install firebase firebase-admin
```

### Phase 4: Run Migration Script
```bash
node scripts/migrate-to-firebase.mjs --input supabase-export-TIMESTAMP.json
```

### Phase 5: Update Code (Phase by Phase)
- Phase A: Authentication (AuthContext.tsx)
- Phase B: Database reads/writes (all .from() calls)
- Phase C: Real-time subscriptions
- Phase D: Testing

## Schema Mapping

### Supabase → Firebase Collections

```
tournaments/
├── kapl-3-mens
│   ├── name
│   ├── category
│   ├── status
│   └── ...

teams/
├── a1
│   ├── name
│   ├── tournament_id
│   ├── players[]
│   └── ...

players/
├── p_xxx
│   ├── name
│   ├── tournament_id
│   ├── role
│   └── ...

auction_state/
├── kapl-3-mens
│   ├── current_player_id
│   ├── current_bid
│   └── ...

auction_bids/
├── bid_xxx
│   ├── tournament_id
│   ├── player_id
│   ├── bid_amount
│   └── ...

user_roles/
├── user_id
│   ├── role
│   └── ...
```

## Breaking Changes
1. No RLS (use custom security rules instead)
2. No complex PostgreSQL triggers (use Cloud Functions)
3. No `.select()` optimization (Firebase is document-based)
4. Real-time listeners use `.onSnapshot()` instead of `.on()`

## Rollback Plan
If issues occur:
1. Keep Supabase running for 48 hours
2. Sync reads from both (Firebase primary, Supabase fallback)
3. Can revert by switching client back to Supabase

## Current Status
- [ ] Data exported
- [ ] Firebase project created
- [ ] Migration script run
- [ ] AuthContext updated
- [ ] Database queries updated
- [ ] Real-time subscriptions updated
- [ ] Tested in staging
- [ ] Deployed to production
