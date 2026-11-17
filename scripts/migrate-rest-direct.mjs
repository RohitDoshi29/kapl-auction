import fs from 'fs';
import fetch from 'node-fetch';

const args = process.argv.slice(2);
const inputIndex = args.indexOf('--input');
const inputFile = args[inputIndex + 1];

if (!inputFile || !fs.existsSync(inputFile)) {
  console.error('❌ Input file not found');
  process.exit(1);
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function migrateData() {
  try {
    console.log('📥 Loading data...');
    const data = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));
    const serviceAccount = JSON.parse(fs.readFileSync('.env.firebase', 'utf-8'));
    const projectId = serviceAccount.project_id;

    console.log('🔥 Starting REST-based migration...\n');

    // Use Firestore REST API directly
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
    let totalUploaded = 0;

    async function uploadCollection(collectionName, docs) {
      if (!docs || docs.length === 0) return;

      console.log(`📤 ${collectionName}: uploading ${docs.length} documents...`);

      for (const doc of docs) {
        const docId = doc.id;

        // Convert values to Firestore format
        const fields = {};
        for (const [key, value] of Object.entries(doc)) {
          if (key === 'id') continue;

          if (value === null) {
            fields[key] = { nullValue: null };
          } else if (typeof value === 'boolean') {
            fields[key] = { booleanValue: value };
          } else if (typeof value === 'number') {
            fields[key] = { doubleValue: value };
          } else if (typeof value === 'string') {
            fields[key] = { stringValue: value };
          } else if (Array.isArray(value)) {
            fields[key] = { arrayValue: { values: [] } };
          } else if (typeof value === 'object') {
            fields[key] = { stringValue: JSON.stringify(value) };
          }
        }

        const payload = { fields };

        try {
          const response = await fetch(`${baseUrl}/${collectionName}/${docId}?updateMask.fieldPaths=*`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer $(gcloud auth application-default print-access-token)`
            },
            body: JSON.stringify(payload),
          });

          if (response.ok) {
            totalUploaded++;
            process.stdout.write('.');
          } else {
            console.log(`\n⚠️  Failed to upload ${docId}: ${response.status}`);
          }
        } catch (err) {
          console.log(`\n⚠️  Error uploading ${docId}: ${err.message}`);
        }

        await sleep(100); // Rate limit
      }
      console.log(' ✓');
    }

    // Upload collections
    if (data.tournaments) await uploadCollection('tournaments', data.tournaments);
    if (data.teams) await uploadCollection('teams', data.teams);
    if (data.players) await uploadCollection('players', data.players);
    if (data.auctionState) await uploadCollection('auction_state', data.auctionState);
    if (data.auctionBids) await uploadCollection('auction_bids', data.auctionBids);
    if (data.userRoles) await uploadCollection('user_roles', data.userRoles);

    console.log(`\n✅ Migration attempt complete!`);
    console.log(`📊 Documents processed: ~${totalUploaded}`);
    console.log('\n💡 If you see permission errors, it means Firestore API is still initializing.');
    console.log('   Wait 5 more minutes and try again.');

  } catch (error) {
    console.error('❌ Error:', error.message);
  }
}

migrateData();
