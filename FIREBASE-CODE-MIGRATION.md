# Firebase Code Migration Guide

This guide shows exactly how to update each file from Supabase to Firebase.

## Import Changes

### Old (Supabase):
```typescript
import { supabase } from '@/integrations/supabase/client';
```

### New (Firebase):
```typescript
import { firebaseDB } from '@/integrations/firebase/db';
import { auth } from '@/integrations/firebase/client';
```

---

## File-by-File Migration

### 1. `src/contexts/AuthContext.tsx`

**Change 1: Import Firebase Auth**
```typescript
// Remove this:
import { supabase } from '@/integrations/supabase/client';

// Add this:
import { auth } from '@/integrations/firebase/client';
import { firebaseDB } from '@/integrations/firebase/db';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
```

**Change 2: Replace Supabase Auth with Firebase Auth**
```typescript
// OLD Supabase signup:
const { data: { user }, error } = await supabase.auth.signUp({
  email: trimmedEmail,
  password: password,
});

// NEW Firebase signup:
try {
  const { user } = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
  // Firebase auth is now set
} catch (error) {
  console.error('Signup failed:', error.message);
}
```

**Change 3: Replace user role queries**
```typescript
// OLD:
const { data: userData } = await supabase
  .from('user_roles')
  .select('role')
  .eq('user_id', userId)
  .single();

// NEW:
const { data: roleData } = await firebaseDB('user_roles')
  .eq('user_id', userId)
  .single();
```

---

### 2. `src/hooks/useAuction.ts`

**Change 1: Replace all `.from()` calls with `firebaseDB()`**

```typescript
// OLD:
const { data: stateData } = await supabase
  .from('auction_state')
  .select('*')
  .eq('tournament_id', tournamentId)
  .maybeSingle();

// NEW:
const { data: stateData } = await firebaseDB('auction_state')
  .select('id', 'tournament_id', 'current_player_id', 'current_bid', 
          'highest_bidder_team_id', 'status', 'timer_ends_at', 'updated_at')
  .eq('tournament_id', tournamentId)
  .maybeSingle();
```

**Change 2: Replace `.on()` real-time listeners**
```typescript
// OLD Supabase:
supabase
  .from('auction_bids')
  .on('INSERT', payload => {
    console.log('New bid:', payload.new);
  })
  .subscribe();

// NEW Firebase:
const unsubscribe = firebaseDB('auction_bids')
  .on('INSERT', (data) => {
    console.log('New bid:', data);
  }).unsubscribe;

// Call unsubscribe() when component unmounts
```

**Change 3: Replace insert operations**
```typescript
// OLD:
const { data } = await supabase
  .from('players')
  .insert(newPlayer)
  .select();

// NEW:
const result = await firebaseDB('players')
  .insert(newPlayer)
  .select();
const { data } = result;
```

---

### 3. `src/pages/OwnerDashboard.tsx`

```typescript
// OLD:
const { data: allTeamsData } = await supabase
  .from('teams')
  .select('*')
  .eq('tournament_id', activeTournamentId);

// NEW:
const { data: allTeamsData } = await firebaseDB('teams')
  .select('id', 'name', 'group', 'logo', 'primary_color', 'owner_email', 
          'owner_user_id', 'remaining_purse', 'initial_purse', 'max_squad_size')
  .eq('tournament_id', activeTournamentId)
  .select_query();
```

---

### 4. `src/contexts/TournamentContext.tsx`

```typescript
// OLD:
const { data } = await supabase
  .from('tournaments')
  .select('*')
  .order('category');

// NEW:
const { data } = await firebaseDB('tournaments')
  .select('id', 'name', 'category')
  .order('category')
  .select_query();
```

---

### 5. `src/pages/Settings.tsx`

```typescript
// OLD:
const { data: teamsData } = await supabase
  .from('teams')
  .select('*')
  .eq('tournament_id', activeTournamentId);

// NEW:
const { data: teamsData } = await firebaseDB('teams')
  .eq('tournament_id', activeTournamentId)
  .select_query();
```

---

## Common Query Patterns

### Get all records
```typescript
// OLD:
const { data } = await supabase.from('table').select('*');

// NEW:
const { data } = await firebaseDB('table').select_query();
```

### Get with filter
```typescript
// OLD:
const { data } = await supabase
  .from('table')
  .select('*')
  .eq('field', value);

// NEW:
const { data } = await firebaseDB('table')
  .eq('field', value)
  .select_query();
```

