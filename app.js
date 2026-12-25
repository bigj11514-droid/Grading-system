// Share one Supabase Auth and database client across the plain browser scripts.
let supabase = null;
const supabaseInitialization = import("./supabase-client.js").then(({ supabase: client }) => {
  supabase = client;
  window.supabase = client;
  return client;
});
supabaseInitialization.catch((error) => {
  console.error("Could not initialize Supabase.", error);
});

const STORAGE_KEYS = {
  departments: "classmark.departments",
  records: "classmark.records",
  students: "classmark.students",
  attendance: "classmark.attendance",
};
const DATA_STORAGE_KEYS = Object.values(STORAGE_KEYS);
const DATA_REFRESHERS = new Set();

function registerDataRefresher(refresh) {
  DATA_REFRESHERS.add(refresh);
}

function refreshDataViews(key) {
  if (key && !DATA_STORAGE_KEYS.includes(key)) return;
  DATA_REFRESHERS.forEach((refresh) => refresh());
  window.dispatchEvent(new CustomEvent("classmark:data-updated"));
}

function showSupabaseStatus(message, isError = false) {
  const main = document.querySelector("main");
  if (!main) return;
  let status = document.getElementById("supabase-sync-status");
  if (!status) {
    status = document.createElement("div");
    status.id = "supabase-sync-status";
    status.setAttribute("role", isError ? "alert" : "status");
    status.style.cssText = "margin:12px 0;padding:10px 14px;border-radius:8px;font-size:14px;background:#eef5ff;color:#23466f;border:1px solid #cbdcf2";
    main.prepend(status);
  }
  status.setAttribute("role", isError ? "alert" : "status");
  status.textContent = message;
  status.style.background = isError ? "#fff0f0" : "#eef5ff";
  status.style.color = isError ? "#8b2525" : "#23466f";
  status.style.borderColor = isError ? "#efc4c4" : "#cbdcf2";
}

function supabaseStatusMessage() {
  const notes = [];
  for (const [label, result] of Object.entries(supabaseReadDiagnostics)) {
    if (result.sources?.length) {
      notes.push(`${label} read from ${result.sources.map((source) => source.split(" ")[0]).join(", ")}`);
    }
    if (result.warnings?.length) {
      notes.push(`${label}: ${result.warnings.join("; ")}`);
    }
  }
  const counts = `Connected to Supabase · ${supabaseStudentsCache.length} students · ${supabaseRecordsCache.length} score records · ${supabaseAttendanceCache.length} attendance records`;
  return notes.length ? `${counts} · ${notes.join(" · ")}` : counts;
}

const CURRICULUM = {
  Basic: [
    "English Language",
    "Mathematics",
    "Science",
    "Our World Our People",
    "Religious and Moral Education",
    "Ghanaian Language",
    "Creative Arts",
    "Physical Education",
  ],
  JHS: [
    "English Language",
    "Mathematics",
    "Integrated Science",
    "Social Studies",
    "Computing",
    "French",
    "Ghanaian Language",
    "Religious and Moral Education",
    "Career Technology",
    "Creative Arts and Design",
    "Physical and Health Education",
  ],
};
const SCHOOL_LEVELS = Object.keys(CURRICULUM);
const CLASSES_BY_LEVEL = {
  Basic: ["Basic 1", "Basic 2", "Basic 3", "Basic 4", "Basic 5", "Basic 6"],
  JHS: ["JHS 1", "JHS 2", "JHS 3"],
};
const COMPONENTS = [
  { key: "exam", label: "Exam", max: 50 },
  { key: "test1", label: "Test 1", max: 15 },
  { key: "test2", label: "Test 2", max: 15 },
  { key: "groupWork", label: "Group work", max: 10 },
  { key: "projectWork", label: "Project work", max: 10 },
];
const CLASS_ACTIVITY_COMPONENTS = COMPONENTS.filter(
  (component) => component.key !== "exam",
);
const GES_ASSESSMENT_WEIGHTS = { classActivities: 50, exam: 50 };
let supabaseRecordsCache = [];
let supabaseSubjectRows = [];
let supabaseSubjectsLoaded = false;
let supabaseDataLoadError = null;
let supabaseStudentsCache = [];
let supabaseAttendanceCache = [];
let recordClassStudentIds = null;
const recordClassStudentIdsByClass = new Map();
let recordClassLoading = false;
let recordClassLoadError = "";
let recordClassRequestId = 0;
let reportClassStudents = null;
let reportClassLoading = false;
let reportClassLoadError = "";
let supabaseReadDiagnostics = { scores: [], attendance: [] };

function firstPresent(row, ...keys) {
  for (const key of keys) {
    if (row?.[key] !== null && row?.[key] !== undefined) return row[key];
  }
  return undefined;
}

function normalizeAcademicTerm(value) {
  return safeText(value, "Term not set")
    .toLocaleLowerCase()
    .replace(/\s+/g, "")
    .replace(/[,.:;_-]/g, "");
}

function sameAcademicTerm(left, right) {
  return normalizeAcademicTerm(left) === normalizeAcademicTerm(right);
}

function normalizeClassLabel(value, level = "") {
  const source = safeText(value);
  if (!source) return "Class not set";
  const normalized = source.toLocaleLowerCase().replace(/\s+/g, " ").trim();
  const gradeWords = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const match = normalized.match(/^(basic|class)\s*(\d+|one|two|three|four|five|six)$/);
  const numericMatch = normalized.match(/^(\d+)$/);
  if (match || numericMatch) {
    const gradeValue = match ? match[2] : numericMatch[1];
    const grade = Number(gradeValue) || gradeWords[gradeValue];
    const targetLevel = !match && String(level).toLocaleLowerCase() === "jhs" ? "JHS" : "Basic";
    const maxGrade = targetLevel === "Basic" ? 6 : 3;
    if (grade >= 1 && grade <= maxGrade) return `${targetLevel} ${grade}`;
  }
  const jhsMatch = normalized.match(/^jhs\s*(\d+)$/);
  if (jhsMatch && Number(jhsMatch[1]) >= 1 && Number(jhsMatch[1]) <= 3)
    return `JHS ${Number(jhsMatch[1])}`;
  return source;
}

function sortClassLabels(values) {
  const order = [...CLASSES_BY_LEVEL.Basic, ...CLASSES_BY_LEVEL.JHS];
  return [...new Set(values.map((value) => normalizeClassLabel(value)).filter(Boolean))]
    .sort((a, b) => {
      const left = order.indexOf(a);
      const right = order.indexOf(b);
      if (left >= 0 || right >= 0) {
        if (left < 0) return 1;
        if (right < 0) return -1;
        if (left !== right) return left - right;
      }
      return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
    });
}

function classNameAliases(className) {
  const canonical = normalizeClassLabel(className);
  const match = canonical.match(/^(Basic|JHS)\s+(\d+)$/);
  if (!match) return [className];
  const [, level, number] = match;
  const aliases = level === "Basic"
    ? [`Basic ${number}`, `Basic${number}`, `Class ${number}`, `Class${number}`]
    : [`JHS ${number}`, `JHS${number}`];
  return [...new Set(aliases.flatMap((value) => [value, value.toLocaleLowerCase(), value.toLocaleUpperCase()]))];
}

async function fetchCompatibleRows(client, tables, label) {
  const allRows = [];
  const sources = [];
  const warnings = [];
  for (const table of tables) {
    const rows = [];
    let offset = 0;
    let tableError = null;
    while (true) {
      const { data, error } = await client
        .from(table)
        .select("*")
        .range(offset, offset + 999);
      if (error) {
        tableError = error;
        break;
      }
      const page = Array.isArray(data) ? data.filter((row) => row && typeof row === "object") : [];
      rows.push(...page);
      if (page.length < 1000) break;
      offset += 1000;
    }
    if (tableError) {
      warnings.push(`${table}: ${tableError.message}`);
      console.error(`Could not read ${label} from ${table}.`, tableError);
      continue;
    }
    if (rows.length) {
      sources.push(`${table} (${rows.length})`);
      allRows.push(...rows.map((row) => ({ ...row, __source_table: table })));
    }
  }
  const identity = (row) => {
    const studentId = firstPresent(row, "student_id", "studentId");
    const term = firstPresent(row, "term", "academic_term", "academicTerm");
    const subject = firstPresent(row, "subject", "subject_name", "department");
    const id = firstPresent(row, "record_id", "score_record_id", "score_id", "attendance_record_id", "attendance_id", "id");
    const parts = [studentId, subject, term]
      .map((value) => safeText(value).toLocaleLowerCase());
    return studentId && (label.includes("attendance") ? term : subject && term)
      ? parts.join("\u0000")
      : id !== undefined
        ? `${row.__source_table}:id:${id}`
        : `row:${JSON.stringify(Object.fromEntries(Object.entries(row).filter(([key]) => key !== "__source_table")))}`;
  };
  const uniqueRows = new Map();
  for (const row of allRows) {
    const key = identity(row);
    if (!uniqueRows.has(key)) uniqueRows.set(key, row);
  }
  if (!allRows.length && warnings.length === tables.length) {
    throw new Error(`Could not read ${label}: ${warnings.join("; ")}`);
  }
  if (!uniqueRows.size) {
    warnings.push(`No rows returned from ${tables.join(" or ")}; check table names and SELECT policies.`);
    console.warn(`${label} query returned no rows.`, warnings);
  }
  return {
    data: [...uniqueRows.values()],
    error: null,
    sources,
    warnings,
  };
}

function scoreFromSupabase(row) {
  const value = row && typeof row === "object" ? row : {};
  const className = normalizeClassLabel(firstPresent(value, "class_name", "className", "class"), safeText(value.level));
  return {
    id: safeText(firstPresent(value, "record_id", "score_record_id", "score_id", "id")),
    studentId: safeText(firstPresent(value, "student_id", "studentId")),
    studentName: safeText(firstPresent(value, "student_name", "studentName"), "Unnamed student"),
    className,
    level: safeText(value.level) || studentLevel("", className),
    department: safeText(firstPresent(value, "subject", "subject_name", "department")),
    term: safeText(firstPresent(value, "term", "academic_term", "academicTerm"), "Term not set"),
    test1: firstPresent(value, "test1", "test_1", "test1_score", "test_1_score") ?? null,
    test2: firstPresent(value, "test2", "test_2", "test2_score", "test_2_score") ?? null,
    groupWork: firstPresent(value, "group_work", "groupWork", "group_work_score") ?? null,
    projectWork: firstPresent(value, "project_work", "projectWork", "project_work_score") ?? null,
    exam: firstPresent(value, "exam", "examination", "exam_score") ?? null,
    createdAt: safeText(firstPresent(value, "created_at", "updated_at", "createdAt")),
  };
}

function attendanceFromSupabase(row) {
  const value = row && typeof row === "object" ? row : {};
  const className = normalizeClassLabel(firstPresent(value, "class_name", "className", "class"), safeText(value.level));
  return {
    studentId: safeText(firstPresent(value, "student_id", "studentId")),
    studentName: safeText(firstPresent(value, "student_name", "studentName"), "Unnamed student"),
    className,
    level: safeText(value.level) || studentLevel("", className),
    term: safeText(firstPresent(value, "term", "academic_term", "academicTerm"), "Term not set"),
    daysPresent: firstPresent(value, "days_present", "daysPresent", "attendance_days", "total_days_present") ?? null,
    updatedAt: safeText(firstPresent(value, "updated_at", "created_at", "updatedAt")),
  };
}

function safeText(value, fallback = "") {
  if (value === null || value === undefined) return fallback;
  const text = String(value).trim();
  return text || fallback;
}

function studentFromSupabase(row) {
  const value = row && typeof row === "object" ? row : {};
  const level = safeText(value.level);
  return {
    id: safeText(value.student_id),
    name: safeText(value.student_name, "Unnamed student"),
    level,
    className: normalizeClassLabel(firstPresent(value, "class_name", "className", "class"), level),
    gender: safeText(value.gender),
  };
}

function scoreToSupabase(record) {
  return {
    record_id: record.id,
    student_id: record.studentId,
    student_name: record.studentName,
    class_name: record.className,
    level: record.level,
    subject: record.department,
    term: record.term,
    test1: record.test1 ?? null,
    test2: record.test2 ?? null,
    group_work: record.groupWork ?? null,
    project_work: record.projectWork ?? null,
    exam: record.exam ?? null,
    created_at: record.createdAt || new Date().toISOString(),
  };
}

