import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
const databaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID || 'default';
export const firestore = getFirestore(app, databaseId);
export const storage = getStorage(app);

// Connect to emulators only when explicitly opted-in via VITE_USE_FIREBASE_EMULATOR=true
// (prevents colliding with Vite's local dev server running on port 8080)
if (import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true') {
  try {
    connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
  } catch {
    // Emulator already connected or not running
  }

  try {
    connectFirestoreEmulator(firestore, 'localhost', 8081);
  } catch {
    // Emulator already connected or not running
  }

  try {
    connectStorageEmulator(storage, 'localhost', 9199);
  } catch {
    // Emulator already connected or not running
  }
}
