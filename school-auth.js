import { supabase } from "./supabase-client.js";

export const NO_ACTIVE_ROLE_MESSAGE = "No active school role assigned. Please contact the Principal.";
const SCHOOL_USER_COLUMNS = "id, email, user_id, role, status, full_name";

function schemaHelp(error) {
  const message = String(error?.message || "");
  if (/column .* does not exist|schema cache|could not find.*column/i.test(message)) {
    return new Error("The school_users table is missing required role columns. Run the SQL in supabase/role_access.sql, then retry.");
  }
  return error;
}

export async function getSchoolProfile(user = null) {
  if (!user) {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    user = data.user;
  }
  let result = await supabase.from("school_users").select(SCHOOL_USER_COLUMNS).eq("user_id", user.id).maybeSingle();
  if (result.error) throw schemaHelp(result.error);
  if (!result.data && user.email) {
    result = await supabase.from("school_users").select(SCHOOL_USER_COLUMNS).ilike("email", user.email).maybeSingle();
    if (result.error) throw schemaHelp(result.error);
  }
  if (!result.data) return null;
  const status = String(result.data.status || "").toLowerCase();
  return {
    uid: user.id,
    id: result.data.id,
    email: result.data.email,
    displayName: result.data.full_name || result.data.email,
    role: String(result.data.role || "").toLowerCase(),
    status,
    active: status === "active",
  };
}

export async function signInToSchool(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  let profile;
  try {
    profile = await getSchoolProfile(data.user);
  } catch (error) {
    await supabase.auth.signOut();
    throw error;
  }
  if (!profile || profile.status !== "active" || !["principal", "teacher"].includes(profile.role)) {
    await supabase.auth.signOut();
    throw new Error(NO_ACTIVE_ROLE_MESSAGE);
  }
  return profile;
}

export async function inviteTeacher(details) {
  const { data, error } = await supabase.functions.invoke("invite-teacher", {
    body: {
      email: details.email.trim().toLowerCase(),
      fullName: details.fullName.trim(),
      password: details.password,
    },
  });
  if (error) throw new Error(error.message || "Could not create the teacher account.");
  if (data?.error) throw new Error(data.error);
  return data;
}

export { supabase };
