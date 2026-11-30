import { initializeApp } from 'firebase/app';
import { getFirestore, doc, writeBatch } from 'firebase/firestore';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import fs from 'fs';

const firebaseConfig = {
  apiKey: process.env.VITE_FIREBASE_API_KEY || 'AIzaSyDzBwWEYjjShEdC0hANMVoJF4fjNUbZKqs',
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || 'kapl-auction.firebaseapp.com',
  projectId: process.env.VITE_FIREBASE_PROJECT_ID || 'kapl-auction',
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || 'kapl-auction.firebasestorage.app',
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '957767429995',
  appId: process.env.VITE_FIREBASE_APP_ID || '1:957767429995:web:0e945f13c430ad9a7c262e',
};

const args = process.argv.slice(2);
const getArg = (flag) => {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
};

const inputFile = getArg('--input');
const adminEmail = getArg('--email') || process.env.FIREBASE_ADMIN_EMAIL;
const adminPassword = getArg('--password') || process.env.FIREBASE_ADMIN_PASSWORD;
const databaseId = getArg('--db') || process.env.VITE_FIREBASE_DATABASE_ID || 'default';

if (!inputFile || !fs.existsSync(inputFile)) {
  console.error('❌ Usage: node scripts/migrate-via-web.mjs --input <export-file.json> [--email <admin-email> --password <pass>] [--db <database-id>]');
  process.exit(1);
}

function cleanDoc(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function inferAgeGroup(player) {
  if (player.age_group || player.ageGroup) return player.age_group || player.ageGroup;
  if (player.tournament_id === 'kapl-3-womens' || player.gender === 'female') return 'womens';
  return 'mens';
}

async function commitInChunks(db, ops) {
  let written = 0;
  for (let i = 0; i < ops.length; i += 450) {
    const batch = writeBatch(db);
    for (const { col, id, data } of ops.slice(i, i + 450)) {
      batch.set(doc(db, col, id), cleanDoc(data), { merge: true });
      written++;
    }
    await batch.commit();
  }
  return written;
}

async function migrateData() {
  try {
    console.log(`🔥 Initializing Firebase (database: ${databaseId})...`);
    const app = initializeApp(firebaseConfig);
    const db = getFirestore(app, databaseId);
    const auth = getAuth(app);

    if (adminEmail && adminPassword) {
      console.log(`🔐 Signing in as ${adminEmail}...`);
      await signInWithEmailAndPassword(auth, adminEmail, adminPassword);
      console.log('✅ Authenticated\n');
    }

    console.log('📥 Loading export data...');
    const data = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));

    const ops = [];

    if (data.tournaments?.length) {
      console.log(`🏆 Queuing ${data.tournaments.length} tournaments...`);
      for (const tournament of data.tournaments) {
        ops.push({ col: 'tournaments', id: String(tournament.id), data: tournament });
      }
    }

    if (data.teams?.length) {
      console.log(`🏟️  Queuing ${data.teams.length} teams...`);
      for (const team of data.teams) {
        ops.push({ col: 'teams', id: String(team.id), data: team });
      }
    }

    if (data.players?.length) {
      console.log(`🏏 Queuing ${data.players.length} players...`);
      for (const player of data.players) {
        ops.push({
          col: 'players',
          id: String(player.id),
          data: {
            ...player,
            age_group: inferAgeGroup(player),
            gender: player.gender || (player.tournament_id === 'kapl-3-womens' ? 'female' : 'male'),
          },
        });
      }
    }

    if (data.auctionState?.length) {
      console.log(`🎯 Queuing ${data.auctionState.length} auction states...`);
      for (const state of data.auctionState) {
        const docId = String(state.tournament_id || state.id);
        ops.push({ col: 'auction_state', id: docId, data: state });
      }
    }

    if (data.auctionBids?.length) {
      console.log(`💰 Queuing ${data.auctionBids.length} auction bids...`);
      for (const bid of data.auctionBids) {
        ops.push({ col: 'auction_bids', id: String(bid.id), data: bid });
      }
    }

    if (data.userRoles?.length) {
      console.log(`👥 Queuing ${data.userRoles.length} user roles...`);
      for (const role of data.userRoles) {
        const normalizedEmail = role.email ? String(role.email).toLowerCase().trim() : null;
        const docId = normalizedEmail || (role.user_id ? String(role.user_id) : String(role.id));
        ops.push({
          col: 'user_roles',
          id: docId,
          data: {
            ...role,
            email: normalizedEmail,
          },
        });
      }
    }

    console.log('\n🚀 Committing batches to Firestore...');
    const totalRecords = await commitInChunks(db, ops);

    console.log(`\n✅ Migration Complete!`);
    console.log(`📊 Total records migrated: ${totalRecords}`);
    process.exit(0);
  } catch (error) {
    console.error('❌ Migration failed:', error?.code || '', error?.message || error);
    if (String(error?.message || '').includes('does not exist') || error?.code === 'not-found') {
      console.error(`👉 Check that Firestore database "${databaseId}" exists in Firebase Console: https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore`);
    }
    process.exit(1);
  }
}

migrateData();
