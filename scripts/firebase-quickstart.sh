#!/bin/bash

echo "🔥 Firebase Migration Quick Start"
echo "=================================="
echo ""

# Step 1: Check if export file exists
echo "📤 Step 1: Export Supabase Data"
if [ ! -f "supabase-export-*.json" ]; then
    echo "   Running export script..."
    node scripts/export-supabase-data.mjs
    if [ $? -ne 0 ]; then
        echo "❌ Export failed!"
        exit 1
    fi
else
    echo "   ✓ Export file found"
fi

# Get the export file
EXPORT_FILE=$(ls -t supabase-export-*.json 2>/dev/null | head -1)
if [ -z "$EXPORT_FILE" ]; then
    echo "❌ No export file found!"
    exit 1
fi
echo "   ✓ Using: $EXPORT_FILE"
echo ""

# Step 2: Check Firebase setup
echo "🔑 Step 2: Check Firebase Setup"
if [ ! -f ".env.firebase" ]; then
    echo "❌ .env.firebase not found!"
    echo "   Follow these steps:"
    echo "   1. Go to https://console.firebase.google.com"
    echo "   2. Create a new project or open existing"
    echo "   3. Go to Project Settings → Service Accounts"
    echo "   4. Click 'Generate New Private Key'"
    echo "   5. Save the JSON as '.env.firebase'"
    echo ""
    echo "   DO NOT commit .env.firebase to git!"
    exit 1
fi
echo "   ✓ Firebase service account found"
echo ""

# Step 3: Install dependencies
echo "📦 Step 3: Install Firebase Dependencies"
if ! npm list firebase-admin >/dev/null 2>&1; then
    echo "   Installing firebase-admin..."
    npm install firebase-admin
fi
echo "   ✓ Dependencies ready"
echo ""

# Step 4: Run migration
echo "🚀 Step 4: Run Firebase Migration"
echo "   Input file: $EXPORT_FILE"
node scripts/migrate-to-firebase.mjs --input "$EXPORT_FILE"
if [ $? -ne 0 ]; then
    echo "❌ Migration failed!"
    exit 1
fi
echo ""

echo "✅ Migration Complete!"
echo ""
echo "📋 Next Steps:"
echo "1. Update .env files with Firebase config"
echo "2. Run: npm install firebase"
echo "3. Update code to use Firebase (see MIGRATION-STATUS.md)"
echo "4. Test thoroughly before deploying"
echo ""
echo "📖 For detailed instructions, see: FIREBASE-MIGRATION.md"