### Get single record
```typescript
// OLD:
const { data } = await supabase
  .from('table')
  .select('*')
  .single();

// NEW:
const { data } = await firebaseDB('table')
  .single();
```

### Get with ordering and limit
```typescript
// OLD:
const { data } = await supabase
  .from('table')
  .select('*')
  .order('created_at', { ascending: false })
  .limit(50);

// NEW:
const { data } = await firebaseDB('table')
  .order('created_at', { ascending: false })
  .limit(50)
  .select_query();
```

### Insert
```typescript
// OLD:
await supabase.from('table').insert(record).select();

// NEW:
const result = await firebaseDB('table')
  .insert(record)
  .select();
```

### Update
```typescript
// OLD:
await supabase
  .from('table')
  .update(values)
  .eq('id', id);

// NEW:
await firebaseDB('table')
  .eq('id', id)
  .update(values);
```

### Delete
```typescript
// OLD:
await supabase
  .from('table')
  .delete()
  .eq('id', id);

// NEW:
await firebaseDB('table')
  .eq('id', id)
  .delete();
```

---

## Real-time Subscriptions

### OLD Pattern (Supabase):
```typescript
const subscription = supabase
  .from('auction_bids')
  .on('*', (payload) => {
    console.log(payload.eventType, payload.new);
  })
  .subscribe();

// Cleanup:
subscription.unsubscribe();
```

### NEW Pattern (Firebase):
```typescript
const { unsubscribe } = firebaseDB('auction_bids')
  .on('*', (data) => {
    console.log('Event:', data);
  });

// Cleanup in useEffect return:
return () => unsubscribe();
```

---

## Authentication

### OLD Pattern (Supabase):
```typescript
const { data: { user } } = await supabase.auth.getUser();
const { data: { session } } = await supabase.auth.getSession();

supabase.auth.onAuthStateChanged((user) => {
  setUser(user);
});
```

### NEW Pattern (Firebase):
```typescript
const user = auth.currentUser; // Sync access
const idToken = await user.getIdToken(); // For API calls

onAuthStateChanged(auth, (user) => {
  setUser(user);
});
```

---

## Environment Variables

### Add to `.env` and `.env.production`:
```
VITE_FIREBASE_API_KEY=<from Firebase Console>
VITE_FIREBASE_AUTH_DOMAIN=<from Firebase Console>
VITE_FIREBASE_PROJECT_ID=<from Firebase Console>
VITE_FIREBASE_STORAGE_BUCKET=<from Firebase Console>
VITE_FIREBASE_MESSAGING_SENDER_ID=<from Firebase Console>
VITE_FIREBASE_APP_ID=<from Firebase Console>
```

---

## Testing the Migration

### Test checklist:
- [ ] User registration with Firebase Auth
- [ ] User login
- [ ] Fetch tournaments list
- [ ] Fetch teams for tournament
- [ ] Fetch players
- [ ] Create new player
- [ ] Update team data
- [ ] Real-time bid updates
- [ ] User role queries
- [ ] Admin functions

---

## Troubleshooting

### "Firebase not initialized"
Make sure `firebaseConfig` is set up in `.env` and Firebase is imported.

### "Real-time updates not working"
Use `.on()` with `.unsubscribe()` callback, not `.subscribe()`.

### "Data not saving"
Make sure to call `.select_query()` or `.single()` after building the query.

### "Type errors"
Check that firebaseDB wrapper has all methods - may need to extend.

---

## Rollback

If issues occur:
1. Revert to Supabase imports
2. Keep old database running in parallel
3. Can switch back anytime first 48 hours

```typescript
// Dual-write approach (if needed):
import { firebaseDB } from '@/integrations/firebase/db';
import { supabase } from '@/integrations/supabase/client'; // Fallback

// Read from Firebase, fallback to Supabase if error
const data = await firebaseDB('table')
  .select_query()
  .catch(() => supabase.from('table').select());
```

---

## Performance Tips

1. **Select only needed columns** - Firebase returns full documents
2. **Use `.limit()` for large collections** - Prevents huge downloads
3. **Batch operations** - Use batch writes for multiple updates
4. **Index queries** - Set up indexes in Firebase Console for filtered queries

---

## Need Help?

Refer to:
- FIREBASE-MIGRATION.md (setup guide)
- Firebase docs: https://firebase.google.com/docs/firestore
- React Firebase: https://firebase.google.com/docs/web

