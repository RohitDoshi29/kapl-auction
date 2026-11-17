import { initializeApp } from 'firebase/app';
import { getFirestore, collection, doc, setDoc, writeBatch } from 'firebase/firestore';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import fs from 'fs';

// Firebase config (same as .env)
const firebaseConfig = {
  apiKey: "AIzaSyDzBwWEYjjShEdC0hANMVoJF4fjNUbZKqs",
  authDomain: "kapl-auction.firebaseapp.com",
  projectId: "kapl-auction",
  storageBucket: "kapl-auction.firebasestorage.app",
  messagingSenderId: "957767429995",
  appId: "1:957767429995:web:0e945f13c430ad9a7c262e",
};

const args = process.argv.slice(2);
const inputIndex = args.indexOf('--input');
const inputFile = args[inputIndex + 1];

if (!inputFile || !fs.existsSync(inputFile)) {
  console.error('❌ Input file not found');
  process.exit(1);
}

async function migrateData() {
  try {
    console.log('🔥 Initializing Firebase...');
    const app = initializeApp(firebaseConfig);
    const db = getFirestore(app);

    console.log('📥 Loading export data...');
    const data = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));
    
    console.log('🚀 Starting migration...\n');

    let totalRecords = 0;

    // Migrate tournaments
    if (data.tournaments?.length) {
      console.log(`🏆 Uploading ${data.tournaments.length} tournaments...`);
      const batch = writeBatch(db);
      for (const tournament of data.tournaments) {
        const ref = doc(db, 'tournaments', tournament.id);
        batch.set(ref, tournament);
        totalRecords++;
      }
      await batch.commit();
    }

    // Migrate teams
    if (data.teams?.length) {
      console.log(`🏟️  Uploading ${data.teams.length} teams...`);
      const batch = writeBatch(db);
      for (const team of data.teams) {
        const ref = doc(db, 'teams', team.id);
        batch.set(ref, team);
        totalRecords++;
      }
      await batch.commit();
    }

    // Migrate players
    if (data.players?.length) {
      console.log(`🏏 Uploading ${data.players.length} players...`);
      const batch = writeBatch(db);
      for (const player of data.players) {
        const ref = doc(db, 'players', player.id);
        batch.set(ref, player);
        totalRecords++;
      }
      await batch.commit();
    }

    // Migrate auction state
    if (data.auctionState?.length) {
      console.log(`🎯 Uploading ${data.auctionState.length} auction states...`);
      const batch = writeBatch(db);
      for (const state of data.auctionState) {
        const ref = doc(db, 'auction_state', state.tournament_id);
        batch.set(ref, state);
        totalRecords++;
      }
      await batch.commit();
    }

    // Migrate auction bids
    if (data.auctionBids?.length) {
      console.log(`💰 Uploading ${data.auctionBids.length} auction bids...`);
      const batch = writeBatch(db);
      for (const bid of data.auctionBids) {
        const ref = doc(db, 'auction_bids', bid.id);
        batch.set(ref, bid);
        totalRecords++;
      }
      await batch.commit();
    }

    // Migrate user roles
    if (data.userRoles?.length) {
      console.log(`👥 Uploading ${data.userRoles.length} user roles...`);
      const batch = writeBatch(db);
      for (const role of data.userRoles) {
        const ref = doc(db, 'user_roles', role.user_id);
        batch.set(ref, role);
        totalRecords++;
      }
      await batch.commit();
    }

    console.log(`\n✅ Migration Complete!`);
    console.log(`📊 Total records migrated: ${totalRecords}`);

  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    process.exit(1);
  }
}

migrateData();
