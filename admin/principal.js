import { getSchoolProfile, inviteTeacher, supabase } from "../school-auth.js";

const status = document.getElementById("principal-status");
const classNames = ["Basic 1", "Basic 2", "Basic 3", "Basic 4", "Basic 5", "Basic 6", "JHS 1", "JHS 2", "JHS 3"];
let principalProfile = null;

const sidebar = document.querySelector(".sidebar");
const navigationToggle = sidebar?.querySelector(".nav-toggle");
const navigation = sidebar?.querySelector(".side-nav");
if (sidebar && navigationToggle && navigation) {
  navigation.id = "principal-navigation";
  const setNavigationOpen = (open) => {
    sidebar.classList.toggle("nav-open", open);
    navigationToggle.setAttribute("aria-expanded", String(open));
    navigationToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  };
  navigationToggle.addEventListener("click", () => setNavigationOpen(!sidebar.classList.contains("nav-open")));
  navigation.addEventListener("click", () => setNavigationOpen(false));
  window.matchMedia("(min-width: 681px)").addEventListener("change", (event) => {
    if (event.matches) setNavigationOpen(false);
  });
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function canonicalClass(value, level = "") {
  const label = String(value ?? "").trim();
  const match = label.match(/^(?:basic|class|grade)?\s*(\d+)$/i);
  if (match) {
    const grade = Number(match[1]);
    const schoolLevel = String(level).toLowerCase() === "jhs" ? "JHS" : "Basic";
    if (grade >= 1 && grade <= (schoolLevel === "JHS" ? 3 : 6)) return `${schoolLevel} ${grade}`;
  }
  const jhs = label.match(/^jhs\s*(\d+)$/i);
  if (jhs && Number(jhs[1]) >= 1 && Number(jhs[1]) <= 3) return `JHS ${Number(jhs[1])}`;
  return label || "Class not set";
}

async function renderPassFail() {
  const host = document.getElementById("pass-fail-summary");
  host.textContent = "Loading school results…";
  const [{ data: students, error: studentsError }, { data: scores, error: scoresError }] = await Promise.all([
    supabase.from("students").select("student_id, student_name, class_name, level"),
    supabase.from("scores").select("student_id, class_name, level, exam, term"),
  ]);
  if (studentsError) throw studentsError;
  if (scoresError) throw scoresError;
  const studentsById = new Map((students || []).map((student) => [String(student.student_id), student]));
  const examMarks = new Map();
  for (const row of scores || []) {
    const key = String(row.student_id ?? "");
    const mark = Number(row.exam);
    if (!studentsById.has(key) || row.exam === null || row.exam === "" || !Number.isFinite(mark)) continue;
    if (!examMarks.has(key)) examMarks.set(key, []);
    examMarks.get(key).push(mark);
  }
  const counts = new Map();
  for (const student of students || []) {
    const name = canonicalClass(student.class_name, student.level);
    if (!counts.has(name)) counts.set(name, { pass: 0, fail: 0, ungraded: 0 });
    const marks = examMarks.get(String(student.student_id)) || [];
    if (!marks.length) counts.get(name).ungraded += 1;
    else if (marks.reduce((sum, value) => sum + value, 0) / marks.length >= 25) counts.get(name).pass += 1;
    else counts.get(name).fail += 1;
  }
  const ordered = [...counts.keys()].sort((a, b) => {
    const ai = classNames.indexOf(a), bi = classNames.indexOf(b);
    return (ai < 0 ? 999 : ai) - (bi < 0 ? 999 : bi) || a.localeCompare(b);
  });
  host.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Class</th><th>Passing</th><th>Failing</th><th>Without exam marks</th></tr></thead><tbody>${ordered.map((name) => {
    const item = counts.get(name);
    return `<tr><th scope="row">${escapeHTML(name)}</th><td>${item.pass}</td><td>${item.fail}</td><td>${item.ungraded}</td></tr>`;
  }).join("") || '<tr><td colspan="4">No students found.</td></tr>'}</tbody></table></div>`;
}

async function renderTeachers() {
  const host = document.getElementById("teacher-list");
  host.textContent = "Loading teacher accounts…";
  const { data, error } = await supabase.from("school_users").select("id, email, user_id, role, status, full_name").eq("role", "teacher").order("email");
  if (error) {
    console.error("Could not load teacher accounts.", error);
    host.innerHTML = `<p class="form-message error">${escapeHTML(error.message)}. Check the role_access.sql migration and Principal RLS policies.</p>`;
    return;
  }
  host.innerHTML = `<table><thead><tr><th>Teacher</th><th>Email</th><th>Status</th><th>Actions</th></tr></thead><tbody>${(data || []).map((teacher) => {
    const nextStatus = teacher.status === "active" ? "disabled" : "active";
    const pending = teacher.status === "invited" && !teacher.user_id;
    const label = pending ? "Set password & activate" : teacher.status === "active" ? "Deactivate" : "Activate";
    return `<tr data-teacher-id="${escapeHTML(teacher.id)}" data-teacher-email="${escapeHTML(teacher.email)}" data-teacher-name="${escapeHTML(teacher.full_name || "")}" data-pending="${pending}"><td>${escapeHTML(teacher.full_name || "—")}</td><td>${escapeHTML(teacher.email)}</td><td>${escapeHTML(teacher.status || "unknown")}</td><td><button class="button button-secondary teacher-status-action" type="button" data-status="${nextStatus}">${label}</button> <button class="button button-secondary teacher-remove-action" type="button">Remove</button></td></tr>`;
  }).join("") || '<tr><td colspan="4">No teacher accounts yet.</td></tr>'}</tbody></table>`;
}

async function startPrincipalPage() {
  principalProfile = await getSchoolProfile();
  if (!principalProfile) { location.replace("../login.html"); return; }
  if (principalProfile.role !== "principal" || principalProfile.status !== "active") { location.replace("../teachers/class-lists.html"); return; }
  document.getElementById("principal-name").textContent = principalProfile.displayName || "Principal";
  document.getElementById("principal-avatar").textContent = (principalProfile.displayName || "P").trim().charAt(0).toUpperCase();
  document.getElementById("teacher-admin").hidden = false;
  document.getElementById("teacher-list-panel").hidden = false;
  document.getElementById("analytics-panel").hidden = false;
  status.textContent = `Signed in as Principal · ${principalProfile.email}`;
  status.className = "form-message success";
  await Promise.all([renderTeachers(), renderPassFail()]);
}

startPrincipalPage().catch((error) => {
  console.error("Could not initialize Principal dashboard.", error);
  status.textContent = error.message || "Could not load Principal dashboard. Check the school_users schema and RLS policies.";
  status.className = "form-message error";
});

document.getElementById("teacher-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = new FormData(form);
  const button = form.querySelector("button[type=submit]");
  const message = document.getElementById("teacher-message");
  button.disabled = true;
  message.textContent = "Creating teacher Auth account…";
  message.className = "form-message";
  try {
    await inviteTeacher({ email: fields.get("email"), fullName: fields.get("fullName") || "", password: fields.get("password") });
    form.reset();
    message.textContent = "Teacher account created and activated. Share the temporary password securely with the teacher.";
    message.className = "form-message success";
    await renderTeachers();
  } catch (error) {
    console.error("Could not create teacher account.", error);
    message.textContent = error.message || "Could not create the teacher account.";
    message.className = "form-message error";
  } finally { button.disabled = false; }
});

document.getElementById("teacher-list").addEventListener("click", async (event) => {
  const row = event.target.closest("tr[data-teacher-id]");
  if (!row) return;
  const id = row.dataset.teacherId;
  const message = document.getElementById("teacher-message");
  const statusButton = event.target.closest(".teacher-status-action");
  const removeButton = event.target.closest(".teacher-remove-action");
  try {
    if (statusButton) {
      if (row.dataset.pending === "true") {
        const password = prompt("Set the initial password for this invited teacher (minimum 8 characters):");
        if (!password) return;
        await inviteTeacher({ email: row.dataset.teacherEmail, fullName: row.dataset.teacherName, password });
        message.textContent = "Teacher Auth account created and invitation activated.";
        message.className = "form-message success";
        await renderTeachers();
        return;
      }
      const { error } = await supabase.from("school_users").update({ status: statusButton.dataset.status }).eq("id", id).eq("role", "teacher");
      if (error) throw error;
      message.textContent = `Teacher status set to ${statusButton.dataset.status}.`;
    } else if (removeButton) {
      if (!confirm("Remove this teacher's school role? Their Auth account will remain, but they will no longer be able to access the app.")) return;
      const { error } = await supabase.from("school_users").delete().eq("id", id).eq("role", "teacher");
      if (error) throw error;
      message.textContent = "Teacher school role removed. Their Auth account remains without school access.";
    } else return;
    message.className = "form-message success";
    await renderTeachers();
  } catch (error) {
    console.error("Could not update this teacher.", error);
    message.textContent = error.message || "Could not update this teacher. Check Principal RLS policies.";
    message.className = "form-message error";
  }
});

document.getElementById("refresh-teachers").addEventListener("click", () => renderTeachers());
document.getElementById("refresh-analytics").addEventListener("click", () => renderPassFail().catch((error) => {
  console.error("Could not load Principal analytics.", error);
  document.getElementById("pass-fail-summary").textContent = `Could not load school results: ${error.message}`;
}));
document.getElementById("sign-out").addEventListener("click", async () => {
  await supabase.auth.signOut();
  location.replace("../login.html");
});