async function saveAttendanceRow(client, row, updateExisting = true) {
  const { data: existingRows, error: selectError } = await client
    .from("attendance")
    .select("student_id, term")
    .eq("student_id", row.student_id);
  if (selectError) throw selectError;
  const existing = (existingRows || []).find((item) => sameAcademicTerm(item.term, row.term));
  if (!existing) {
    const { error } = await client.from("attendance").insert(row);
    if (error) throw error;
    return;
  }
  if (!updateExisting) return;
  const { student_id, ...values } = row;
  const { error } = await client
    .from("attendance")
    .update(values)
    .eq("student_id", student_id)
    .eq("term", existing.term);
  if (error) throw error;
}

async function loadSupabaseSchoolData() {
  const client = supabase || (await supabaseInitialization);
  if (!client) throw new Error("Supabase is not initialized.");

  let [scoreResult, subjectResult, studentResult, attendanceResult] = await Promise.all([
    fetchCompatibleRows(client, ["scores"], "score records"),
    client.from("subjects").select("level, subject_name"),
    client.from("students").select("student_id, student_name, level, class_name, gender"),
    fetchCompatibleRows(client, ["attendance"], "attendance records"),
  ]);
  for (const result of [scoreResult, subjectResult, studentResult, attendanceResult]) {
    if (result.error) throw result.error;
  }

  const legacyRecords = readStorage(STORAGE_KEYS.records, []);
  const recordsToMigrate = Array.isArray(legacyRecords)
    ? legacyRecords.map(scoreToSupabase)
    : [];
  const legacyDepartments = readStorage(STORAGE_KEYS.departments, null);
  const legacyDepartmentRows = Array.isArray(legacyDepartments)
    ? legacyDepartments.map((subject) => ({ level: "Basic", subject_name: subject }))
    : SCHOOL_LEVELS.flatMap((level) =>
        (Array.isArray(legacyDepartments?.[level])
          ? legacyDepartments[level]
          : []
        ).map((subject) => ({ level, subject_name: subject })),
      );
  if (!(subjectResult.data || []).length && !legacyDepartmentRows.length) {
    legacyDepartmentRows.push(
      ...SCHOOL_LEVELS.flatMap((level) =>
        CURRICULUM[level].map((subject_name) => ({ level, subject_name })),
      ),
    );
  }
  const existingSubjects = new Set(
    (subjectResult.data || []).map((row) => `${row.level}\u0000${row.subject_name}`),
  );
  const subjectsToMigrate = legacyDepartmentRows.filter(
    (row) => !existingSubjects.has(`${row.level}\u0000${row.subject_name}`),
  );
  const legacyStudents = readStorage(STORAGE_KEYS.students, []);
  const legacyAttendance = readStorage(STORAGE_KEYS.attendance, []);
  const studentsToMigrate = (Array.isArray(legacyStudents) ? legacyStudents : [])
    .map((student) => ({
      student_id: String(student.id ?? student.studentId ?? ""),
      student_name: String(student.name ?? student.studentName ?? ""),
      level: studentLevel(student.level, student.className),
      class_name: String(student.className ?? ""),
      gender: student.gender || null,
    }))
    .filter((student) => student.student_id && student.student_name);
  const existingAttendanceIds = new Set((attendanceResult.data || []).map((row) => {
    const item = attendanceFromSupabase(row);
    return `${item.studentId}\u0000${normalizeAcademicTerm(item.term)}`;
  }));
  const attendanceToMigrate = (Array.isArray(legacyAttendance) ? legacyAttendance : [])
    .filter((item) => !existingAttendanceIds.has(`${item.studentId}\u0000${normalizeAcademicTerm(item.term)}`))
    .map((item) => ({
      student_id: item.studentId,
      student_name: item.studentName,
      class_name: item.className,
      level: item.level,
      term: item.term,
      days_present: item.daysPresent,
      updated_at: item.updatedAt || new Date().toISOString(),
    }));

  if (recordsToMigrate.length) {
    for (const record of recordsToMigrate) {
      const { data: existingRecord, error: selectError } = await client
        .from("scores")
        .select("record_id")
        .eq("record_id", record.record_id)
        .maybeSingle();
      if (selectError) throw selectError;

      const { record_id, ...recordValues } = record;
      const result = existingRecord
        ? await client.from("scores").update(recordValues).eq("record_id", record_id)
        : await client.from("scores").insert(record);
      if (result.error) throw result.error;
    }
  }
  if (subjectsToMigrate.length) {
    for (const subject of subjectsToMigrate) {
      const { data: existingSubject, error: selectError } = await client
        .from("subjects")
        .select("level")
        .eq("level", subject.level)
        .eq("subject_name", subject.subject_name)
        .maybeSingle();
      if (selectError) throw selectError;
      if (existingSubject) continue;
      const { error } = await client.from("subjects").insert(subject);
      if (error) throw error;
    }
  }
  if (studentsToMigrate.length) {
    for (const student of studentsToMigrate) {
      const { data: existingStudent, error: selectError } = await client
        .from("students")
        .select("student_id")
        .eq("student_id", student.student_id)
        .maybeSingle();
      if (selectError) throw selectError;
      if (existingStudent) continue;
      const { error } = await client.from("students").insert(student);
      if (error) throw error;
    }
  }
  if (attendanceToMigrate.length) {
    for (const row of attendanceToMigrate) {
      await saveAttendanceRow(client, row, false);
    }
  }

  if (recordsToMigrate.length || Array.isArray(legacyRecords))
    localStorage.removeItem(STORAGE_KEYS.records);
  if (legacyDepartments !== null)
    localStorage.removeItem(STORAGE_KEYS.departments);
  if (Array.isArray(legacyStudents)) localStorage.removeItem(STORAGE_KEYS.students);
  if (Array.isArray(legacyAttendance)) localStorage.removeItem(STORAGE_KEYS.attendance);

  if (recordsToMigrate.length || subjectsToMigrate.length || studentsToMigrate.length || attendanceToMigrate.length) {
    [scoreResult, subjectResult, studentResult, attendanceResult] = await Promise.all([
      fetchCompatibleRows(client, ["scores"], "score records"),
      client.from("subjects").select("level, subject_name"),
      client.from("students").select("student_id, student_name, level, class_name, gender"),
      fetchCompatibleRows(client, ["attendance"], "attendance records"),
    ]);
    for (const result of [scoreResult, subjectResult, studentResult, attendanceResult]) {
      if (result.error) throw result.error;
    }
  }

  supabaseRecordsCache = (scoreResult.data || []).map(scoreFromSupabase);
  supabaseSubjectRows = subjectResult.data || [];
  supabaseSubjectsLoaded = true;
  supabaseStudentsCache = (Array.isArray(studentResult.data) ? studentResult.data : [])
    .filter((row) => row && typeof row === "object")
    .map(studentFromSupabase)
    .filter((student) => student.id);
  const studentsById = new Map(supabaseStudentsCache.map((student) => [student.id, student]));
  supabaseRecordsCache = supabaseRecordsCache.map((record) => {
    const student = studentsById.get(record.studentId);
    return {
      ...record,
      studentName: record.studentName === "Unnamed student" ? student?.name || record.studentName : record.studentName,
      className: record.className === "Class not set" || !record.className ? student?.className || record.className : record.className,
      level: !record.level || record.level === "Basic" && student?.level === "JHS" ? student?.level || record.level : record.level,
    };
  });
  supabaseAttendanceCache = (attendanceResult.data || []).map(attendanceFromSupabase);
  supabaseReadDiagnostics = { scores: scoreResult, attendance: attendanceResult };
}

// The marking sheet is read-only during startup: loading a class roster must
// never migrate localStorage students back into Supabase. The selected class
// roster is fetched separately with an equality filter in setupTeacherSheets.
async function loadSupabaseTeacherSheetData() {
  const client = supabase || (await supabaseInitialization);
  if (!client) throw new Error("Supabase is not initialized.");
  const [scoreResult, subjectResult, studentResult, attendanceResult] = await Promise.all([
    fetchCompatibleRows(client, ["scores"], "score records"),
    client.from("subjects").select("level, subject_name"),
    client.from("students").select("student_id, student_name, level, class_name, gender"),
    fetchCompatibleRows(client, ["attendance"], "attendance records"),
  ]);
  for (const result of [scoreResult, subjectResult, studentResult, attendanceResult]) {
    if (result.error) throw result.error;
  }
  supabaseRecordsCache = (scoreResult.data || []).map(scoreFromSupabase);
  supabaseSubjectRows = subjectResult.data || [];
  supabaseSubjectsLoaded = supabaseSubjectRows.length > 0;
  supabaseStudentsCache = (Array.isArray(studentResult.data) ? studentResult.data : [])
    .filter((row) => row && typeof row === "object")
    .map(studentFromSupabase)
    .filter((student) => student.id);
  const studentsById = new Map(supabaseStudentsCache.map((student) => [student.id, student]));
  supabaseRecordsCache = supabaseRecordsCache.map((record) => {
    const student = studentsById.get(record.studentId);
    return {
      ...record,
      studentName: record.studentName === "Unnamed student" ? student?.name || record.studentName : record.studentName,
      className: record.className === "Class not set" || !record.className ? student?.className || record.className : record.className,
      level: !record.level || record.level === "Basic" && student?.level === "JHS" ? student?.level || record.level : record.level,
    };
  });
  supabaseAttendanceCache = (attendanceResult.data || []).map(attendanceFromSupabase);
  supabaseReadDiagnostics = { scores: scoreResult, attendance: attendanceResult };
}

function readStorage(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : JSON.parse(stored);
  } catch (error) {
    console.error(`Unable to read ${key} from browser storage.`, error);
    return fallback;
  }
}

function getSubjects() {
  if (supabaseSubjectsLoaded) {
    return Object.fromEntries(
      SCHOOL_LEVELS.map((level) => [
        level,
        supabaseSubjectRows
          .filter((row) => row.level === level)
          .map((row) => row.subject_name),
      ]),
    );
  }
  return Object.fromEntries(
    SCHOOL_LEVELS.map((level) => [
      level, [...(CURRICULUM[level] || [])],
    ]),
  );
}

function studentLevel(value, className = "") {
  const normalizedClass = String(className).trim().toLocaleUpperCase();
  if (/^JHS(?:\s|[1-3]|$)/.test(normalizedClass)) return "JHS";
  if (/^BASIC(?:\s|[1-6]|$)/.test(normalizedClass)) return "Basic";
  if (SCHOOL_LEVELS.includes(value)) return value;
  return "Basic";
}

function normalizeClassName(className, level) {
  const value = String(className).trim();
  const numberWords = ["one", "two", "three", "four", "five", "six"];
  const wordGrade = value
    .toLocaleLowerCase()
    .match(/\b(one|two|three|four|five|six)\b/)?.[0];
  const grade =
    value.match(/\d+/)?.[0] ||
    (wordGrade ? String(numberWords.indexOf(wordGrade) + 1) : "");
  const canonicalClass = (CLASSES_BY_LEVEL[level] || []).find(
    (name) => name.match(/\d+/)?.[0] === grade,
  );
  return (canonicalClass || value).replace(/\s+/g, "").toLocaleLowerCase();
}

function getRecords() {
  return supabaseRecordsCache.map((record) => {
        const level =
          record.level ||
          (record.department === "Social Studies"
            ? "JHS"
            : studentLevel("", record.className));
        return {
          ...record,
          level,
          department:
            record.department === "English"
              ? "English Language"
              : record.department,
        };
      });
}

function getStudents() {
  return supabaseStudentsCache.map((student) => ({ ...student }));
}

async function fetchStudentsByClass(className) {
  const client = supabase || (await supabaseInitialization);
  if (!client) throw new Error("Supabase is not initialized.");
  let query = client
    .from("students")
    .select("student_id, student_name, level, class_name, gender");
  if (className) query = query.in("class_name", classNameAliases(className));
  const { data, error } = await query.order("student_name", { ascending: true });
  if (error) throw error;
  return (Array.isArray(data) ? data : [])
    .filter((row) => row && typeof row === "object")
    .map(studentFromSupabase)
    .filter((student) => student.id);
}

