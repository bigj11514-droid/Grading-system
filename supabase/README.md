# Supabase authentication and role access

This app exclusively uses the existing Supabase project for Authentication and
school records.

## One-time setup

1. In Supabase Authentication, enable Email/Password sign-in and set the email
   confirmation behavior you want for teacher activation.
2. Run `supabase/role_access.sql` in the Supabase SQL Editor. It creates
   `school_users`, `school_user_classes`, and
   `teacher_invites`; adds the signup trigger; and installs RLS policies
   for the existing `students`, `scores`,
   `attendance`, and `subjects` tables. The script replaces
   existing policies on those four data tables so older permissive policies do
   not bypass the new teacher scopes.
3. Create the first Principal user in Supabase Authentication. Copy that Auth
   user's UUID and run the bootstrap `insert` at the bottom of
   `role_access.sql`, replacing the sample UUID, email, and name.
4. Sign in as Principal at `login.html`. Add teacher email addresses and
   assignments in the Principal dashboard. Teachers choose a password with
   “Activate a teacher invitation” using the same email.

## Role behavior

Principal profiles can manage students, subjects, and teacher invitations and
read school-wide student, score, and attendance data. Class teachers can read
and enter records for assigned classes. Subject teachers can read and enter
scores for their subject and assigned classes; attendance remains with class
teachers. Supabase RLS enforces these limits for API requests as well as the
page filters.

The Principal overview averages each student's saved exam marks across
subjects. An average of 25/50 or higher is counted as passing. Students without
exam marks are listed separately.

## Schema assumptions

The migration expects the app's existing columns: `students.student_id`,
`students.class_name`, `scores.student_id`,
`scores.subject`, `scores.class_name`, and
`attendance.class_name`. If the live `scores` table uses a
subject column named `department` instead, rename that column or adapt
`school_subject_class_allowed` and its policies before running the
migration. The app's Supabase URL and publishable key remain in
`supabase-client.js`; service-role keys must never be placed in the browser.

