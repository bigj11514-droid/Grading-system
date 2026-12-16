import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  doc,
  getDoc,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  firebaseAuth,
  firebaseConfigured,
  firestore,
} from "./firebase-client.js";

const ALLOWED_ROLES = new Set([
  "administrator",
  "classTeacher",
  "subjectTeacher",
]);

export async function signInToSchool(email, password) {
  if (!firebaseConfigured) {
    throw new Error("Firebase is not configured for this school yet.");
  }

  const credential = await signInWithEmailAndPassword(
    firebaseAuth,
    email.trim(),
    password,
  );
  try {
    const profileSnapshot = await getDoc(
      doc(firestore, "users", credential.user.uid),
    );
    if (!profileSnapshot.exists()) {
      throw new Error(
        "This account has no school profile. Ask your administrator to set it up.",
      );
    }
    const profile = profileSnapshot.data();
    if (
      profile.active !== true ||
      !ALLOWED_ROLES.has(profile.role) ||
      typeof profile.schoolId !== "string" ||
      !profile.schoolId ||
      (profile.role === "classTeacher" &&
        typeof profile.className !== "string") ||
      (profile.role === "subjectTeacher" &&
        (typeof profile.subject !== "string" ||
          !Array.isArray(profile.classes)))
    ) {
      throw new Error(
        "This account has no active school role. Ask your administrator to set it up.",
      );
    }
    return { uid: credential.user.uid, ...profile };
  } catch (error) {
    await signOut(firebaseAuth);
    throw error;
  }
}

export { onAuthStateChanged, signOut };