function populateClassFilter(select, label = "All classes") {
  if (!select) return;
  const selected = select.value;
  const classes = sortClassLabels([
    ...CLASSES_BY_LEVEL.Basic,
    ...CLASSES_BY_LEVEL.JHS,
    ...getStudents().map((student) => student.className),
  ]);
  select.innerHTML = `<option value="">${label}</option>${classes.map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")}`;
  select.value = classes.includes(selected) ? selected : "";
}

async function loadSupabaseStudents() {
  const client = supabase || (await supabaseInitialization);
  if (!client) throw new Error("Supabase is not initialized.");
  const { data, error } = await client
    .from("students")
    .select("student_id, student_name, level, class_name, gender")
    .order("student_name", { ascending: true });
  if (error) throw error;
  supabaseStudentsCache = (Array.isArray(data) ? data : [])
    .filter((row) => row && typeof row === "object")
    .map(studentFromSupabase)
    .filter((student) => student.id);
  return supabaseStudentsCache;
}

function getAttendance() {
  return supabaseAttendanceCache.map((item) => ({ ...item }));
}

function generateStudentId() {
  const year = new Date().getFullYear();
  const prefix = `STU-ID-${year}-`;
  const nextNumber = supabaseStudentsCache.reduce((highest, student) => {
    const match = String(student.id).match(/^STU-ID-\d{4}-(\d+)$/);
    return match ? Math.max(highest, Number(match[1])) : highest;
  }, 0) + 1;
  return `${prefix}${String(nextNumber).padStart(4, "0")}`;
}

function escapeHTML(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}

function average(values) {
  const scores = values.filter(
    (value) =>
      value !== null &&
      value !== undefined &&
      value !== "" &&
      Number.isFinite(Number(value)) &&
      Number(value) >= 0 &&
      Number(value) <= 100,
  );
  return scores.length
    ? scores.reduce((sum, value) => sum + Number(value), 0) / scores.length
    : null;
}

function recordAverage(record) {
  const recorded = COMPONENTS.filter((component) =>
    hasScore(record, component.key),
  );
  if (!recorded.length) return null;
  const points = recorded.reduce(
    (sum, component) => sum + Number(record[component.key]),
    0,
  );
  const maximum = recorded.reduce(
    (sum, component) => sum + component.max,
    0,
  );
  return (points / maximum) * 100;
}

function scoreValue(record, key) {
  const value = record[key];
  return hasScore(record, key) ? Number(value).toFixed(1) : "—";
}

function hasScore(record, key) {
  const value = record[key];
  const component = COMPONENTS.find((item) => item.key === key);
  return (
    Boolean(component) &&
    value !== null &&
    value !== undefined &&
    value !== "" &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0 &&
    Number(value) <= component.max
  );
}

function terminalGrade(score) {
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  if (score >= 50) return "D";
  return "E";
}

function terminalReportScores(record) {
  const activityAverage = CLASS_ACTIVITY_COMPONENTS.every((component) =>
    hasScore(record, component.key),
  )
    ? CLASS_ACTIVITY_COMPONENTS.reduce(
        (sum, component) => sum + Number(record[component.key]),
        0,
      )
    : null;
  const classActivities = activityAverage;
  const exam = hasScore(record, "exam")
    ? Number(record.exam)
    : null;
  const total =
    classActivities === null || exam === null ? null : classActivities + exam;
  return {
    classActivities,
    exam,
    total,
    grade: total === null ? "Incomplete" : terminalGrade(total),
  };
}

function formatWeightedScore(score, maximum) {
  return score === null ? "—" : `${score.toFixed(1)} / ${maximum}`;
}

