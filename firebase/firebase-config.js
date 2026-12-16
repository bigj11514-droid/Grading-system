// Replace these placeholders with the Firebase web app configuration.
// This web configuration is public; Firestore Security Rules protect the data.
export const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_WEB_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  appId: "YOUR_FIREBASE_WEB_APP_ID",
};

export const firebaseConfigured = Object.values(firebaseConfig).every(
  (value) => value && !value.startsWith("YOUR_"),
);
