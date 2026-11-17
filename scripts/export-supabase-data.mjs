import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';

// Load env from .env.production
const envPath = path.join(process.cwd(), '.env.production');
const envContent = fs.readFileSync(envPath, 'utf-8');
const envLines = envContent.split('\n');
const env = {};
envLines.forEach(line => {
  const [key, ...rest] = line.split('=');
  if (key && rest.length) {
    env[key.trim()] = rest.join('=').trim().replace(/^"|"$/g, '');
  }
});

const supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY);

async function exportData() {
  const data = {};

  try {
    console.log('📤 Exporting all Supabase data...\n');

    // 1. Export tournaments
    console.log('🏆 Exporting tournaments...');
    const { data: tournaments } = await supabase.from('tournaments').select('*');
    data.tournaments = tournaments || [];
    console.log(`   ✓ ${tournaments?.length || 0} tournaments`);

    // 2. Export teams
    console.log('🏟️ Exporting teams...');
    const { data: teams } = await supabase.from('teams').select('*');
    data.teams = teams || [];
    console.log(`   ✓ ${teams?.length || 0} teams`);

    // 3. Export players
    console.log('🏏 Exporting players...');
    const { data: players } = await supabase.from('players').select('*');
    data.players = players || [];
    console.log(`   ✓ ${players?.length || 0} players`);

    // 4. Export auction state
    console.log('🎯 Exporting auction state...');
    const { data: auctionState } = await supabase.from('auction_state').select('*');
    data.auctionState = auctionState || [];
    console.log(`   ✓ ${auctionState?.length || 0} auction states`);

    // 5. Export auction bids
    console.log('💰 Exporting auction bids...');
    const { data: auctionBids } = await supabase.from('auction_bids').select('*');
    data.auctionBids = auctionBids || [];
    console.log(`   ✓ ${auctionBids?.length || 0} auction bids`);

    // 6. Export user roles
    console.log('👥 Exporting user roles...');
    const { data: userRoles } = await supabase.from('user_roles').select('*');
    data.userRoles = userRoles || [];
    console.log(`   ✓ ${userRoles?.length || 0} user roles`);

    // Save to JSON file
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `supabase-export-${timestamp}.json`;
    fs.writeFileSync(filename, JSON.stringify(data, null, 2));
    console.log(`\n✅ Data exported to: ${filename}`);
    console.log(`📊 Total records: ${Object.values(data).reduce((sum, arr) => sum + (arr?.length || 0), 0)}`);

  } catch (error) {
    console.error('❌ Export failed:', error.message);
    process.exit(1);
  }
}

exportData();
