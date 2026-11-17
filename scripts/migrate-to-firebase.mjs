import admin from 'firebase-admin';
import fs from 'fs';
import path from 'path';

// Parse command line args
const args = process.argv.slice(2);
const inputIndex = args.indexOf('--input');
if (inputIndex === -1) {
  console.error('❌ Usage: node migrate-to-firebase.mjs --input <export-file.json>');
  process.exit(1);
}
const inputFile = args[inputIndex + 1];

if (!fs.existsSync(inputFile)) {
  console.error(`❌ File not found: ${inputFile}`);
  process.exit(1);
}

// Initialize Firebase Admin
try {
  const serviceAccount = JSON.parse(fs.readFileSync('.env.firebase', 'utf-8'));
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
} catch (err) {
  console.error('❌ Firebase initialization failed. Make sure .env.firebase exists.');
  console.error('   Instructions in FIREBASE-MIGRATION.md');
  process.exit(1);
}

const db = admin.firestore();

async function migrateData() {
  try {
    console.log('📥 Loading export data...');
    const data = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));

    console.log('\n🔥 Starting Firebase migration...\n');

    // Batch operations for efficiency
    let batch = db.batch();
    let writeCount = 0;
    const BATCH_SIZE = 500;

    // 1. Migrate tournaments
    if (data.tournaments?.length) {
      console.log(`🏆 Migrating ${data.tournaments.length} tournaments...`);
      for (const tournament of data.tournaments) {
        const ref = db.collection('tournaments').doc(tournament.id);
        batch.set(ref, {
          ...tournament,
          _migrated: true,
          _migratedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        writeCount++;
        if (writeCount % BATCH_SIZE === 0) {
          await batch.commit();
          batch = db.batch();
        }
      }
    }

    // 2. Migrate teams
    if (data.teams?.length) {
      console.log(`🏟️  Migrating ${data.teams.length} teams...`);
      for (const team of data.teams) {
        const ref = db.collection('teams').doc(team.id);
        batch.set(ref, {
          ...team,
          _migrated: true,
          _migratedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        writeCount++;
        if (writeCount % BATCH_SIZE === 0) {
          await batch.commit();
          batch = db.batch();
        }
      }
    }

    // 3. Migrate players
    if (data.players?.length) {
      console.log(`🏏 Migrating ${data.players.length} players...`);
      for (const player of data.players) {
        const ref = db.collection('players').doc(player.id);
        batch.set(ref, {
          ...player,
          _migrated: true,
          _migratedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        writeCount++;
        if (writeCount % BATCH_SIZE === 0) {
          await batch.commit();
          batch = db.batch();
        }
      }
    }

    // 4. Migrate auction state
    if (data.auctionState?.length) {
      console.log(`🎯 Migrating ${data.auctionState.length} auction states...`);
      for (const state of data.auctionState) {
        const ref = db.collection('auction_state').doc(state.tournament_id);
        batch.set(ref, {
          ...state,
          _migrated: true,
          _migratedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        writeCount++;
        if (writeCount % BATCH_SIZE === 0) {
          await batch.commit();
          batch = db.batch();
        }
      }
    }

    // 5. Migrate auction bids
    if (data.auctionBids?.length) {
      console.log(`💰 Migrating ${data.auctionBids.length} auction bids...`);
      for (const bid of data.auctionBids) {
        const ref = db.collection('auction_bids').doc(bid.id);
        batch.set(ref, {
          ...bid,
          _migrated: true,
          _migratedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        writeCount++;
        if (writeCount % BATCH_SIZE === 0) {
          await batch.commit();
          batch = db.batch();
        }
      }
    }

    // 6. Migrate user roles
    if (data.userRoles?.length) {
      console.log(`👥 Migrating ${data.userRoles.length} user roles...`);
      for (const role of data.userRoles) {
        const ref = db.collection('user_roles').doc(role.user_id);
        batch.set(ref, role, { merge: true });
        writeCount++;
        if (writeCount % BATCH_SIZE === 0) {
          await batch.commit();
          batch = db.batch();
        }
      }
    }

    // Final batch commit
    if (writeCount % BATCH_SIZE !== 0) {
      await batch.commit();
    }

    console.log(`\n✅ Migration complete!`);
    console.log(`📊 Total records migrated: ${writeCount}`);
    console.log('\n📋 Next steps:');
    console.log('1. Update AuthContext.tsx to use Firebase Auth');
    console.log('2. Update database queries to use Firebase Firestore');
    console.log('3. Test thoroughly before deploying to production');

  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    process.exit(1);
  } finally {
    await admin.app().delete();
  }
}

migrateData();
