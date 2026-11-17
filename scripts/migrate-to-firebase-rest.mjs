import fs from 'fs';

const args = process.argv.slice(2);
const inputIndex = args.indexOf('--input');
const inputFile = args[inputIndex + 1];

if (!inputFile || !fs.existsSync(inputFile)) {
  console.error('❌ File not found');
  process.exit(1);
}

const serviceAccount = JSON.parse(fs.readFileSync('.env.firebase', 'utf-8'));
const projectId = serviceAccount.project_id;

// Get Firebase token
async function getToken() {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: require('jsonwebtoken').sign(
        { iss: serviceAccount.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token' },
        serviceAccount.private_key,
        { algorithm: 'RS256', expiresIn: '1h' }
      ),
    }),
  });
  const { access_token } = await response.json();
  return access_token;
}

async function migrateData() {
  try {
    console.log('📥 Loading export data...');
    const data = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));
    console.log('🔥 Starting Firebase migration...\n');

    const token = await getToken();
    const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;

    let totalCount = 0;

    // Helper to upload documents
    async function uploadCollection(collectionName, docs) {
      console.log(`📤 ${collectionName}: uploading ${docs.length} documents...`);
      for (const doc of docs) {
        const docId = doc.id;
        const fields = Object.entries(doc).reduce((acc, [key, val]) => {
          if (key === 'id') return acc;
          acc[key] = { stringValue: JSON.stringify(val) };
          return acc;
        }, {});

        const payload = { fields };
        await fetch(`${baseUrl}/${collectionName}/${docId}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        totalCount++;
      }
    }

    // Upload each collection
    if (data.tournaments?.length) await uploadCollection('tournaments', data.tournaments);
    if (data.teams?.length) await uploadCollection('teams', data.teams);
    if (data.players?.length) await uploadCollection('players', data.players);
    if (data.auctionState?.length) await uploadCollection('auction_state', data.auctionState);
    if (data.auctionBids?.length) await uploadCollection('auction_bids', data.auctionBids);
    if (data.userRoles?.length) await uploadCollection('user_roles', data.userRoles);

    console.log(`\n✅ Migration complete! ${totalCount} records uploaded.`);
  } catch (error) {
    console.error('❌ Migration failed:', error.message);
    process.exit(1);
  }
}

migrateData();