function formatAverage(value) {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

function setupMobileNavigation() {
  document.querySelectorAll(".sidebar").forEach((sidebar) => {
    const toggle = sidebar.querySelector(".nav-toggle");
    const nav = sidebar.querySelector(".side-nav");
    if (!toggle || !nav || toggle.dataset.ready === "true") return;
    if (!nav.id) nav.id = "school-navigation";
    toggle.dataset.ready = "true";
    const setOpen = (open) => {
      sidebar.classList.toggle("nav-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
    };
    toggle.addEventListener("click", () => setOpen(!sidebar.classList.contains("nav-open")));
    nav.addEventListener("click", () => setOpen(false));
    window.matchMedia("(min-width: 681px)").addEventListener("change", (event) => {
      if (event.matches) setOpen(false);
    });
  });
}

function renderSidebar() {
  const currentPage = document.body.dataset.page;
  const root =
    location.pathname.includes("/admin/") ||
    location.pathname.includes("/teachers/")
      ? "../"
      : "";
  const links = [
    {
      page: "overview",
      href: `${root}index.html`,
      icon: "⌂",
      label: "Dashboard",
    },
    {
      page: "students",
      href: `${root}admin/students.html`,
      icon: "♙",
      label: "Students",
    },
    {
      page: "teacher-sheets",
      href: `${root}teachers/class-lists.html`,
      icon: "▤",
      label: "Marking",
    },
    {
      page: "records",
      href: `${root}records.html`,
      icon: "▧",
      label: "Records",
    },
    { page: "review", href: `${root}review.html`, icon: "✓", label: "Review" },
    {
      page: "departments",
      href: `${root}departments.html`,
      icon: "◫",
      label: "Subjects",
    },
    {
      page: "reports",
      href: `${root}reports.html`,
      icon: "▥",
      label: "Reports",
    },
    { page: "login", href: `${root}login.html`, icon: "↪", label: "Sign in" },
  ];
  const role = window.schoolUserProfile?.role;
  if (["principal", "administrator"].includes(role)) {
    links.unshift({ page: "principal", href: `${root}admin/principal.html`, icon: "▦", label: "Principal" });
  }
  if (role && !["principal", "administrator"].includes(role)) {
    const hiddenPages = new Set(["students", "departments"]);
    for (let index = links.length - 1; index >= 0; index -= 1) {
      if (hiddenPages.has(links[index].page)) links.splice(index, 1);
    }
  }
  document.getElementById("sidebar").innerHTML = `
    <a class="brand" href="${root}index.html" target="_self" aria-label="Y_Cohde Academy dashboard">
      <span class="brand-mark" aria-hidden="true"><img class="brand-crest" src="${root}school-crest.png" alt=""></span>
      <span class="brand-name">Y_Cohde Academy<small>STRENGTH · ENDURANCE · GOALS</small></span>
    </a>
    <button class="nav-toggle" type="button" aria-controls="school-navigation" aria-expanded="false" aria-label="Open navigation"><span class="nav-toggle-bars" aria-hidden="true"></span><span class="sr-only">Open navigation</span></button>
    <nav class="side-nav" id="school-navigation" aria-label="Main navigation">
      ${links
        .map(
          (link) => `
        <a class="nav-link${currentPage === link.page ? " active" : ""}" href="${link.href}" target="_self"${currentPage === link.page ? ' aria-current="page"' : ""}>
          <span class="nav-icon" aria-hidden="true">${link.icon}</span><span>${link.label}</span>
        </a>
      `,
        )
        .join("")}
    </nav>
    <div class="sidebar-footer">
      <div class="teacher-avatar" aria-hidden="true">JS</div>
      <div><strong>${escapeHTML(window.schoolUserProfile?.displayName || "School workspace")}</strong><small>${window.schoolUserProfile ? escapeHTML(window.schoolUserProfile.role === "teacher" ? "Teacher" : window.schoolUserProfile.role === "subjectTeacher" ? `${window.schoolUserProfile.subject} teacher` : "Class teacher") : "Academic management"}</small></div>
      ${window.schoolUserProfile ? '<button class="button button-secondary" id="school-sign-out" type="button">Sign out</button>' : ""}
    </div>`;
  setupMobileNavigation();
  document.getElementById("school-sign-out")?.addEventListener("click", async () => {
    await supabase.auth.signOut();
    location.replace(`${root}login.html`);
  });
}

async function initializeSchoolRoleAccess() {
  const page = document.body.dataset.page;
  if (page === "login" || page === "principal") return true;
  const authService = await import("./school-auth.js");
  await supabaseInitialization;
  const profile = await authService.getSchoolProfile();
  const root = page === "students" ? "../" : "";
  if (!profile) {
    location.replace(`${root}login.html?error=role`);
    return false;
  }
  if (profile.status !== "active" || !["principal", "teacher"].includes(profile.role)) {
    await authService.supabase.auth.signOut();
    location.replace(`${root}login.html?error=role`);
    return false;
  }
  if (["principal", "administrator"].includes(profile.role)) {
    location.replace(`${root}admin/principal.html`);
    return false;
  }
  const allowedPages = new Set(["overview", "teacher-sheets", "records", "review", "reports"]);
  if (!allowedPages.has(page)) {
    location.replace(`${root}teachers/class-lists.html`);
    return false;
  }
  window.schoolUserProfile = profile;
  return true;
}

function applySchoolRoleScope() {
  const profile = window.schoolUserProfile;
  if (!profile) return;
  if (profile.role === "teacher") return;
  const assignedClasses = profile.role === "classTeacher"
    ? [profile.className]
    : Array.isArray(profile.classes) ? profile.classes : [];
  const classSet = new Set(assignedClasses.map((name) => normalizeClassLabel(name)));
  supabaseStudentsCache = supabaseStudentsCache.filter((student) => classSet.has(normalizeClassLabel(student.className)));
  const studentIds = new Set(supabaseStudentsCache.map((student) => String(student.id)));
  supabaseRecordsCache = supabaseRecordsCache.filter((record) => {
    const inClass = classSet.has(normalizeClassLabel(record.className)) || studentIds.has(String(record.studentId));
    return inClass && (profile.role !== "subjectTeacher" || record.department === profile.subject);
  });
  supabaseAttendanceCache = profile.role === "subjectTeacher"
    ? []
    : supabaseAttendanceCache.filter((item) => classSet.has(normalizeClassLabel(item.className)) || studentIds.has(String(item.studentId)));
  supabaseSubjectRows = profile.role === "subjectTeacher"
    ? supabaseSubjectRows.filter((row) => row.subject_name === profile.subject)
    : supabaseSubjectRows;
}

function updateDepartmentSelects() {
  const departments = getSubjects();
  const filter = document.getElementById("record-department");
  if (filter) {
    const selected = filter.value;
    filter.innerHTML = `<option value="">All subjects</option>${SCHOOL_LEVELS.map(
      (level) =>
        `<optgroup label="${level}">${departments[level]
          .map(
            (subject) =>
              `<option value="${escapeHTML(JSON.stringify([level, subject]))}">${escapeHTML(subject)}</option>`,
          )
          .join("")}</optgroup>`,
    ).join("")}`;
    filter.value = departments[JSON.parse(selected || '["",""]')[0]]?.includes(
      JSON.parse(selected || '["",""]')[1],
    )
      ? selected
      : "";
  }
}

function emptyState(title, message, action = "") {
  return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">⌑</span><h3>${title}</h3><p>${message}</p>${action}</div>`;
}

function renderOverview() {
  const records = getRecords();
  const reviewTerm = getReviewTerm(records);
  const reviewItems = getReviewItems(reviewTerm);
  const outstanding = reviewItems.filter((item) => item.incompleteStudents > 0);
  const subjects = getSubjects();
  document.getElementById("stat-entries").textContent = records.length;
  document.getElementById("stat-departments").textContent =
    SCHOOL_LEVELS.reduce((count, level) => count + subjects[level].length, 0);
  document.getElementById("stat-students").textContent = getStudents().length;
  document.getElementById("stat-average").textContent = formatAverage(
    average(
      records.flatMap((record) =>
        COMPONENTS.map((component) => record[component.key]),
      ),
    ),
  );

  const recent = [...records]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);
  document.getElementById("recent-records").innerHTML = recent.length
    ? `
    <div class="table-wrap"><table>
      <thead><tr><th>Student</th><th>Level / subject</th><th>Class</th><th>Average</th></tr></thead>
      <tbody>${recent
        .map(
          (record) => `
        <tr><td><div class="student-cell"><span class="student-avatar">${escapeHTML(record.studentName.trim().charAt(0).toUpperCase())}</span><span><strong>${escapeHTML(record.studentName)}</strong><small>${escapeHTML(record.studentId)}</small></span></div></td>
        <td>${escapeHTML(record.level)} · ${escapeHTML(record.department)}</td><td>${escapeHTML(record.className)}</td><td><span class="score-badge">${formatAverage(recordAverage(record))}</span></td></tr>
      `,
        )
        .join("")}</tbody>
    </table></div>    `
    : emptyState(
        "No score entries yet",
        "Once a teacher adds student scores, the latest entries will show here.",
        '<a class="text-link" href="teachers/class-lists.html" target="_self">Open teacher sheets →</a>',
      );

  const subjectList = SCHOOL_LEVELS.flatMap((level) =>
    subjects[level].map((subject) => ({ level, subject })),
  );
  document.getElementById("department-summary").innerHTML = subjectList
    .map(({ level, subject }, index) => {
      const count = records.filter(
        (record) => record.level === level && record.department === subject,
      ).length;
      const colors = ["bar-violet", "bar-blue", "bar-green", "bar-amber"];
      return `<div class="department-row"><div class="department-row-top"><span><i class="department-dot ${colors[index % colors.length]}"></i>${escapeHTML(level)} · ${escapeHTML(subject)}</span><strong>${count}</strong></div><div class="progress-track"><span class="${colors[index % colors.length]}" style="width:${records.length ? Math.max(4, (count / records.length) * 100) : 0}%"></span></div></div>`;
    })
    .join("");
  document.getElementById("review-summary").innerHTML = outstanding.length
    ? `
    <p class="review-summary-count"><strong>${outstanding.length}</strong> class and subject combinations need marks for ${escapeHTML(reviewTerm)}.</p>
    <ul class="review-summary-list">${outstanding
      .slice(0, 5)
      .map(
        (item) => `
      <li><span><strong>${escapeHTML(item.className)} · ${escapeHTML(item.subject)}</strong><small>${item.incompleteStudents} of ${item.totalStudents} students need marks</small></span>
      <a class="text-link" href="${teacherSheetHref(item, reviewTerm)}">Review →</a></li>`,
      )
      .join("")}</ul>
    <a class="text-link review-all-link" href="review.html">Open review file →</a>
  `
    : reviewItems.length
      ? emptyState(
          "All marks are up to date",
          `No outstanding student marks for ${escapeHTML(reviewTerm)}.`,
          '<a class="text-link" href="review.html">Open review file →</a>',
        )
      : emptyState(
          "No classes to review",
          "Register students and assign them to classes to see marking progress.",
          '<a class="text-link" href="admin/students.html">Open student register →</a>',
        );
}

function getReviewTerm(records = getRecords()) {
  const terms = [
    ...new Set(records.map((record) => record.term).filter(Boolean)),
  ].sort();
  return terms[terms.length - 1] || `Term 1, ${new Date().getFullYear()}`;
}

function getReviewItems(term, rosterStudents = getStudents(), selectedClass = "") {
  const students = selectedClass
    ? rosterStudents.filter((student) => student.className === selectedClass)
    : rosterStudents;
  const departments = getSubjects();
  const records = getRecords();
  const classes = [
    ...new Map(
      students.map((student) => {
        const level = studentLevel(student.level, student.className);
        return [
          `${level}\u0000${student.className}`,
          { level, className: student.className },
        ];
      }),
    ).values(),
  ];

  return classes.flatMap(({ level, className }) => {
    const roster = students.filter(
      (student) =>
        studentLevel(student.level, student.className) === level &&
        student.className === className,
    );
    return departments[level].map((subject) => {
      const missingByComponent = Object.fromEntries(
        COMPONENTS.map((component) => [component.key, 0]),
      );
      let incompleteStudents = 0;
      let studentsWithoutRecords = 0;
      for (const student of roster) {
        const record = records.find(
          (item) =>
            item.studentId === student.id &&
            normalizeClassLabel(item.className) === normalizeClassLabel(className) &&
            item.level === level &&
            item.department === subject &&
            sameAcademicTerm(item.term, term),
        );
        if (!record) {
          studentsWithoutRecords += 1;
          incompleteStudents += 1;
          COMPONENTS.forEach((component) => {
            missingByComponent[component.key] += 1;
          });
          continue;
        }
        const missing = COMPONENTS.filter(
          (component) => !hasScore(record, component.key),
        );
        if (missing.length) incompleteStudents += 1;
        missing.forEach((component) => {
          missingByComponent[component.key] += 1;
        });
      }
      return {
        level,
        className,
        subject,
        totalStudents: roster.length,
        incompleteStudents,
        studentsWithoutRecords,
        missingByComponent,
      };
    });
  });
}

function teacherSheetHref(item, term) {
  const params = new URLSearchParams({
    level: item.level,
    className: item.className,
    subject: item.subject,
    term,
  });
  return `teachers/class-lists.html?${params}`;
}

function setupReview() {
  const termInput = document.getElementById("review-term");
  if (!termInput) return;
  const classFilter = document.getElementById("review-class");
  let reviewStudents = getStudents();
  let rosterRequest = 0;
  populateClassFilter(classFilter);
  termInput.value =
    new URLSearchParams(location.search).get("term") || getReviewTerm();
  const render = () => {
    const term = termInput.value.trim();
    const items = term ? getReviewItems(term, reviewStudents, classFilter.value) : [];
    const outstanding = items.filter((item) => item.incompleteStudents > 0);
    const completeCount = items.length - outstanding.length;
    document.getElementById("review-class-count").textContent =
      outstanding.length;
    document.getElementById("review-student-count").textContent =
      outstanding.reduce((sum, item) => sum + item.incompleteStudents, 0);
    document.getElementById("review-complete-count").textContent =
      completeCount;
    document.getElementById("review-table").innerHTML = !term
      ? emptyState(
          "Enter an academic term",
          "Choose the term you want to check.",
        )
      : !items.length
        ? emptyState(
            "No classes to review",
            "Register students and assign them to classes to see marking progress.",
          )
        : `
        <div class="table-wrap"><table class="review-table">
          <thead><tr><th>Class</th><th>Subject</th><th>Status</th><th>Students</th><th>Recorded</th><th>Not recorded</th>${COMPONENTS.map((component) => `<th>${escapeHTML(component.label)} missing</th>`).join("")}<th>Action</th></tr></thead>
          <tbody>${items
            .map((item) => {
              const status =
                item.incompleteStudents === 0
                  ? "Recorded"
                  : item.studentsWithoutRecords === item.totalStudents
                    ? "Not recorded"
                    : "In progress";
              const statusClass = status.toLocaleLowerCase().replace(" ", "-");
              return `<tr>
            <td><strong>${escapeHTML(item.className)}</strong><small class="cell-subtext">${escapeHTML(item.level)}</small></td>
            <td>${escapeHTML(item.subject)}</td>
            <td><span class="record-status status-${statusClass}">${status}</span></td>
            <td>${item.totalStudents}</td><td>${item.totalStudents - item.incompleteStudents}</td><td>${item.incompleteStudents}</td>
            ${COMPONENTS.map((component) => `<td>${item.missingByComponent[component.key]}</td>`).join("")}
            <td>${
              item.incompleteStudents
                ? `<a class="button button-primary review-action" href="${teacherSheetHref(item, term)}">Continue marking</a>`
                : '<span class="review-done">Complete</span>'
            }</td>
          </tr>`;
            })
            .join("")}</tbody>
        </table></div>
        <p class="table-footnote">Showing all ${items.length} class and subject combinations for ${escapeHTML(term)}: ${completeCount} recorded, ${outstanding.length} still need marks.</p>
      `;
  };
  registerDataRefresher(render);
  registerDataRefresher(() => populateClassFilter(classFilter));
  classFilter.addEventListener("change", async () => {
    const selectedClass = classFilter.value;
    const requestId = ++rosterRequest;
    if (!selectedClass) {
      reviewStudents = getStudents();
      render();
      return;
    }
    document.getElementById("review-table").innerHTML = '<p class="chart-empty">Loading students for this class…</p>';
    try {
      reviewStudents = await fetchStudentsByClass(selectedClass);
      if (requestId !== rosterRequest || classFilter.value !== selectedClass) return;
    } catch (error) {
      console.error("Could not load class students for review.", error);
      reviewStudents = [];
    }
    render();
  });
  termInput.addEventListener("input", render);
  termInput.addEventListener("change", render);
  render();
}

function renderDepartments() {
  const departments = getSubjects();
  const records = getRecords();
  document.getElementById("department-count").textContent =
    SCHOOL_LEVELS.reduce(
      (count, level) => count + departments[level].length,
      0,
    );
  document.getElementById("department-list").innerHTML = SCHOOL_LEVELS.map(
    (level) => `
    <h3 class="subject-level-heading">${level} subjects</h3>
    <ul class="department-list">${departments[level]
      .map((subject) => {
        const count = records.filter(
          (record) => record.level === level && record.department === subject,
        ).length;
        return `<li><span class="department-list-icon">◫</span><span class="department-list-name"><strong>${escapeHTML(subject)}</strong><small>${count} ${count === 1 ? "score entry" : "score entries"}</small></span><button class="icon-button delete-department" type="button" data-level="${level}" data-subject="${escapeHTML(subject)}" aria-label="Remove ${escapeHTML(subject)} from ${level}"${count ? ' disabled title="Subject has score entries"' : ' title="Remove subject"'}>×</button></li>`;
      })
      .join("")}</ul>`,
  ).join("");
}

function setupDepartmentForm() {
  const form = document.getElementById("department-form");
  if (!form) return;
  registerDataRefresher(() => {
    updateDepartmentSelects();
    renderDepartments();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const input = data.get("departmentName").toString().trim();
    const level = data.get("level").toString();
    const message = document.getElementById("department-message");
    const departments = getSubjects();
    if (!SCHOOL_LEVELS.includes(level)) {
      message.textContent = "Choose Basic or JHS.";
      message.className = "form-message error";
      return;
    }
    if (!input) {
      message.textContent = "Enter a subject name.";
      message.className = "form-message error";
      return;
    }
    if (
      departments[level].some(
        (subject) => subject.toLocaleLowerCase() === input.toLocaleLowerCase(),
      )
    ) {
      message.textContent = "That subject already exists for this level.";
      message.className = "form-message error";
      return;
    }
    try {
      const client = supabase || (await supabaseInitialization);
      if (!client) throw new Error("Supabase is not initialized.");
      const { data: existingSubject, error: selectError } = await client
        .from("subjects")
        .select("level")
        .eq("level", level)
        .eq("subject_name", input)
        .maybeSingle();
      if (selectError) throw selectError;
      if (existingSubject) {
        throw new Error("That subject already exists for this level.");
      }
      const { error } = await client.from("subjects").insert({
        level,
        subject_name: input,
      });
      if (error) throw error;
    } catch (error) {
      console.error("Could not save this subject to Supabase.", error);
      message.textContent =
        `Could not save this subject to Supabase: ${error.message || "check the subjects table and permissions."}`;
      message.className = "form-message error";
      return;
    }
    supabaseSubjectRows = [
      ...supabaseSubjectRows.filter(
        (row) => row.level !== level || row.subject_name !== input,
      ),
      { level, subject_name: input },
    ];
    form.reset();
    message.textContent = `${input} added to ${level}.`;
    message.className = "form-message success";
    updateDepartmentSelects();
    renderDepartments();
  });
  document
    .getElementById("department-list")
    .addEventListener("click", async (event) => {
      const button = event.target.closest(".delete-department");
      if (!button || button.disabled) return;
      const { level, subject } = button.dataset;
      try {
        const client = supabase || (await supabaseInitialization);
        if (!client) throw new Error("Supabase is not initialized.");
        const { error } = await client
          .from("subjects")
          .delete()
          .eq("level", level)
          .eq("subject_name", subject);
        if (error) throw error;
      } catch (error) {
        console.error("Could not remove this subject from Supabase.", error);
        const message = document.getElementById("department-message");
        message.textContent =
          `Could not remove this subject from Supabase: ${error.message || "check the subjects table and permissions."}`;
        message.className = "form-message error";
        return;
      }
      supabaseSubjectRows = supabaseSubjectRows.filter(
        (row) => row.level !== level || row.subject_name !== subject,
      );
      updateDepartmentSelects();
      renderDepartments();
    });
}

function renderRecords() {
  const target = document.getElementById("records-table");
  if (!target) return;
  const search = document
    .getElementById("record-search")
    .value.trim()
    .toLocaleLowerCase();
  const department = document.getElementById("record-department").value;
  const selectedClass = document.getElementById("record-class")?.value || "";
  const classStudentIds = recordClassStudentIds;
  if (selectedClass && recordClassLoading) {
    target.innerHTML = '<p class="chart-empty">Loading students for this class…</p>';
    return;
  }
  if (selectedClass && recordClassLoadError) {
    target.innerHTML = emptyState(
      "Could not load this class",
      recordClassLoadError,
    );
    return;
  }
  const [selectedLevel, selectedSubject] = department
    ? JSON.parse(department)
    : [];
  const records = getRecords()
    .filter((record) => {
      const matchesSearch = [
        record.studentName,
        record.studentId,
        record.className,
        record.term,
      ].some((value) => safeText(value).toLocaleLowerCase().includes(search));
      return (
        matchesSearch &&
        (!selectedClass || (classStudentIds && classStudentIds.has(String(record.studentId)))) &&
        (!department ||
          (record.level === selectedLevel &&
            record.department === selectedSubject))
      );
    })
    .sort((a, b) => safeText(b.createdAt).localeCompare(safeText(a.createdAt)));
  target.innerHTML = records.length
    ? `
    <div class="table-wrap"><table class="records-table">
      <thead><tr><th>Student</th><th>Level / subject</th><th>Term</th>${COMPONENTS.map((component) => `<th>${escapeHTML(component.label)}</th>`).join("")}<th>Average</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${records
        .map(
          (record) => `
        <tr>
          <td><div class="student-cell"><span class="student-avatar">${escapeHTML(safeText(record.studentName, "?").charAt(0).toUpperCase())}</span><span><strong>${escapeHTML(safeText(record.studentName, "Unnamed student"))}</strong><small>${escapeHTML(safeText(record.studentId, "No ID"))}</small></span></div></td>
          <td><strong>${escapeHTML(safeText(record.level, "Level not set"))} · ${escapeHTML(safeText(record.department, "Subject not set"))}</strong><small class="cell-subtext">${escapeHTML(safeText(record.className, "Class not set"))}</small></td>
          <td>${escapeHTML(safeText(record.term, "Term not set"))}</td>
          ${COMPONENTS.map((component) => `<td>${scoreValue(record, component.key)}</td>`).join("")}
          <td><span class="score-badge">${formatAverage(recordAverage(record))}</span></td>
          <td><button class="icon-button delete-record" type="button" data-id="${escapeHTML(safeText(record.id))}" aria-label="Delete score record for ${escapeHTML(safeText(record.studentName, "this student"))}" title="Delete record">×</button></td>
        </tr>`,
        )
        .join("")}</tbody>
    </table></div>
    <p class="table-footnote">Showing ${records.length} ${records.length === 1 ? "record" : "records"} · Average is calculated across recorded assessment scores.</p>
  `
    : emptyState(
      search || department || selectedClass ? "No matching records" : "No score entries yet",
        search || department || selectedClass
          ? "Try a different search, class, or department filter."
          : "Score entries added by teachers will appear here.",
        !search && !department && !selectedClass
          ? '<a class="text-link" href="teachers/class-lists.html" target="_self">Open teacher sheets →</a>'
          : "",
      );
}

function setupRecords() {
  const search = document.getElementById("record-search");
  if (!search) return;
  registerDataRefresher(() => {
    updateDepartmentSelects();
    populateClassFilter(document.getElementById("record-class"));
    renderRecords();
  });
  const classFilter = document.getElementById("record-class");
  populateClassFilter(classFilter);
  classFilter.addEventListener("change", async () => {
    const selectedClass = classFilter.value;
    const requestId = ++recordClassRequestId;
    recordClassLoadError = "";
    if (!selectedClass) {
      recordClassStudentIds = null;
      recordClassLoading = false;
      renderRecords();
      return;
    }
    const cachedIds = recordClassStudentIdsByClass.get(selectedClass);
    if (cachedIds) {
      recordClassStudentIds = cachedIds;
      recordClassLoading = false;
      renderRecords();
      return;
    }
    recordClassStudentIds = null;
    recordClassLoading = true;
    renderRecords();
    try {
      const roster = await fetchStudentsByClass(selectedClass);
      if (requestId !== recordClassRequestId || classFilter.value !== selectedClass) return;
      recordClassStudentIds = new Set(roster.map((student) => student.id));
      recordClassStudentIdsByClass.set(selectedClass, recordClassStudentIds);
    } catch (error) {
      if (requestId !== recordClassRequestId) return;
      console.error("Could not load class students for records.", error);
      recordClassLoadError = error.message || "Check the Supabase students table and read policies.";
    } finally {
      if (requestId === recordClassRequestId) recordClassLoading = false;
    }
    if (requestId === recordClassRequestId) renderRecords();
  });
  search.addEventListener("input", renderRecords);
  document
    .getElementById("record-department")
    .addEventListener("change", renderRecords);
  document
    .getElementById("records-table")
    .addEventListener("click", async (event) => {
      const button = event.target.closest(".delete-record");
      if (!button) return;
      if (!window.confirm("Delete this score record? This cannot be undone."))
        return;
      const nextRecords = getRecords().filter(
        (record) => record.id !== button.dataset.id,
      );
      try {
        const client = supabase || (await supabaseInitialization);
        if (!client) throw new Error("Supabase is not initialized.");
        const { error } = await client
          .from("scores")
          .delete()
          .eq("record_id", button.dataset.id);
        if (error) throw error;
      } catch (error) {
        console.error("Could not delete the score from Supabase.", error);
        window.alert(`Could not delete the score from Supabase: ${error.message}`);
        return;
      }
      supabaseRecordsCache = nextRecords;
      renderRecords();
      refreshDataViews(STORAGE_KEYS.records);
    });
}

function updateReportTermOptions() {
  const termSelect = document.getElementById("report-term");
  if (!termSelect) return;
  const selectedTerm = termSelect.value;
  const termsByKey = new Map();
  for (const value of [
    ...getRecords().map((record) => record.term),
    ...getAttendance().map((item) => item.term),
  ]) {
    const term = safeText(value, "Term not set");
    const key = normalizeAcademicTerm(term);
    if (!termsByKey.has(key)) termsByKey.set(key, term);
  }
  const terms = [...termsByKey.values()].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
  );
  termSelect.innerHTML = `<option value="">All terms</option>${terms
    .map(
      (term) =>
        `<option value="${escapeHTML(term)}">${escapeHTML(term)}</option>`,
    )
    .join("")}`;
  termSelect.value = terms.includes(selectedTerm) ? selectedTerm : "";
}

