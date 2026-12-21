import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  initializeAuth,
  browserLocalPersistence,
  indexedDBLocalPersistence,
  browserSessionPersistence,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  getFirestore,
  getDocFromServer,
  doc,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
export * from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
export * from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
const config = {
  apiKey: 'AIzaSyBIzYFcM9G9JiBhv7zKK4TzOM0fLa2GTAA',
  authDomain: 'call-drivers-app.firebaseapp.com',
  projectId: 'call-drivers-app',
  storageBucket: 'call-drivers-app.firebasestorage.app',
  messagingSenderId: '788638834338',
  appId: '1:788638834338:web:ef90439dcc7dbb4a5ac1fb',
};
export function connect(name) {
  const app = initializeApp(config, name);
  const auth = initializeAuth(app, {
    persistence:
      name === 'CD Admin'
        ? browserSessionPersistence
        : [browserLocalPersistence, indexedDBLocalPersistence],
  });
  return { auth, db: getFirestore(app) };
}

// This reserved, empty path is readable only under the v2.2 rules. It never
// contains a username or driver data. Keep v2.1 clients working during rollout.
export async function supportsProfiles(db) {
  try {
    await getDocFromServer(doc(db, 'usernames', '_schema'));
    return true;
  } catch (error) {
    if (error.code === 'permission-denied') return false;
    throw error;
  }
}
