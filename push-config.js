/* Firebase public web configuration only. Never put a server key here.
 * Leave vapidKey blank until an existing public Web Push certificate is available.
 */
globalThis.CD_PUSH_CONFIG = Object.freeze({
  vapidKey: '',
  firebase: Object.freeze({
    apiKey: 'AIzaSyBIzYFcM9G9JiBhv7zKK4TzOM0fLa2GTAA',
    authDomain: 'call-drivers-app.firebaseapp.com',
    projectId: 'call-drivers-app',
    storageBucket: 'call-drivers-app.firebasestorage.app',
    messagingSenderId: '788638834338',
    appId: '1:788638834338:web:ef90439dcc7dbb4a5ac1fb',
  }),
});
