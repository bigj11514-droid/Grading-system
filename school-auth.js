import { supabase } from "./supabase-client.js";

function normalizeRole(role) {
  return ({ principal: "principal", administrator: "principal", class_teacher: "classTeacher", subject_teacher: "subjectTeacher" })[role] || role;
}

export async function getSchoolProfile(user = null) {
  if (!user) {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    user = data.user;
  }
  const { data: row, error } = await supabase
    .from("school_users")
    .select("user_id, email, full_name, role, active, class_name, subject")
    .eq("user_id", user.id)
    .eq("active", true)
    .maybeSingle();
  if (error) throw error;
  if (!row) return null;
  const role = normalizeRole(row.role);
  let classes = [];
  if (role === "subjectTeacher") {
    const result = await supabase.from("school_user_classes").select("class_name").eq("user_id", user.id);
    if (result.error) throw result.error;
    classes = (result.data || []).map((entry) => entry.class_name);
  }
  return {
    uid: user.id,
    schoolId: "jasper-elite-school",
    displayName: row.full_name,
    email: row.email,
    active: row.active,
    role,
    className: row.class_name,
    subject: row.subject,
    classes,
  };
}

export async function signInToSchool(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  try {
    const profile = await getSchoolProfile(data.user);
    if (!profile) throw new Error("This email has no active school role or teacher invitation. Ask your Principal to assign it first.");
    return profile;
  } catch (error) {
    await supabase.auth.signOut();
    throw error;
  }
}

export async function activateTeacherAccount(email, password) {
  const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
  if (error) throw error;
  if (!data.session) return { needsEmailConfirmation: true };
  const profile = await getSchoolProfile(data.user);
  if (!profile) {
    await supabase.auth.signOut();
    throw new Error("No Principal invitation was found for this email. Ask the Principal to enter your assignment first.");
  }
  return { profile, needsEmailConfirmation: false };
}

export async function createTeacherInvitation(principalProfile, details) {
  if (!principalProfile || principalProfile.role !== "principal") throw new Error("Only the signed-in Principal can assign teachers.");
  const role = details.role;
  const invitation = {
    email: details.email.trim().toLowerCase(),
    full_name: details.displayName.trim(),
    role: role === "classTeacher" ? "class_teacher" : "subject_teacher",
    class_name: role === "classTeacher" ? details.className : null,
    subject: role === "subjectTeacher" ? details.subject : null,
    assigned_classes: role === "subjectTeacher" ? details.classes : [details.className],
    created_by: principalProfile.uid,
  };
  if (!invitation.full_name || !invitation.email || !["classTeacher", "subjectTeacher"].includes(role)) throw new Error("Enter a teacher name, email, and valid role.");
  if (role === "classTeacher" && !invitation.class_name) throw new Error("Choose the teacher's class.");
  if (role === "subjectTeacher" && (!invitation.subject || !invitation.assigned_classes.length)) throw new Error("Choose a subject and at least one class.");
  const { error } = await supabase.from("teacher_invites").upsert(invitation, { onConflict: "email" });
  if (error) throw error;
  const { error: assignmentError } = await supabase.rpc("assign_existing_teacher_invite", { invite_email: invitation.email });
  if (assignmentError) throw assignmentError;
}

export { supabase };
