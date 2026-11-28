// ShelfSense browser runtime configuration.
// Firebase web configuration values are public client identifiers, not secrets.
// Never place service-account keys, Firebase Admin credentials, passwords,
// Supabase service-role keys, or other private credentials in this file.
window.SHELFSENSE_CONFIG = Object.freeze({
  appName: 'ShelfSense',
  bootstrapVersion: '5.3.8',
  zxingUrl: 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js',
  firebase: {
    apiKey: 'AIzaSyBY4DcrsSxxwOvjhdKCBeB2NPwiz7_sBpk',
    authDomain: 'shelfsense-a2ccd.firebaseapp.com',
    projectId: 'shelfsense-a2ccd',
    storageBucket: 'shelfsense-a2ccd.firebasestorage.app',
    messagingSenderId: '161187566668',
    appId: '1:161187566668:web:2721b4a00e731e11f010e9',
    measurementId: 'G-7YZ8BKM2B3'
  },
  // Supabase Storage remains the image backend for ShelfSense.
  // This publishable/anon key is intended for browser use; access must be
  // controlled by Supabase Storage policies. Never put a service-role key here.
  supabase: {
    url: 'https://wipyybuintyfcmfjynhu.supabase.co',
    anonKey: 'sb_publishable_eYv-Q7SqT9UhTGBmJz4Aw_k-dm4HwS',
    bucket: 'shelfsense-photos',
    // ShelfSense uses Firebase Auth as Supabase Third-Party Auth for Storage.
    // Supabase Dashboard must have Authentication > Third-Party Auth > Firebase
    // enabled for Firebase project 'shelfsense-a2ccd'.
    useFirebaseAuth: true
  }
});
