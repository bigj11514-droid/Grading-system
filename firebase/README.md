# Firebase integration foundation

This folder prepares Firebase Authentication and Cloud Firestore for the
school roles. `auth-service.js` provides the sign-in and assigned-profile
check, but it is not connected to the current marking pages yet. The current
pages still read and write browser `localStorage`; those records are not
protected by Firebase rules and are not shared between devices.

## Planned role profiles

Store a profile at `/users/{firebaseAuthUid}`. Administrators create and assign
profiles; a user cannot change their own role or assignments.

```json
{
  "schoolId": "jasper-elite-school",
  "displayName": "Teacher Name",
  "active": true,
  "role": "classTeacher",
  "className": "Basic 1"
}
```

A subject teacher profile uses `"role": "subjectTeacher"`, one `subject`
field (for example `"Computing"`), and a `classes` array (for example
`["Basic 1", "Basic 2", "Basic 3", "Basic 4", "Basic 5", "Basic 6"]`).
An administrator profile uses `"role": "administrator"` and can review all
classes, subjects, students, scores, and attendance for its `schoolId`.

Data is organized under each school:

- `/schools/{schoolId}/students/{studentId}`
- `/schools/{schoolId}/subjects/{subjectId}`
- `/schools/{schoolId}/scores/{scoreId}`
- `/schools/{schoolId}/attendance/{attendanceId}`

Score documents keep the existing app field names: `studentId`, `studentName`,
`className`, `level`, `department`, `term`, and assessment fields. The rules
enforce the current maximums: test 1 and test 2 are 15 each, group and project
work are 10 each, and exam is 50.

## Configure Firebase

1. Create a Firebase project and register this website as a Web App.
2. Enable Email/Password in Firebase Authentication and create a Cloud Firestore
   database.
3. Copy the Firebase Web App configuration into
   `firebase/firebase-config.js`. The web config is public; never put
   service-account keys in this website.
4. Create the first administrator in Firebase Authentication. In Firestore,
   create `/users/{that-auth-user-uid}` with an active `administrator` profile.
   This first profile must be created in the Firebase Console because the rules
   do not allow users to grant themselves administrator access.
5. Publish the rules in `firebase/firestore.rules` with
   `firebase deploy --only firestore:rules`. Create teacher Auth accounts in
   Firebase Console, then add their `/users/{uid}` profiles and assignments.
6. Migrate the marking pages from `localStorage` to authenticated Firestore
   reads and writes. Queries must include the class and subject constraints
   required by the rules; Firestore rules reject unauthorized query results
   rather than filtering them out.

The role-aware Firestore paths are intentionally school-scoped. Class teachers
can read and enter all subjects for their assigned class. Subject teachers can
read and enter only their assigned subject for their assigned classes. The
administrator can see and manage all school records. Firestore evaluates
security rules on each database request; its rules are not query filters, so
the app's queries must match those role scopes.

The sign-in page remains disabled until the Firebase project exists and the
marking pages use the protected Firestore data. Enabling sign-in alone would
not protect the current browser-stored marks.
