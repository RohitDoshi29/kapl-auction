import admin from 'firebase-admin';
import fs from 'fs';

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

// Initialize Firebase Admin with service account
try {
  const serviceAccountPath = '.env.firebase';
  if (!fs.existsSync(serviceAccountPath)) {
    throw new Error('Service account file not found');
  }

  const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf-8'));
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id,
  });

  console.log('✅ Firebase initialized\n');
} catch (err) {
  console.error('❌ Firebase initialization failed:', err.message);
  process.exit(1);
}

const db = admin.firestore();

async function migrateData() {
  try {
    console.log('📥 Loading export data...');
    const data = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));

    console.log('🔥 Starting Firebase migration...\n');

    let writeCount = 0;
    const BATCH_SIZE = 500;
    let batch = db.batch();

    // 1. Migrate tournaments
    if (data.tournaments?.length) {
      console.log(`🏆 Migrating ${data.tournaments.length} tournaments...`);
      for (const tournament of data.tournaments) {
        const ref = db.collection('tournaments').doc(tournament.id);
        batch.set(ref, { ...tournament, _migrated: true, _migratedAt: new Date() });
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
        batch.set(ref, { ...team, _migrated: true, _migratedAt: new Date() });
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
        const ref = db.collection('players').doc(String(player.id));
        const ageGroup =
          player.age_group ||
          player.ageGroup ||
          (player.tournament_id === 'kapl-3-womens' || player.gender === 'female' ? 'womens' : 'mens');
        batch.set(
          ref,
          {
            ...player,
            age_group: ageGroup,
            gender: player.gender || (player.tournament_id === 'kapl-3-womens' ? 'female' : 'male'),
            _migrated: true,
            _migratedAt: new Date(),
          },
          { merge: true }
        );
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
        const ref = db.collection('auction_state').doc(String(state.tournament_id || state.id));
        batch.set(ref, { ...state, _migrated: true, _migratedAt: new Date() }, { merge: true });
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
        const ref = db.collection('auction_bids').doc(String(bid.id));
        batch.set(ref, { ...bid, _migrated: true, _migratedAt: new Date() }, { merge: true });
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
        const normalizedEmail = role.email ? String(role.email).toLowerCase().trim() : null;
        const docId = normalizedEmail || (role.user_id ? String(role.user_id) : String(role.id));
        const ref = db.collection('user_roles').doc(docId);
        batch.set(ref, { ...role, email: normalizedEmail }, { merge: true });
        writeCount++;
        if (writeCount % BATCH_SIZE === 0) {
          await batch.commit();
          batch = db.batch();
        }
      }
    }

    // Final commit
    if (writeCount % BATCH_SIZE !== 0) {
      await batch.commit();
    }

    console.log(`\n✅ Migration Complete!`);
    console.log(`📊 Total records: ${writeCount}`);
    console.log(`\n✨ Data successfully migrated to Firebase!`);

  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    process.exit(1);
  } finally {
    try {
      await admin.app().delete();
    } catch (e) {
      // ignore
    }
  }
}

migrateData();
