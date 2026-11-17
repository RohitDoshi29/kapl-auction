# Firebase Migration Status

## ✅ Completed Setup

### Data Export
- ✅ `scripts/export-supabase-data.mjs` - Exports all data from Supabase
- ✅ `scripts/migrate-to-firebase.mjs` - Imports data into Firebase

### Firebase Infrastructure
- ✅ `src/integrations/firebase/client.ts` - Firebase initialization
- ✅ `src/integrations/firebase/db.ts` - Firebase wrapper with Supabase-like API
- ✅ `.env.firebase.example` - Environment template
- ✅ `FIREBASE-MIGRATION.md` - Detailed migration guide

---

## 📋 Migration Checklist

### Phase 1: Data Migration (TODAY)
- [ ] Run: `node scripts/export-supabase-data.mjs`
- [ ] Create Firebase project: https://console.firebase.google.com
- [ ] Download service account key → save as `.env.firebase`
- [ ] Install Firebase: `npm install firebase firebase-admin`
- [ ] Run: `node scripts/migrate-to-firebase.mjs --input supabase-export-*.json`
- [ ] Verify data in Firebase Console

### Phase 2: Code Updates (BEFORE DEPLOYING)
Need to update these files to use Firebase instead of Supabase:

**High Priority (used heavily):**
- [ ] `src/hooks/useAuction.ts` - Replace all `.from()` calls
- [ ] `src/contexts/AuthContext.tsx` - Switch to Firebase Auth
- [ ] `src/pages/OwnerDashboard.tsx` - Update queries
- [ ] `src/contexts/TournamentContext.tsx` - Update queries

**Medium Priority:**
- [ ] `src/pages/Settings.tsx` - Update queries
- [ ] `src/pages/Health.tsx` - Update queries
- [ ] `src/components/auction/AddPlayerModal.tsx` - Update queries

**Real-time Subscriptions:**
- [ ] Replace `.on()` listeners with Firebase's `.onSnapshot()`
- [ ] Update real-time data in `src/lib/realtimeFallback.ts`

### Phase 3: Testing
- [ ] Test login with Firebase Auth
- [ ] Test player registration
- [ ] Test team management
- [ ] Test live auction with real-time bids
- [ ] Test exports/data downloads
- [ ] Test admin functions

### Phase 4: Deployment
- [ ] Update CI/CD pipelines (.github/workflows/)
- [ ] Update environment variables in hosting
- [ ] Deploy to staging first
- [ ] Monitor for errors (24 hours)
- [ ] Deploy to production
- [ ] Keep Supabase running for 48 hours (rollback plan)

---

## 🔄 API Changes Reference

### Reading Data

**Before (Supabase):**
```typescript
const { data } = await supabase
  .from('players')
  .select('id,name,role')
  .eq('tournament_id', id)
  .limit(100);
```

**After (Firebase):**
```typescript
const { data } = await firebaseDB('players')
  .select('id', 'name', 'role')
  .eq('tournament_id', id)
  .limit(100)
  .select_query();
```

### Real-time Updates

**Before (Supabase):**
```typescript
supabase
  .from('auction_bids')
  .on('*', (payload) => {
    console.log('Bid update:', payload.new);
  })
  .subscribe();
```

**After (Firebase):**
```typescript
firebaseDB('auction_bids')
  .on('*', (data) => {
    console.log('Bid update:', data);
  });
```

### Writing Data

**Before (Supabase):**
```typescript
await supabase
  .from('players')
  .insert({ name: 'John', role: 'batter' })
  .select();
```

**After (Firebase):**
```typescript
const result = await firebaseDB('players')
  .insert({ name: 'John', role: 'batter' })
  .select();
```

---

## ⚠️ Important Notes

1. **No egress charges** - Firebase charges only for storage + read/write operations
2. **Data is preserved** - All current auction data will be migrated
3. **Live users won't be affected** - The site will continue running during migration
4. **Firestore is document-oriented** - Not relational like PostgreSQL
5. **Security Rules** - Will need to be configured in Firebase Console

---

## 🆘 Troubleshooting

### Data Not Showing After Migration
```bash
# Check in Firebase Console:
# 1. Go to Firestore Database
# 2. Look for collections: tournaments, teams, players, etc.
# 3. Check if documents exist and have data
```

### Firebase API Key Not Working
```
Check .env file has VITE_FIREBASE_* variables
Restart dev server with: npm run dev
```

### Real-time Updates Not Working
```
Make sure to use .on() instead of .subscribe()
Firebase uses onSnapshot() under the hood
```

---

## 📞 Support
If you get stuck:
1. Check FIREBASE-MIGRATION.md for step-by-step guide
2. Consult Firebase docs: https://firebase.google.com/docs/firestore
3. Keep Supabase running as backup (can revert anytime)

---

## Timeline Estimate
- **Phase 1 (Data Migration)**: 15 minutes
- **Phase 2 (Code Updates)**: 2-4 hours
- **Phase 3 (Testing)**: 1-2 hours
- **Phase 4 (Deployment)**: 30 minutes
- **Total**: 4-7 hours

✅ All setup files created. Ready to start migration!
