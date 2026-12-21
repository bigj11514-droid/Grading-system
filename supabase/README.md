# Supabase Auth and school roles

The app has one email/password login for Principal and Teacher accounts. Supabase
Auth verifies credentials, then the app reads public.school_users by Auth
user_id first and email second. Only role principal or teacher with status
active can enter. A missing, invited, disabled, or unknown role shows:
“No active school role assigned. Please contact the Principal.”

## Setup

1. Enable Email/Password in Supabase Authentication.
2. Create the Principal Auth user in Supabase Authentication -> Users.
3. In supabase/role_access.sql, replace principal@example.com with the
   Principal's real email and run the SQL in the Supabase SQL Editor. It adds
   role/status/full_name when missing, links the Auth UUID, sets the Principal
   role active, preserves id/email/user_id/password, applies school_users RLS,
   and runs NOTIFY pgrst, 'reload schema'. The legacy password column is never
   read or written by the app.
4. Set the Edge Function service secret and deploy the function:

   ```sh
   supabase link --project-ref gwjibeptggbyeganpfsg
   supabase secrets set SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
   supabase functions deploy invite-teacher
   ```

   The service-role key must stay server-side and must not go in browser code.
5. Sign in at login.html. Principal accounts open admin/principal.html and
   Teacher accounts open teachers/class-lists.html.

## Teacher accounts

The Principal enters a Gmail address, optional name, and temporary password.
The invite-teacher Edge Function verifies the active Principal against
school_users, creates the user's Supabase Auth account, then saves a teacher
row with status active. If the school_users write fails, the function removes
the newly created Auth user. The temporary password is sent to Supabase Auth,
never to public.school_users.password.

The dashboard lists teachers and supports activate, deactivate, and remove.
Removing a school_users row leaves the Auth user in place but without app
access. A pending row with status invited and no user_id can be completed from
the teacher list by setting an initial password.

## RLS

The SQL grants Principals access to all school_users rows and management
operations. Teachers can select only the row matching their Auth user_id or
verified Auth email. Teachers cannot insert, update, or delete school_users
rows. The invite Edge Function checks the Principal role before using its
server-only service key.