function updateTerminalPrintTemplate(student, term, report, attendanceRecord) {
  const rosterStudent = student
    ? getStudents().find((item) => String(item.id) === String(student.studentId))
    : null;
  const className = rosterStudent?.className || student?.className || "";
  const level = studentLevel(rosterStudent?.level || report[0]?.level || "", className);
  const academicYear = String(term || "").match(
    /\b20\d{2}(?:\s*[-/]\s*(?:20)?\d{2})?\b/,
  )?.[0] || "Not specified";
  const setText = (id, value) => {
    document.getElementById(id).textContent = value || "";
  };

  setText("terminal-school-name", "Y_Cohde Academy");
  setText("terminal-academic-year", academicYear);
  setText("terminal-term", term);
  setText("terminal-student-name", student?.studentName);
  setText("terminal-student-class", className);
  setText("terminal-admission-number", rosterStudent?.id || student?.studentId);
  setText("terminal-student-gender", rosterStudent?.gender || "Not recorded");
  setText(
    "terminal-total-attendance",
    attendanceRecord ? `${attendanceRecord.daysPresent} days` : "Not recorded",
  );

  const subjectNames = student
    ? [...new Set([...(getSubjects()[level] || []), ...report.map((record) => record.department)])]
    : [];
  const results = subjectNames.map((subject) => {
    const record = report.find(
      (item) => item.department === subject && item.level === level,
    );
    return { subject, record, scores: record ? terminalReportScores(record) : null };
  });
  const rows = results.map(({ subject, scores }) => `
    <tr>
      <td>${escapeHTML(subject)}</td>
      <td>${scores?.classActivities === null || !scores ? "" : scores.classActivities.toFixed(1)}</td>
      <td>${scores?.exam === null || !scores ? "" : scores.exam.toFixed(1)}</td>
      <td>${scores?.total === null || !scores ? "" : scores.total.toFixed(1)}</td>
      <td>${scores?.total === null || !scores ? "" : scores.grade}</td>
    </tr>`);
  while (rows.length < 11) rows.push("<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td></tr>");
  document.getElementById("terminal-subject-rows").innerHTML = rows.join("");

  const completed = results.filter(({ scores }) => scores?.total !== null && scores);
  const totalScore = completed.reduce((sum, item) => sum + item.scores.total, 0);
  const averageScore = completed.length ? totalScore / completed.length : null;
  setText(
    "terminal-total-score",
    completed.length ? `${totalScore.toFixed(1)} / ${(completed.length * 100).toFixed(0)}` : "",
  );
  setText(
    "terminal-average-score",
    averageScore === null ? "" : `${averageScore.toFixed(1)}%`,
  );

  const classAverages = new Map();
  getRecords()
    .filter((record) => sameAcademicTerm(record.term, term) && normalizeClassLabel(record.className) === normalizeClassLabel(className))
    .forEach((record) => {
      const score = terminalReportScores(record).total;
      if (score === null) return;
      const studentScores = classAverages.get(record.studentId) || [];
      studentScores.push(score);
      classAverages.set(record.studentId, studentScores);
    });
  const rankedStudents = [...classAverages].map(([studentId, scores]) => ({
    studentId,
    average: average(scores),
  }));
  const studentRank = rankedStudents.find(
    (item) => String(item.studentId) === String(student?.studentId),
  );
  const classPosition = studentRank
    ? `${1 + rankedStudents.filter((item) => item.average > studentRank.average).length} of ${rankedStudents.length}`
    : "";
  setText("terminal-class-position", classPosition);

  const bestSix = completed
    .slice()
    .sort((a, b) => b.scores.total - a.scores.total)
    .slice(0, 6);
  const gradePoints = { A: 1, B: 2, C: 3, D: 4, E: 5 };
  const isJhs = level === "JHS";
  setText(
    "terminal-best-six",
    isJhs && bestSix.length === 6
      ? bestSix.map((item) => `${item.subject} (${item.scores.total.toFixed(1)})`).join(", ")
      : isJhs ? "Incomplete" : "Not applicable",
  );
  setText(
    "terminal-aggregate",
    isJhs && bestSix.length === 6
      ? String(bestSix.reduce((sum, item) => sum + gradePoints[item.scores.grade], 0))
      : isJhs ? "Incomplete" : "Not applicable",
  );
}

