import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const authorization = request.headers.get("Authorization");
  if (!authorization) return json({ error: "Sign in as Principal first." }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "Edge Function secrets are not configured." }, 500);
  const callerClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: authData, error: authError } = await callerClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Your session is invalid. Sign in again." }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: principal, error: principalError } = await admin.from("school_users")
    .select("user_id").eq("user_id", authData.user.id).eq("role", "principal").eq("status", "active").maybeSingle();
  if (principalError) return json({ error: "Could not verify Principal role: " + principalError.message }, 500);
  if (!principal) return json({ error: "Principal access is required to invite teachers." }, 403);

  let payload: { email?: string; fullName?: string; password?: string };
  try { payload = await request.json(); } catch { return json({ error: "Invalid request body." }, 400); }
  const email = String(payload.email || "").trim().toLowerCase();
  const fullName = String(payload.fullName || "").trim() || null;
  const password = String(payload.password || "");
  if (!/^[^\s@]+@gmail\.com$/i.test(email)) return json({ error: "Enter the teacher's Gmail address." }, 400);
  if (password.length < 8) return json({ error: "The temporary password must be at least 8 characters." }, 400);

  const { data: existingRow, error: rowLookupError } = await admin.from("school_users")
    .select("id, user_id, role, status, email").ilike("email", email).maybeSingle();
  if (rowLookupError) return json({ error: "Could not check school_users: " + rowLookupError.message }, 500);
  if (existingRow && existingRow.role !== "teacher") return json({ error: "That email is already assigned to a Principal." }, 409);
  if (existingRow?.user_id && existingRow.status === "active") return json({ error: "An active teacher account already exists for that email." }, 409);
  if (existingRow?.status === "disabled") return json({ error: "This teacher is disabled. Use Activate in the teacher list instead." }, 409);

  let authUser = null;
  let createdAuthUser = false;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: fullName ? { full_name: fullName } : {},
  });
  if (!createError) {
    authUser = created.user;
    createdAuthUser = true;
  } else if (existingRow?.status === "invited" && !existingRow.user_id) {
    const { data: list, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listError) return json({ error: "Could not complete the pending invite: " + listError.message }, 500);
    authUser = list.users.find((user) => user.email?.toLowerCase() === email) || null;
    if (authUser) {
      const { error: passwordError } = await admin.auth.admin.updateUserById(authUser.id, { password, email_confirm: true });
      if (passwordError) return json({ error: "Could not set the initial password: " + passwordError.message }, 500);
    }
  }
  if (!authUser) return json({ error: createError?.message || "Could not create the teacher's Supabase Auth account." }, 409);

  const profile = { email, user_id: authUser.id, role: "teacher", status: "active", full_name: fullName };
  const profileWrite = existingRow
    ? await admin.from("school_users").update(profile).eq("id", existingRow.id)
    : await admin.from("school_users").insert(profile);
  if (profileWrite.error) {
    if (createdAuthUser) await admin.auth.admin.deleteUser(authUser.id);
    return json({ error: "Auth account was created but school_users could not be saved: " + profileWrite.error.message }, 500);
  }
  return json({ ok: true, email, status: "active" });
});
