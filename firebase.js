import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  initializeAuth,
  browserLocalPersistence,
  indexedDBLocalPersistence,
  inMemoryPersistence,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updatePassword,
  deleteUser,
  signOut,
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
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  });
  return { app, auth, db: getFirestore(app) };
}

// The secondary Auth app is in memory and never replaces the administrator's
// signed-in session. It is disposed after every attempt.
export function createProvisioningAuth() {
  const app=initializeApp(config,'CD Provisioning '+crypto.randomUUID());
  const auth=initializeAuth(app,{persistence:inMemoryPersistence});
  return {
    async create(email,password){return (await createUserWithEmailAndPassword(auth,email,password)).user;},
    async signIn(email,password){return (await signInWithEmailAndPassword(auth,email,password)).user;},
    rotate:updatePassword,
    remove:deleteUser,
    async close(){try{await signOut(auth);}catch{}try{await deleteApp(app);}catch{}},
  };
}

// Empty capability marker: do not open Driver access against older rules.
export async function supportsProfiles(db) {
  try {
    await getDocFromServer(doc(db, 'usernames', '_review_v25'));
    return true;
  } catch (error) {
    if (error.code === 'permission-denied') return false;
    throw error;
  }
}