function renderReports() {
  const term = document.getElementById("report-term").value;
  const selectedClass = document.getElementById("report-class")?.value || "";
  const rosterById = new Map(
    [...getStudents(), ...(reportClassStudents || [])].map((student) => [
      String(student.id), student.className,
    ]),
  );
  const belongsToClass = (row) => !selectedClass ||
    normalizeClassLabel(row.className) === normalizeClassLabel(selectedClass) ||
    normalizeClassLabel(rosterById.get(String(row.studentId))) === normalizeClassLabel(selectedClass);
  const records = getRecords().filter(
    (record) => (!term || sameAcademicTerm(record.term, term)) && belongsToClass(record),
  );
  const attendance = getAttendance().filter(
    (item) => (!term || sameAcademicTerm(item.term, term)) && belongsToClass(item),
  );
  const studentSelect = document.getElementById("report-student");
  const students = selectedClass && reportClassStudents
    ? reportClassStudents.map((student) => ({
        studentId: student.id, studentName: student.name, className: student.className,
      }))
    : [
    ...new Map([
      ...getStudents().filter((student) => student.id).map((student) => [
        student.id,
        { studentId: student.id, studentName: student.name, className: student.className },
      ]),
      ...records.map((record) => [
        record.studentId,
        {
          studentId: record.studentId,
          studentName: record.studentName,
          className: record.className,
        },
      ]),
      ...attendance.map((item) => [
        item.studentId,
        {
          studentId: item.studentId,
          studentName: item.studentName,
          className: item.className,
        },
      ]),
    ]).values(),
  ].filter((student) => student.studentId && (!selectedClass || normalizeClassLabel(student.className) === normalizeClassLabel(selectedClass)))
    .sort((a, b) => safeText(a.studentName).localeCompare(safeText(b.studentName)));
  const selected = studentSelect.value;
  studentSelect.innerHTML = `<option value="">Choose a student</option>${students
    .map(
      (student) =>
        `<option value="${escapeHTML(student.studentId)}">${escapeHTML(student.studentName)} · ${escapeHTML(student.className)}</option>`,
    )
    .join("")}`;
  studentSelect.value = students.some(
    (student) => student.studentId === selected,
  )
    ? selected
    : "";
  const report = term
    ? records.filter((record) => String(record.studentId) === studentSelect.value)
    : [];
  const selectedStudent = students.find(
    (student) => String(student.studentId) === studentSelect.value,
  );
  const studentAttendance = attendance.find(
    (item) => String(item.studentId) === studentSelect.value,
  );
  const overallScore = average(
    report
      .map((record) => terminalReportScores(record).total)
      .filter((score) => score !== null),
  );
  updateTerminalPrintTemplate(selectedStudent, term, report, studentAttendance);
  document.getElementById("report-card").innerHTML =
    selectedClass && reportClassLoading
      ? '<p class="chart-empty">Loading students for this class…</p>'
      : selectedClass && reportClassLoadError
        ? emptyState("Could not load this class", reportClassLoadError)
        : selectedStudent && term
      ? `
    <div class="report-heading"><div><h3>${escapeHTML(selectedStudent.studentName)}</h3><p>${escapeHTML(selectedStudent.studentId)} · ${escapeHTML(selectedStudent.className)} · ${escapeHTML(term)}</p></div>
    <span class="score-badge">Overall ${formatAverage(overallScore)}${overallScore === null ? "" : ` · Grade ${terminalGrade(overallScore)}`}</span></div>
    <p class="attendance-summary"><strong>Total attendance:</strong> ${studentAttendance ? `${studentAttendance.daysPresent} days present` : "Not recorded"}</p>
    ${
      report.length
        ? `<div class="table-wrap"><table class="terminal-report-table"><thead><tr><th>Subject</th><th>Class Core /30</th><th>Exam /70</th><th>Total /100</th><th>Grade</th></tr></thead><tbody>
      ${report
        .map((record) => {
          const scores = terminalReportScores(record);
          return `<tr><td><strong>${escapeHTML(record.level)} · ${escapeHTML(record.department)}</strong></td>
        <td>${formatWeightedScore(scores.classActivities, GES_ASSESSMENT_WEIGHTS.classActivities)}</td>
        <td>${formatWeightedScore(scores.exam, GES_ASSESSMENT_WEIGHTS.exam)}</td>
        <td><strong>${formatWeightedScore(scores.total, 100)}</strong></td><td><strong>${scores.grade}</strong></td></tr>`;
        })
        .join("")}
    </tbody></table></div><p class="table-footnote">Final score = Class Core (30%) + Examination (70%). Grades: A 80-100, B 70-79, C 60-69, D 50-59, E below 50.</p>`
        : emptyState(
            "No subject scores recorded",
            "Attendance is available for this student, but no subject scores have been recorded for this term.",
          )
    }
    <div class="terminal-report-sections">
      <section class="terminal-report-section">
        <h3>5. Conduct, Interests &amp; Attitude</h3>
        <ul class="terminal-report-fields">
          <li>- Conduct: <span>_______________________________________________</span></li>
          <li>- Interests/Talents: <span>________________________________________</span></li>
          <li>- Attitude Towards Learning: <span>______________________________</span></li>
        </ul>
      </section>
      <section class="terminal-report-section">
        <h3>6. Teacher's Remarks</h3>
        <p>Teacher's Remarks:</p>
        <div class="remarks-writing-line" aria-hidden="true"></div>
        <div class="remarks-writing-line" aria-hidden="true"></div>
      </section>
      <section class="terminal-report-section">
        <h3>7. Headteacher/Proprietor's Remarks</h3>
        <p>Headteacher/Proprietor's Remarks:</p>
        <div class="remarks-writing-line" aria-hidden="true"></div>
        <div class="remarks-writing-line" aria-hidden="true"></div>
      </section>
      <section class="terminal-report-section">
        <h3>8. Signatures</h3>
        <ul class="terminal-report-fields">
          <li>- Class Teacher's Signature: <span>______________________________</span></li>
          <li>- Headteacher/Proprietor's Signature: <span>______________________</span></li>
          <li>- Parent/Guardian's Signature: <span>___________________________</span></li>
        </ul>
      </section>
    </div>`
      : emptyState(
          "Choose a term and student",
          "Select one academic term, then choose a student to view their terminal report.",
        );

  const rankTable = (list) =>
    list.length
      ? `<ol class="rank-list">${list
          .map((item, index) => {
            const rank =
              index && item.average === list[index - 1].average
                ? list[index - 1].rank
                : index + 1;
            item.rank = rank;
            return `<li><span class="rank-number">${["1st", "2nd", "3rd"][rank - 1] || `${rank}th`}</span><span class="rank-name"><strong>${escapeHTML(item.studentName)}</strong><small>${escapeHTML(item.className)}</small></span><b>${formatAverage(item.average)}</b></li>`;
          })
          .join("")}</ol>`
      : `<p class="panel-subtitle">No scores available yet.</p>`;
  const topThree = (list) => {
    const ranked = studentsWithAverages(list).map((student, index, all) => ({
      ...student,
      rank:
        index && student.average === all[index - 1].average
          ? all[index - 1].rank
          : index + 1,
    }));
    return ranked.filter((student) => student.rank <= 3);
  };
  const studentsWithAverages = (list) =>
    [
      ...new Map(
        list.map((record) => [
          record.studentId,
          {
            studentId: record.studentId,
            studentName: record.studentName,
            className: record.className,
            average: average(
              list
                .filter((item) => item.studentId === record.studentId)
                .map(recordAverage),
            ),
          },
        ]),
      ).values(),
    ].sort((a, b) => b.average - a.average);
  const classNames = sortClassLabels(records.map((record) => record.className));
  const subjects = getSubjects();
  document.getElementById("overall-rankings").innerHTML = records.length
    ? `
    <section class="ranking-block"><h3>Whole school · Overall</h3>${rankTable(topThree(records))}</section>
    ${classNames.map((className) => `<section class="ranking-block"><h3>${escapeHTML(className)} · Overall</h3>${rankTable(topThree(records.filter((record) => record.className === className)))}</section>`).join("")}
    ${SCHOOL_LEVELS.map((level) =>
      subjects[level]
        .map((subject) => {
          const subjectRecords = records.filter(
            (record) => record.level === level && record.department === subject,
          );
          return subjectRecords.length
            ? `<section class="ranking-block"><h3>${level} · ${escapeHTML(subject)} · Whole school</h3>${rankTable(topThree(subjectRecords))}</section>`
            : "";
        })
        .join(""),
    ).join("")}
    ${classNames
      .map((className) =>
        SCHOOL_LEVELS.map((level) =>
          subjects[level]
            .map((subject) => {
              const subjectRecords = records.filter(
                (record) =>
                  record.className === className &&
                  record.level === level &&
                  record.department === subject,
              );
              return subjectRecords.length
                ? `<section class="ranking-block"><h3>${escapeHTML(className)} · ${escapeHTML(subject)}</h3>${rankTable(topThree(subjectRecords))}</section>`
                : "";
            })
            .join(""),
        ).join(""),
      )
      .join("")}`
    : emptyState(
        "No rankings yet",
        "Enter student scores to see class and school rankings.",
      );
}

