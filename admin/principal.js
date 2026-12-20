import { createTeacherInvitation, getSchoolProfile, supabase } from "../school-auth.js";
const status = document.getElementById("principal-status");
const classNames = ["Basic 1", "Basic 2", "Basic 3", "Basic 4", "Basic 5", "Basic 6", "JHS 1", "JHS 2", "JHS 3"];
let principalProfile = null;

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

function fillClasses() {
  const options = classNames.map((name) => `<option value="${name}">${name}</option>`).join("");
  document.getElementById("teacher-class").innerHTML = options;
  document.getElementById("teacher-classes").innerHTML = options;
}

async function loadSubjects() {
  const { data, error } = await supabase.from("subjects").select("subject_name").order("subject_name");
  if (error) throw error;
  const subjects = [...new Set((data || []).map((row) => row.subject_name).filter(Boolean))];
  const select = document.getElementById("teacher-subject");
  select.innerHTML = subjects.length
    ? subjects.map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")
    : '<option value="">No subjects found</option>';
}

function updateRoleFields() {
  const subjectRole = document.getElementById("teacher-role").value === "subjectTeacher";
  document.getElementById("class-assignment").hidden = subjectRole;
  document.getElementById("subject-assignment").hidden = !subjectRole;
  document.getElementById("classes-assignment").hidden = !subjectRole;
  document.getElementById("teacher-class").required = !subjectRole;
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
  const examsByStudent = new Map();
  for (const row of scores || []) {
    if (row.exam === null || row.exam === undefined || row.exam === "") continue;
    const id = String(row.student_id ?? "");
    if (!studentsById.has(id)) continue;
    const mark = Number(row.exam);
    if (!Number.isFinite(mark)) continue;
    if (!examsByStudent.has(id)) examsByStudent.set(id, []);
    examsByStudent.get(id).push(mark);
  }
  const counts = new Map();
  for (const [id, marks] of examsByStudent) {
    const student = studentsById.get(id);
    const className = canonicalClass(student.class_name, student.level);
    if (!counts.has(className)) counts.set(className, { pass: 0, fail: 0, ungraded: 0 });
    const classCounts = counts.get(className);
    const average = marks.reduce((sum, mark) => sum + mark, 0) / marks.length;
    if (average >= 25) classCounts.pass += 1;
    else classCounts.fail += 1;
  }
  for (const student of students || []) {
    const name = canonicalClass(student.class_name, student.level);
    if (!counts.has(name)) counts.set(name, { pass: 0, fail: 0, ungraded: 0 });
  }
  const sortedClasses = [...counts.keys()].sort((a, b) => {
    const ix = classNames.indexOf(a);
    const iy = classNames.indexOf(b);
    return (ix < 0 ? 999 : ix) - (iy < 0 ? 999 : iy) || a.localeCompare(b);
  });
  host.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Class</th><th>Passing students</th><th>Failing students</th><th>Without exam marks</th></tr></thead><tbody>${sortedClasses.map((name) => {
    const count = counts.get(name);
    const enrolled = (students || []).filter((student) => canonicalClass(student.class_name, student.level) === name);
    const ungraded = enrolled.filter((student) => !examsByStudent.has(String(student.student_id))).length;
    return `<tr><th scope="row">${escapeHTML(name)}</th><td>${count.pass}</td><td>${count.fail}</td><td>${ungraded}</td></tr>`;
  }).join("") || '<tr><td colspan="4">No students found.</td></tr>'}</tbody></table></div>`;
}

async function startPrincipalPage(user) {
  principalProfile = await getSchoolProfile(user);
  if (!principalProfile) {
    location.replace("../login.html");
    return;
  }
  if (!["principal", "administrator"].includes(principalProfile.role)) {
    status.textContent = "This page is restricted to the Principal account.";
    status.className = "form-message error";
    setTimeout(() => location.replace("../teachers/class-lists.html"), 1200);
    return;
  }
  document.getElementById("principal-name").textContent = principalProfile.displayName || "Principal";
  document.getElementById("principal-avatar").textContent = (principalProfile.displayName || "P").trim().charAt(0).toUpperCase();
  document.getElementById("teacher-admin").hidden = false;
  document.getElementById("analytics-panel").hidden = false;
  status.textContent = `Signed in as Principal · ${principalProfile.email}`;
  status.className = "form-message success";
  fillClasses();
  try { await loadSubjects(); } catch (error) {
    document.getElementById("teacher-subject").innerHTML = '<option value="">Could not load subjects</option>';
    console.error("Could not load subjects for teacher assignments.", error);
  }
  await renderPassFail();
}

startPrincipalPage().catch((error) => {
  console.error("Could not initialize Principal dashboard.", error);
  status.textContent = `Could not load Principal dashboard: ${error.message}`;
  status.className = "form-message error";
});

document.getElementById("teacher-role").addEventListener("change", updateRoleFields);
document.getElementById("teacher-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!principalProfile) return;
  const form = event.currentTarget;
  const data = new FormData(form);
  const button = form.querySelector("button[type=submit]");
  const message = document.getElementById("teacher-message");
  button.disabled = true;
  message.textContent = "Creating teacher account…";
  try {
    await createTeacherInvitation(principalProfile, {
      displayName: data.get("displayName"), email: data.get("email"), role: data.get("role"),
      className: data.get("className"), subject: data.get("subject"),
      classes: [...document.getElementById("teacher-classes").selectedOptions].map((option) => option.value),
    });
    form.reset();
    updateRoleFields();
    message.textContent = "Teacher invitation saved. The teacher can activate their Supabase login with this email.";
    message.className = "form-message success";
  } catch (error) {
    console.error("Could not create teacher account.", error);
    message.textContent = `Could not create teacher: ${error.message}`;
    message.className = "form-message error";
  } finally { button.disabled = false; }
});

document.getElementById("refresh-analytics").addEventListener("click", () => renderPassFail().catch((error) => {
  console.error("Could not load Principal analytics.", error);
  document.getElementById("pass-fail-summary").textContent = `Could not load school results: ${error.message}`;
}));
document.getElementById("sign-out").addEventListener("click", async () => {
  await supabase.auth.signOut();
  location.replace("../login.html");
});