function setupReportExport() {
  const button = document.getElementById("export-report");
  if (!button) return;
  button.addEventListener("click", () => {
    const term = document.getElementById("report-term").value;
    const records = getRecords().filter(
      (record) => !term || sameAcademicTerm(record.term, term),
    );
    const attendance = getAttendance().filter(
      (item) => !term || sameAcademicTerm(item.term, term),
    );
    const attendanceByStudent = new Map(
      attendance.map((item) => [
        `${item.studentId}\u0000${item.term}`,
        item.daysPresent,
      ]),
    );
    const header = [
      "Student name",
      "Student ID",
      "Level",
      "Class",
      "Subject",
      "Term",
      ...COMPONENTS.map((component) => component.label),
      "Average",
      "Total attendance (days)",
    ];
    const rows = records.map((record) => [
      record.studentName,
      record.studentId,
      record.level,
      record.className,
      record.department,
      record.term,
      ...COMPONENTS.map((component) => record[component.key]),
      recordAverage(record).toFixed(1),
      attendanceByStudent.get(`${record.studentId}\u0000${record.term}`) ?? "",
    ]);
    const studentsWithRecords = new Set(
      records.map((record) => `${record.studentId}\u0000${record.term}`),
    );
    rows.push(
      ...attendance
        .filter(
          (item) =>
            !studentsWithRecords.has(`${item.studentId}\u0000${item.term}`),
        )
        .map((item) => [
          item.studentName,
          item.studentId,
          item.level,
          item.className,
          "",
          item.term,
          ...COMPONENTS.map(() => ""),
          "",
          item.daysPresent,
        ]),
    );
    const csv = [header, ...rows]
      .map((row) =>
        row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "classmark-score-report.csv";
    link.target = "_self";
    link.click();
    URL.revokeObjectURL(url);
  });
}

function setupStudents() {
  const form = document.getElementById("student-form");
  if (!form) return;
  const list = document.getElementById("student-list");
  const levelSelect = form.querySelector('[name="level"]');
  const classSelect = form.querySelector('[name="className"]');
  const updateClassOptions = () => {
    const level = levelSelect.value;
    const classes = level
      ? CLASSES_BY_LEVEL[level] || []
      : Object.values(CLASSES_BY_LEVEL).flat();
    const selectedClass = classes.includes(classSelect.value)
      ? classSelect.value
      : "";
    classSelect.innerHTML = `<option value="">Choose class</option>${classes
      .map(
        (className) =>
          `<option value="${escapeHTML(className)}">${escapeHTML(className)}</option>`,
      )
      .join("")}`;
    classSelect.disabled = false;
    classSelect.value = selectedClass;
  };
  const render = () => {
    const students = getStudents().sort(
      (a, b) =>
        studentLevel(a.level, a.className).localeCompare(
          studentLevel(b.level, b.className),
        ) ||
        a.className.localeCompare(b.className) ||
        a.name.localeCompare(b.name),
    );
    document.getElementById("student-count").textContent = students.length;
    list.innerHTML = students.length
      ? `<div class="table-wrap"><table><thead><tr><th>Student ID</th><th>Student name</th><th>Level</th><th>Class</th><th>Gender</th></tr></thead><tbody>
      ${students
        .map((student) => {
          const gender = ["Male", "Female", "Prefer not to say"].includes(
            student.gender,
          )
            ? student.gender
            : "";
          return `<tr><td><strong>${escapeHTML(student.id)}</strong></td><td>${escapeHTML(student.name)}</td><td>${studentLevel(student.level, student.className)}</td><td>${escapeHTML(student.className)}</td>
        <td><select aria-label="Gender for ${escapeHTML(student.name)}" data-student-gender="${escapeHTML(student.id)}">
          <option value=""${gender ? "" : " selected"}>Not recorded</option>
          <option value="Male"${gender === "Male" ? " selected" : ""}>Male</option>
          <option value="Female"${gender === "Female" ? " selected" : ""}>Female</option>
          <option value="Prefer not to say"${gender === "Prefer not to say" ? " selected" : ""}>Prefer not to say</option>
        </select></td></tr>`;
        })
        .join("")}
      </tbody></table></div>`
      : emptyState(
          "No students registered",
          "Add a student to create the school roster.",
        );
  };
  registerDataRefresher(render);
  window.addEventListener("storage", (event) => {
    if (!event.key || event.key === STORAGE_KEYS.students) render();
  });
  list.addEventListener("change", async (event) => {
    const genderSelect = event.target.closest("[data-student-gender]");
    if (!genderSelect) return;
    const students = getStudents();
    const message = document.getElementById("student-message");
    try {
      const client = supabase || (await supabaseInitialization);
      if (!client) throw new Error("Supabase is not initialized.");
      const { error } = await client.from("students")
        .update({ gender: genderSelect.value || null })
        .eq("student_id", genderSelect.dataset.studentGender);
      if (error) throw error;
      supabaseStudentsCache = students.map((student) =>
        student.id === genderSelect.dataset.studentGender
          ? { ...student, gender: genderSelect.value }
          : student,
      );
      message.textContent = "Student gender updated in Supabase.";
      message.className = "form-message success";
      refreshDataViews(STORAGE_KEYS.students);
    } catch (error) {
      message.textContent = `Could not update this student's gender in Supabase: ${error.message}`;
      message.className = "form-message error";
      render();
    }
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const name = data.get("name").toString().trim();
    const level = data.get("level").toString();
    const className = data.get("className").toString();
    const gender = data.get("gender").toString();
    const message = document.getElementById("student-message");
    const student = {
      id: "",
      name,
      className,
      level,
      gender,
    };
    message.textContent = "Saving student to Supabase…";
    message.className = "form-message";
    const submitButton = form.querySelector('[type="submit"]');
    if (submitButton) submitButton.disabled = true;
    try {
      const client = supabase || (await supabaseInitialization);
      if (!client) {
        throw new Error(
          "Supabase is not initialized. Check the project URL and key.",
        );
      }
      // Refresh the roster before choosing the next number so IDs created in
      // another tab are included. insert() prevents a race from overwriting a
      // student if two forms happen to choose the same number.
      let insertError;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await loadSupabaseStudents();
        student.id = generateStudentId();
        const { error } = await client.from("students").insert({
          student_id: student.id,
          student_name: student.name,
          level: student.level,
          class_name: student.className,
          gender: student.gender,
        });
        if (!error) {
          insertError = null;
          break;
        }
        insertError = error;
        if (error.code !== "23505") throw error;
      }
      if (insertError) throw insertError;
      supabaseStudentsCache = [...supabaseStudentsCache, student];
      form.reset();
      updateClassOptions();
      document.getElementById("generated-id").textContent =
        `Student added. ID: ${student.id}`;
      render();
      message.textContent = `Student ${student.name} saved in Supabase.`;
      message.className = "form-message success";
      refreshDataViews(STORAGE_KEYS.students);
    } catch (error) {
      console.error("Could not send student entry to Supabase.", error);
      message.textContent = `Student was not saved: ${error.message || "check the Supabase students table and permissions."}`;
      message.className = "form-message error";
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
  levelSelect.addEventListener("change", updateClassOptions);
  classSelect.addEventListener("change", () => {
    const level = classSelect.value.startsWith("JHS ")
      ? "JHS"
      : classSelect.value.startsWith("Basic ")
        ? "Basic"
        : "";
    if (level && levelSelect.value !== level) {
      levelSelect.value = level;
      updateClassOptions();
    }
  });
  updateClassOptions();
  render();
}
// the best way to predict the future is to invent it
function setupTeacherSheets() {
  const table = document.getElementById("class-sheet");
  if (!table) return;
  const form = document.getElementById("class-sheet-form");
  const levelSelect = document.getElementById("sheet-level");
  const classSelect = document.getElementById("sheet-class");
  const subjectSelect = document.getElementById("sheet-subject");
  const termInput = document.getElementById("sheet-term");
  const requested = new URLSearchParams(window.location.search);
  let hasUnsavedChanges = false;
  let sheetStudents = [];
  let rosterRequest = 0;
  const saveButton = document.getElementById("save-sheet");
  const message = document.getElementById("sheet-message");
  function updateScoreValidity() {
    const scoreInputs = [...table.querySelectorAll("input[data-student]")];
    let firstInvalid = null;
    scoreInputs.forEach((input) => {
      const component = COMPONENTS.find(
        (item) => item.key === input.dataset.component,
      );
      const value = input.value.trim();
      const score = Number(value);
      const isInvalid =
        value !== "" &&
        (!component ||
          !Number.isFinite(score) ||
          score < 0 ||
          score > component.max);
      input.setCustomValidity(
        isInvalid && component
          ? `${component.label} cannot exceed ${component.max} marks.`
          : "",
      );
      if (isInvalid) {
        input.setAttribute("aria-invalid", "true");
        if (!firstInvalid) firstInvalid = { input, component };
      } else {
        input.removeAttribute("aria-invalid");
      }
    });

    const hasBaseRequirements =
      Boolean(classSelect.value) &&
      Boolean(termInput.value.trim()) &&
      table.querySelectorAll("input[data-attendance]").length > 0;
    saveButton.disabled = !hasBaseRequirements || Boolean(firstInvalid);
    if (firstInvalid) {
      const { input, component } = firstInvalid;
      const studentName =
        input.closest("tr")?.querySelector("td:nth-child(3)")?.textContent.trim() ||
        "this student";
      message.textContent = component
        ? `${component.label} for ${studentName} must be from 0 to ${component.max} marks. Correct this score before saving.`
        : "Correct the invalid score before saving.";
      message.className = "form-message error";
      message.dataset.scoreLimitError = "true";
    } else if (message.dataset.scoreLimitError === "true") {
      message.textContent = "";
      message.className = "form-message";
      delete message.dataset.scoreLimitError;
    }
  }
  const students = getStudents();
  const availableLevels = new Set(
    students.map((student) => studentLevel(student.level, student.className)),
  );
  levelSelect.value = SCHOOL_LEVELS.includes(requested.get("level"))
    ? requested.get("level")
    : SCHOOL_LEVELS.find((level) => availableLevels.has(level)) ||
      SCHOOL_LEVELS[0];
  termInput.value = requested.get("term") || "";
  const updateChoices = () => {
    const level = levelSelect.value;
    const roleProfile = window.schoolUserProfile;
    const assignedClasses = roleProfile?.role === "classTeacher"
      ? [roleProfile.className]
      : roleProfile?.role === "subjectTeacher" ? roleProfile.classes || [] : null;
    const classes = (CLASSES_BY_LEVEL[level] || []).filter((name) => !assignedClasses || assignedClasses.some((assigned) => normalizeClassLabel(assigned) === normalizeClassLabel(name)));
    const subjects = getSubjects()[level] || [];
    const selectedClass = classSelect.value;
    const selectedSubject = subjectSelect.value;
    classSelect.innerHTML = `<option value="">${level ? "Choose class" : "Choose a level first"}</option>${classes.map((name) => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")}`;
    subjectSelect.innerHTML = `<option value="">${level ? (subjects.length ? "Choose subject" : "No subjects available") : "Choose a level first"}</option>${subjects.map((subject) => `<option value="${escapeHTML(subject)}">${escapeHTML(subject)}</option>`).join("")}`;
    classSelect.disabled = !level;
    subjectSelect.disabled = !level || !subjects.length;
    classSelect.value = classes.includes(selectedClass) ? selectedClass : "";
    subjectSelect.value = subjects.includes(selectedSubject)
      ? selectedSubject
      : "";
  };
  async function loadClassStudents() {
    const selectedClass = classSelect.value;
    const requestId = ++rosterRequest;
    sheetStudents = [];
    if (!selectedClass) {
      render();
      return;
    }
    table.innerHTML = '<p class="chart-empty">Loading students for this class…</p>';
    updateScoreValidity();
    try {
      const client = supabase || (await supabaseInitialization);
      if (!client) throw new Error("Supabase is not initialized.");
      const students = await fetchStudentsByClass(selectedClass);
      if (requestId !== rosterRequest || selectedClass !== classSelect.value) return;
      sheetStudents = students;
      render();
    } catch (error) {
      if (requestId !== rosterRequest) return;
      console.error("Could not load class students from Supabase.", error);
      table.innerHTML = emptyState(
        "Could not load this class roster",
        error.message || "Check the Supabase students table and read policies.",
      );
      updateScoreValidity();
    }
  }
  function render() {
    const level = levelSelect.value;
    const selectedClass = classSelect.value;
    const subject = subjectSelect.value;
    const term = termInput.value.trim();
    const roster = sheetStudents
      .filter(
        (student) =>
          studentLevel(student.level, student.className) === level &&
          normalizeClassName(student.className, level) ===
            normalizeClassName(selectedClass, level),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    const records = getRecords();
    const attendance = getAttendance();
    table.innerHTML = selectedClass
      ? `<div class="table-wrap"><table class="teacher-table"><thead><tr><th>#</th><th>Student ID</th><th>Student name</th><th>Attendance (days)</th>${COMPONENTS.map((component) => `<th>${component.label} (max ${component.max})</th>`).join("")}</tr></thead><tbody>
      ${roster
        .map((student, index) => {
          const record = records.find(
            (item) =>
              item.studentId === student.id &&
              item.level === level &&
              item.department === subject &&
              sameAcademicTerm(item.term, term),
          );
          const studentAttendance = attendance.find(
            (item) => item.studentId === student.id && sameAcademicTerm(item.term, term),
          );
          return `<tr><td>${index + 1}</td><td>${escapeHTML(student.id)}</td><td><strong>${escapeHTML(student.name)}</strong></td>
          <td><input aria-label="Total attendance days for ${escapeHTML(student.name)}" type="number" min="0" max="365" step="1" data-attendance="${escapeHTML(student.id)}" value="${studentAttendance ? escapeHTML(studentAttendance.daysPresent) : ""}"${term ? "" : " disabled"}></td>
          ${COMPONENTS.map((component) => `<td><input aria-label="${component.label} (maximum ${component.max} marks) for ${escapeHTML(student.name)}" type="number" min="0" max="${component.max}" step="0.5" data-student="${escapeHTML(student.id)}" data-component="${component.key}" value="${record && record[component.key] !== undefined ? escapeHTML(record[component.key]) : ""}"${subject && term ? "" : " disabled"}></td>`).join("")}</tr>`;
        })
        .join("")}
    </tbody></table></div>${roster.length ? `<p class="table-footnote">${escapeHTML(level)} · ${escapeHTML(selectedClass)} · ${roster.length} students · ${escapeHTML(subject || "Choose a subject")} · ${escapeHTML(term || "Enter a term")}. Attendance can be entered without selecting a subject.</p>` : emptyState("No students registered for this class", `Check that students are assigned to ${escapeHTML(selectedClass)} in the student register.`)}`
      : emptyState(
          "Choose a class",
          "Select a class to load its printable student list.",
        );
    if (window.schoolUserProfile?.role === "subjectTeacher") {
      table.querySelectorAll("input[data-attendance]").forEach((input) => {
        input.disabled = true;
        input.value = "";
        input.title = "Attendance entry is assigned to the class teacher.";
      });
    }
    updateScoreValidity();
  }
  registerDataRefresher(() => {
    if (!hasUnsavedChanges) {
      updateChoices();
      loadClassStudents();
    }
  });
  table.addEventListener("input", () => {
    hasUnsavedChanges = true;
    updateScoreValidity();
  });
  levelSelect.addEventListener("change", () => {
    updateChoices();
    loadClassStudents();
  });
  classSelect.addEventListener("change", loadClassStudents);
  [subjectSelect, termInput].forEach((input) => {
    input.addEventListener("input", render);
    input.addEventListener("change", render);
  });
  updateChoices();
  if (requested.get("className"))
    classSelect.value = requested.get("className");
  if (requested.get("subject")) subjectSelect.value = requested.get("subject");
  loadClassStudents();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const inputs = [...table.querySelectorAll("input[data-student]")];
    const attendanceInputs = [
      ...table.querySelectorAll("input[data-attendance]"),
    ];
    const rosterIds = [
      ...new Set(inputs.map((input) => input.dataset.student)),
    ];
    const level = levelSelect.value;
    const term = termInput.value.trim();
    let nextRecords = getRecords();
    let nextAttendance = getAttendance();
    const scoreRowsToInsert = [];
    const attendanceRowsToInsert = [];
    const hasScores = inputs.some((input) => input.value !== "");
    const hasAttendance = attendanceInputs.some((input) => input.value !== "");
    const message = document.getElementById("sheet-message");
    const roleProfile = window.schoolUserProfile;
    if (roleProfile && ["classTeacher", "subjectTeacher"].includes(roleProfile.role)) {
      const allowedClasses = roleProfile.role === "classTeacher"
        ? [roleProfile.className]
        : roleProfile.classes || [];
      if (!allowedClasses.some((name) => normalizeClassLabel(name) === normalizeClassLabel(classSelect.value))) {
        message.textContent = "This class is outside your assigned teaching scope.";
        message.className = "form-message error";
        return;
      }
      if (roleProfile.role === "subjectTeacher" && hasScores && subjectSelect.value !== roleProfile.subject) {
        message.textContent = "This subject is outside your assigned teaching scope.";
        message.className = "form-message error";
        return;
      }
    }
    if (window.schoolUserProfile?.role === "subjectTeacher" && hasAttendance) {
      message.textContent = "Subject teachers can save marks only for their assigned subject and classes.";
      message.className = "form-message error";
      return;
    }
    if (!hasScores && !hasAttendance) {
      message.textContent =
        "Enter attendance days or assessment scores before saving.";
      message.className = "form-message error";
      return;
    }
    if (!subjectSelect.value && !hasAttendance) {
      message.textContent =
        "Enter attendance days or choose a subject and enter marks before saving.";
      message.className = "form-message error";
      return;
    }
    if (
      attendanceInputs.some(
        (input) =>
          input.value !== "" &&
          (!Number.isInteger(Number(input.value)) ||
            Number(input.value) < 0 ||
            Number(input.value) > 365),
      )
    ) {
      message.textContent =
        "Attendance must be a whole number from 0 to 365 days.";
      message.className = "form-message error";
      return;
    }
    const invalidScore = inputs.find((input) => {
      if (input.value === "") return false;
      const component = COMPONENTS.find(
        (item) => item.key === input.dataset.component,
      );
      const score = Number(input.value);
      return (
        !component ||
        !Number.isFinite(score) ||
        score < 0 ||
        score > component.max
      );
    });
    if (invalidScore) {
      const component = COMPONENTS.find(
        (item) => item.key === invalidScore.dataset.component,
      );
      message.textContent =
        `${component.label} must be from 0 to ${component.max} marks. Leave an assessment blank if it has not been marked yet.`;
      message.className = "form-message error";
      return;
    }
    if (subjectSelect.value && hasScores) {
      const byStudent = new Map(
        rosterIds.map((id) => [
          id,
          inputs.filter((input) => input.dataset.student === id),
        ]),
      );
      for (const [id, fields] of byStudent) {
        const values = fields.map((field) => field.value);
        if (values.every((value) => value === "")) continue;
        const student = sheetStudents.find((item) => item.id === id);
        const existing = nextRecords.find(
          (record) =>
            record.studentId === id &&
            record.level === level &&
            record.department === subjectSelect.value &&
            sameAcademicTerm(record.term, term),
        );
        const savedScores = Object.fromEntries(
          fields
            .filter((field) => field.value !== "")
            .map((field) => [field.dataset.component, Number(field.value)]),
        );
        nextRecords = nextRecords.filter(
          (record) =>
            record.studentId !== id ||
            record.level !== level ||
            record.department !== subjectSelect.value ||
            record.term !== term,
        );
        const savedRecord = {
          ...existing,
          id: existing?.id || `${id}-${level}-${subjectSelect.value}-${term}`,
          studentId: id,
          studentName: student.name,
          className: student.className,
          level,
          department: subjectSelect.value,
          term,
          ...savedScores,
          createdAt: new Date().toISOString(),
        };
        nextRecords.push(savedRecord);
        scoreRowsToInsert.push({
          record_id: savedRecord.id,
          student_id: savedRecord.studentId,
          student_name: savedRecord.studentName,
          class_name: savedRecord.className,
          level: savedRecord.level,
          subject: savedRecord.department,
          term: savedRecord.term,
          test1: savedRecord.test1 ?? null,
          test2: savedRecord.test2 ?? null,
          group_work: savedRecord.groupWork ?? null,
          project_work: savedRecord.projectWork ?? null,
          exam: savedRecord.exam ?? null,
          created_at: savedRecord.createdAt,
        });
      }
    }
    if (hasScores && !subjectSelect.value) {
      message.textContent = "Choose a subject before saving assessment marks.";
      message.className = "form-message error";
      return;
    }
    const studentsById = new Map(sheetStudents.map((student) => [student.id, student]));
    for (const input of attendanceInputs) {
      if (input.value === "") continue;
      const student = studentsById.get(input.dataset.attendance);
      nextAttendance = nextAttendance.filter(
        (item) => item.studentId !== student.id || item.term !== term,
      );
      const attendanceRecord = {
        studentId: student.id,
        studentName: student.name,
        className: student.className,
        level,
        term,
        daysPresent: Number(input.value),
        updatedAt: new Date().toISOString(),
      };
      nextAttendance.push(attendanceRecord);
      attendanceRowsToInsert.push({
        student_id: attendanceRecord.studentId,
        student_name: attendanceRecord.studentName,
        class_name: attendanceRecord.className,
        level: attendanceRecord.level,
        term: attendanceRecord.term,
        days_present: attendanceRecord.daysPresent,
        updated_at: attendanceRecord.updatedAt,
      });
    }
    let supabaseSaveError = null;
    let serverConfirmedScoreCount = 0;
    try {
      const client = supabase || (await supabaseInitialization);
      if (!client) {
        throw new Error(
          "Supabase is not initialized. Check the project URL and key.",
        );
      }
      if (scoreRowsToInsert.length) {
        for (const row of scoreRowsToInsert) {
          const { data: studentRecords, error: selectError } = await client
            .from("scores")
            .select("record_id, term")
            .eq("student_id", row.student_id)
            .eq("level", row.level)
            .eq("subject", row.subject);
          if (selectError) throw selectError;
          const existingRecord = (studentRecords || []).find((record) =>
            sameAcademicTerm(record.term, row.term),
          );
          const values = { ...row };
          delete values.record_id;
          const result = existingRecord
            ? await client
                .from("scores")
                .update(values)
                .eq("record_id", existingRecord.record_id)
                .select("record_id, student_id, level, subject, term")
                .single()
            : await client
                .from("scores")
                .insert(row)
                .select("record_id, student_id, level, subject, term")
                .single();
          if (result.error) throw result.error;
          const confirmed = result.data;
          if (
            !confirmed ||
            String(confirmed.student_id) !== String(row.student_id) ||
            confirmed.level !== row.level ||
            confirmed.subject !== row.subject ||
            confirmed.term !== row.term
          ) {
            throw new Error(
              `Supabase did not confirm the saved score for student ${row.student_id}.`,
            );
          }
          serverConfirmedScoreCount += 1;
        }
      }
      if (attendanceRowsToInsert.length) {
        for (const row of attendanceRowsToInsert) {
          await saveAttendanceRow(client, row);
        }
        supabaseAttendanceCache = nextAttendance;
      }
      if (attendanceRowsToInsert.length) refreshDataViews(STORAGE_KEYS.attendance);
      if (scoreRowsToInsert.length) {
        supabaseRecordsCache = nextRecords;
        refreshDataViews(STORAGE_KEYS.records);
      }
    } catch (error) {
      console.error("Could not send score-sheet entries to Supabase.", error);
      supabaseSaveError = error;
    }
    const savedSubject = subjectSelect.value;
    const localSaveMessage =
      hasAttendance && hasScores
        ? `Attendance and ${savedSubject} scores saved.`
        : hasScores
          ? `${savedSubject} scores saved.`
          : "Attendance saved.";
    if (supabaseSaveError) {
      message.textContent = `Supabase could not save the score or attendance entries: ${supabaseSaveError.message || "check the tables, unique constraints, and permissions."}`;
      message.className = "form-message error";
    } else {
      message.textContent = hasScores
        ? `${localSaveMessage} Supabase confirmed ${serverConfirmedScoreCount} score ${serverConfirmedScoreCount === 1 ? "record" : "records"} in the scores table. Choose another subject to enter its scores.`
        : `${localSaveMessage} Supabase saved the entries.`;
      message.className = "form-message success";
      if (hasScores) subjectSelect.value = "";
    }
    hasUnsavedChanges = false;
    render();
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    const accessAllowed = await initializeSchoolRoleAccess();
    if (!accessAllowed) return;
  } catch (error) {
    console.error("Could not verify the signed-in school role.", error);
    showSupabaseStatus("Could not verify your school account. Please sign in again.", true);
    return;
  }
  if (document.body.dataset.page === "login") {
    setupMobileNavigation();
    return;
  }
  if (document.getElementById("sidebar")) renderSidebar();
  setupStudents();
  window.addEventListener("storage", (event) => refreshDataViews(event.key));
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    const refresh = document.body.dataset.page === "students"
      ? loadSupabaseStudents()
      : document.body.dataset.page === "teacher-sheets"
        ? loadSupabaseTeacherSheetData()
        : window.schoolUserProfile
          ? loadSupabaseTeacherSheetData()
        : loadSupabaseSchoolData();
    refresh
      .then(() => {
        applySchoolRoleScope();
        supabaseDataLoadError = null;
        showSupabaseStatus(supabaseStatusMessage());
        refreshDataViews(
          document.body.dataset.page === "students"
            ? STORAGE_KEYS.students
            : undefined,
        );
      })
      .catch((error) => {
        supabaseDataLoadError = error;
        console.error("Could not refresh school data from Supabase.", error);
        showSupabaseStatus(`Could not load data from Supabase: ${error.message || "check the required tables and read policies."}`, true);
      });
  });
  try {
    await supabaseInitialization;
    if (document.body.dataset.page === "students") {
      await loadSupabaseStudents();
      refreshDataViews(STORAGE_KEYS.students);
    } else if (document.body.dataset.page === "teacher-sheets") {
      await loadSupabaseTeacherSheetData();
      refreshDataViews();
    } else if (window.schoolUserProfile) {
      await loadSupabaseTeacherSheetData();
      refreshDataViews();
    } else {
      await loadSupabaseSchoolData();
      refreshDataViews();
    }
    applySchoolRoleScope();
    supabaseDataLoadError = null;
    showSupabaseStatus(supabaseStatusMessage());
    window.dispatchEvent(new CustomEvent("classmark:data-updated"));
  } catch (error) {
    supabaseDataLoadError = error;
    console.error("Could not load school data from Supabase.", error);
    showSupabaseStatus(`Could not load data from Supabase: ${error.message || "check the required tables and read policies."}`, true);
  }

  getSubjects();
  updateDepartmentSelects();
  setupDepartmentForm();
  setupRecords();
  setupReportExport();
  setupTeacherSheets();
  setupReview();
  if (document.body.dataset.page === "overview") {
    registerDataRefresher(renderOverview);
    renderOverview();
  }
  if (document.body.dataset.page === "departments") renderDepartments();
  if (document.body.dataset.page === "records") renderRecords();
  if (document.body.dataset.page === "reports") {
    updateReportTermOptions();
    const classFilter = document.getElementById("report-class");
    let rosterRequest = 0;
    populateClassFilter(classFilter);
    classFilter.addEventListener("change", async () => {
      const selectedClass = classFilter.value;
      const requestId = ++rosterRequest;
      reportClassStudents = null;
      reportClassLoadError = "";
      reportClassLoading = Boolean(selectedClass);
      renderReports();
      if (!selectedClass) return;
      try {
        reportClassStudents = await fetchStudentsByClass(selectedClass);
        if (requestId !== rosterRequest || classFilter.value !== selectedClass) return;
      } catch (error) {
        if (requestId !== rosterRequest) return;
        console.error("Could not load class students for reports.", error);
        reportClassLoadError = error.message || "Check the students table and SELECT policy.";
      } finally {
        if (requestId === rosterRequest) reportClassLoading = false;
      }
      renderReports();
    });
    document
      .getElementById("report-term")
      .addEventListener("change", renderReports);
    document
      .getElementById("report-student")
      .addEventListener("change", renderReports);
    registerDataRefresher(() => {
      updateReportTermOptions();
      populateClassFilter(classFilter);
      renderReports();
    });
    renderReports();
  }
});
