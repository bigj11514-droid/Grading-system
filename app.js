const STORAGE_KEYS = {
  departments: "classmark.departments",
  records: "classmark.records",
  students: "classmark.students",
  attendance: "classmark.attendance",
  finalMarks: "classmark.finalMarks",
  teacherName: "classmark.teacherName"
};

const CURRICULUM = {
  Basic: [
    "English Language", "Mathematics", "Science", "Our World Our People",
    "Religious and Moral Education", "Ghanaian Language", "Creative Arts",
    "Physical Education"
  ],
  JHS: [
    "English Language", "Mathematics", "Integrated Science", "Social Studies",
    "Computing", "French", "Ghanaian Language", "Religious and Moral Education",
    "Career Technology", "Creative Arts and Design", "Physical and Health Education"
  ]
};
const SCHOOL_LEVELS = Object.keys(CURRICULUM);
const CLASSES_BY_LEVEL = {
  Basic: ["Basic 1", "Basic 2", "Basic 3", "Basic 4", "Basic 5", "Basic 6"],
  JHS: ["JHS 1", "JHS 2", "JHS 3"]
};
const COMPONENTS = [
  { key: "exam", label: "Exam" },
  { key: "test1", label: "Test 1" },
  { key: "test2", label: "Test 2" },
  { key: "groupWork", label: "Group work" },
  { key: "projectWork", label: "Project work" }
];
const REVIEW_COMPONENTS = [
  ...COMPONENTS,
  { key: "finalProjectWork", label: "Final project work" },
  { key: "finalTheory", label: "Exam theory" }
];

function readStorage(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : JSON.parse(stored);
  } catch (error) {
    console.error(`Unable to read ${key} from browser storage.`, error);
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`Unable to save ${key} to browser storage.`, error);
    return false;
  }
}

function getSubjects() {
  const saved = readStorage(STORAGE_KEYS.departments, null);
  if (saved && !Array.isArray(saved) && SCHOOL_LEVELS.every(level => Array.isArray(saved[level]))) return saved;
  const legacySubjects = Array.isArray(saved)
    ? saved.filter(subject => !["Mathematics", "English", "Science", "Social Studies"].includes(subject))
    : [];
  const migrated = {
    Basic: [...CURRICULUM.Basic, ...legacySubjects].filter((subject, index, list) => list.indexOf(subject) === index),
    JHS: [...CURRICULUM.JHS]
  };
  writeStorage(STORAGE_KEYS.departments, migrated);
  return migrated;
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
  const wordGrade = value.toLocaleLowerCase().match(/\b(one|two|three|four|five|six)\b/)?.[0];
  const grade = value.match(/\d+/)?.[0] ||
    (wordGrade ? String(numberWords.indexOf(wordGrade) + 1) : "");
  const canonicalClass = (CLASSES_BY_LEVEL[level] || []).find(name => name.match(/\d+/)?.[0] === grade);
  return (canonicalClass || value).replace(/\s+/g, "").toLocaleLowerCase();
}

function getRecords() {
  const records = readStorage(STORAGE_KEYS.records, []);
  return Array.isArray(records) ? records.map(record => {
    const level = record.level || (record.department === "Social Studies" ? "JHS" : studentLevel("", record.className));
    return {
      ...record, level,
      department: record.department === "English" ? "English Language" : record.department
    };
  }) : [];
}

function getStudents() {
  const saved = readStorage(STORAGE_KEYS.students, null);
  if (Array.isArray(saved)) return saved;
  const students = [...new Map(getRecords().map(record => [record.studentId, {
    id: record.studentId, name: record.studentName, className: record.className,
    level: record.level
  }])).values()];
  writeStorage(STORAGE_KEYS.students, students);
  return students;
}

function getAttendance() {
  const attendance = readStorage(STORAGE_KEYS.attendance, []);
  return Array.isArray(attendance) ? attendance : [];
}

function getFinalMarks() {
  const marks = readStorage(STORAGE_KEYS.finalMarks, []);
  return Array.isArray(marks) ? marks : [];
}

function finalMarkTotal(mark) {
  const hasProject = hasFinalMarkScore(mark, "projectWork");
  const hasTheory = hasFinalMarkScore(mark, "theory");
  const project = hasProject ? Number(mark.projectWork) : 0;
  const theory = hasTheory ? Number(mark.theory) : 0;
  return hasProject || hasTheory ? (hasProject ? project : 0) + (hasTheory ? theory : 0) : null;
}

function hasFinalMarkScore(mark, key) {
  const value = mark[key];
  const maximum = key === "projectWork" ? 10 : 40;
  return value !== "" && value !== null && value !== undefined &&
    Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= maximum;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function average(values) {
  const scores = values.filter(value =>
    value !== null && value !== undefined && value !== "" &&
    Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100
  );
  return scores.length ? scores.reduce((sum, value) => sum + Number(value), 0) / scores.length : null;
}

function recordAverage(record) {
  return average(COMPONENTS.map(component => record[component.key]));
}

function scoreValue(record, key) {
  const value = record[key];
  return hasScore(record, key) ? Number(value).toFixed(1) : "—";
}

function hasScore(record, key) {
  const value = record[key];
  return value !== null && value !== undefined && value !== "" &&
    Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100;
}

function formatAverage(value) {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

function renderSidebar() {
  const currentPage = document.body.dataset.page;
  const root = location.pathname.includes("/admin/") || location.pathname.includes("/teachers/") ? "../" : "";
  const links = [
    { page: "overview", href: `${root}index.html`, icon: "⌂", label: "Overview" },
    { page: "students", href: `${root}admin/students.html`, icon: "♙", label: "Students" },
    { page: "teacher-sheets", href: `${root}teachers/class-lists.html`, icon: "▤", label: "Teacher sheets" },
    { page: "records", href: `${root}records.html`, icon: "▧", label: "Score records" },
    { page: "review", href: `${root}review.html`, icon: "✓", label: "Review file" },
    { page: "departments", href: `${root}departments.html`, icon: "◫", label: "Departments" },
    { page: "reports", href: `${root}reports.html`, icon: "▥", label: "Terminal reports" }
  ];
  document.getElementById("sidebar").innerHTML = `
    <a class="brand" href="${root}index.html" target="_self" aria-label="Y_Cohde Academy overview">
      <span class="brand-mark" aria-hidden="true">YC</span>
      <span class="brand-name">Y_Cohde Academy<small>Strength, minds and objectives</small></span>
    </a>
    <div class="nav-caption">WORKSPACE</div>
    <nav class="side-nav" aria-label="Main navigation">
      ${links.map(link => `
        <a class="nav-link${currentPage === link.page ? " active" : ""}" href="${link.href}" target="_self"${currentPage === link.page ? ' aria-current="page"' : ""}>
          <span class="nav-icon" aria-hidden="true">${link.icon}</span><span>${link.label}</span>
        </a>
      `).join("")}
    </nav>
    <div class="sidebar-footer">
      <div class="teacher-avatar" aria-hidden="true">T</div>
      <div><strong>Teacher workspace</strong><small>School marking system</small></div>
    </div>`;
}

function setupTeacherProfile() {
  const pageHeader = document.querySelector(".page-header");
  if (!pageHeader) return;

  pageHeader.insertAdjacentHTML("beforebegin", `
    <div class="profile-bar">
      <button class="profile-button" id="profile-button" type="button" aria-label="Edit teacher profile">
        <span class="profile-icon" aria-hidden="true">♙</span>
        <span id="profile-name"></span>
      </button>
    </div>
    <dialog class="profile-dialog" id="profile-dialog">
      <form id="profile-form">
        <h2>Teacher profile</h2>
        <p class="panel-subtitle">Your name is saved in this browser.</p>
        <label class="field">Teacher name<input id="teacher-name-input" maxlength="80" autocomplete="name" required></label>
        <p class="form-message error" id="profile-message" role="status"></p>
        <div class="form-actions">
          <button class="button button-secondary" id="profile-cancel" type="button">Cancel</button>
          <button class="button button-primary" type="submit">Save name</button>
        </div>
      </form>
    </dialog>`);

  const dialog = document.getElementById("profile-dialog");
  const input = document.getElementById("teacher-name-input");
  const updateName = () => {
    const name = readStorage(STORAGE_KEYS.teacherName, "");
    document.getElementById("profile-name").textContent = name || "Set your name";
  };
  updateName();
  document.getElementById("profile-button").addEventListener("click", () => {
    input.value = readStorage(STORAGE_KEYS.teacherName, "");
    document.getElementById("profile-message").textContent = "";
    dialog.showModal();
    input.focus();
  });
  document.getElementById("profile-cancel").addEventListener("click", () => dialog.close());
  document.getElementById("profile-form").addEventListener("submit", event => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) {
      document.getElementById("profile-message").textContent = "Enter your name before saving.";
      return;
    }
    if (!writeStorage(STORAGE_KEYS.teacherName, name)) {
      document.getElementById("profile-message").textContent = "Could not save your name. Check browser storage and try again.";
      return;
    }
    updateName();
    dialog.close();
  });
}

function updateDepartmentSelects() {
  const departments = getSubjects();
  const filter = document.getElementById("record-department");
  if (filter) {
    const selected = filter.value;
    filter.innerHTML = `<option value="">All subjects</option>${SCHOOL_LEVELS.map(level =>
      `<optgroup label="${level}">${departments[level].map(subject =>
        `<option value="${escapeHTML(JSON.stringify([level, subject]))}">${escapeHTML(subject)}</option>`
      ).join("")}</optgroup>`
    ).join("")}`;
    filter.value = departments[JSON.parse(selected || '["",""]')[0]]?.includes(JSON.parse(selected || '["",""]')[1]) ? selected : "";
  }
}

function emptyState(title, message, action = "") {
  return `<div class="empty-state"><span class="empty-icon" aria-hidden="true">⌑</span><h3>${title}</h3><p>${message}</p>${action}</div>`;
}

function renderOverview() {
  const records = getRecords();
  const reviewTerm = getReviewTerm(records);
  const reviewItems = getReviewItems(reviewTerm);
  const outstanding = reviewItems.filter(item => item.incompleteStudents > 0);
  const subjects = getSubjects();
  document.getElementById("stat-entries").textContent = records.length;
  document.getElementById("stat-departments").textContent = SCHOOL_LEVELS.reduce((count, level) => count + subjects[level].length, 0);
  document.getElementById("stat-students").textContent = getStudents().length;
  document.getElementById("stat-average").textContent = formatAverage(average(records.flatMap(record =>
    COMPONENTS.map(component => record[component.key])
  )));

  const recent = [...records].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  document.getElementById("recent-records").innerHTML = recent.length ? `
    <div class="table-wrap"><table>
      <thead><tr><th>Student</th><th>Level / subject</th><th>Class</th><th>Average</th></tr></thead>
      <tbody>${recent.map(record => `
        <tr><td><div class="student-cell"><span class="student-avatar">${escapeHTML(record.studentName.trim().charAt(0).toUpperCase())}</span><span><strong>${escapeHTML(record.studentName)}</strong><small>${escapeHTML(record.studentId)}</small></span></div></td>
        <td>${escapeHTML(record.level)} · ${escapeHTML(record.department)}</td><td>${escapeHTML(record.className)}</td><td><span class="score-badge">${formatAverage(recordAverage(record))}</span></td></tr>
      `).join("")}</tbody>
    </table></div>    ` : emptyState("No score entries yet", "Once a teacher adds student scores, the latest entries will show here.", '<a class="text-link" href="teachers/class-lists.html" target="_self">Open teacher sheets →</a>');

  const subjectList = SCHOOL_LEVELS.flatMap(level => subjects[level].map(subject => ({ level, subject })));
  document.getElementById("department-summary").innerHTML = subjectList.map(({ level, subject }, index) => {
    const count = records.filter(record => record.level === level && record.department === subject).length;
    const colors = ["bar-violet", "bar-blue", "bar-green", "bar-amber"];
    return `<div class="department-row"><div class="department-row-top"><span><i class="department-dot ${colors[index % colors.length]}"></i>${escapeHTML(level)} · ${escapeHTML(subject)}</span><strong>${count}</strong></div><div class="progress-track"><span class="${colors[index % colors.length]}" style="width:${records.length ? Math.max(4, count / records.length * 100) : 0}%"></span></div></div>`;
  }).join("");
  document.getElementById("review-summary").innerHTML = outstanding.length ? `
    <p class="review-summary-count"><strong>${outstanding.length}</strong> class and subject combinations need marks for ${escapeHTML(reviewTerm)}.</p>
    <ul class="review-summary-list">${outstanding.slice(0, 5).map(item => `
      <li><span><strong>${escapeHTML(item.className)} · ${escapeHTML(item.subject)}</strong><small>${item.incompleteStudents} of ${item.totalStudents} students need marks</small></span>
      <a class="text-link" href="${teacherSheetHref(item, reviewTerm)}">Review →</a></li>`).join("")}</ul>
    <a class="text-link review-all-link" href="review.html">Open review file →</a>
  ` : reviewItems.length
    ? emptyState("All marks are up to date", `No outstanding student marks for ${escapeHTML(reviewTerm)}.`, '<a class="text-link" href="review.html">Open review file →</a>')
    : emptyState("No classes to review", "Register students and assign them to classes to see marking progress.", '<a class="text-link" href="admin/students.html">Open student register →</a>');

  document.getElementById("class-marking-summary").innerHTML = reviewItems.length ? `
    <div class="table-wrap"><table>
      <thead><tr><th>Class</th><th>Subject</th><th>Students with marks</th><th>Class size</th><th>Action</th></tr></thead>
      <tbody>${reviewItems.map(item => `
        <tr>
          <td><strong>${escapeHTML(item.className)}</strong></td>
          <td>${escapeHTML(item.subject)}</td>
          <td><strong>${item.recordedStudents} / ${item.totalStudents}</strong></td>
          <td>${item.totalStudents}</td>
          <td><a class="text-link" href="${teacherSheetHref(item, reviewTerm)}">Open sheet →</a></td>
        </tr>`).join("")}
      </tbody>
    </table></div>
    <p class="table-footnote">For ${escapeHTML(reviewTerm)}. A student is counted when at least one assessment or final exam mark is saved for that subject.</p>
  ` : emptyState("No class rosters yet", "Register students and assign them to classes to see how many have marks entered.", '<a class="text-link" href="admin/students.html">Open student register →</a>');
}

function getReviewTerm(records = getRecords()) {
  const terms = [...new Set([
    ...records.map(record => record.term),
    ...getFinalMarks().map(mark => mark.term)
  ].filter(Boolean))].sort();
  return terms[terms.length - 1] || `Term 1, ${new Date().getFullYear()}`;
}

function getReviewItems(term) {
  const students = getStudents();
  const departments = getSubjects();
  const records = getRecords();
  const finalMarks = getFinalMarks();
  const classes = [...new Map(students.map(student => {
    const level = studentLevel(student.level, student.className);
    return [`${level}\u0000${student.className}`, { level, className: student.className }];
  })).values()];

  return classes.flatMap(({ level, className }) => {
    const roster = students.filter(student =>
      studentLevel(student.level, student.className) === level && student.className === className
    );
    return departments[level].map(subject => {
      const missingByComponent = Object.fromEntries(REVIEW_COMPONENTS.map(component => [component.key, 0]));
      let incompleteStudents = 0;
      let studentsWithoutRecords = 0;
      let recordedStudents = 0;
      for (const student of roster) {
        const record = records.find(item =>
          item.studentId === student.id && item.className === className &&
          item.level === level && item.department === subject && item.term === term
        );
        let studentIncomplete = false;
        if (!record) {
          studentsWithoutRecords += 1;
          studentIncomplete = true;
          COMPONENTS.forEach(component => { missingByComponent[component.key] += 1; });
        } else {
          const missing = COMPONENTS.filter(component => !hasScore(record, component.key));
          missing.forEach(component => { missingByComponent[component.key] += 1; });
          studentIncomplete = missing.length > 0;
        }
        const finalMark = finalMarks.find(item =>
          item.studentId === student.id && item.term === term && item.level === level &&
          item.department === subject
        );
        const missingFinalMark = [
          !finalMark || !hasFinalMarkScore(finalMark, "projectWork") ? "finalProjectWork" : null,
          !finalMark || !hasFinalMarkScore(finalMark, "theory") ? "finalTheory" : null
        ].filter(Boolean);
        missingFinalMark.forEach(key => { missingByComponent[key] += 1; });
        if ((record && COMPONENTS.some(component => hasScore(record, component.key))) ||
          (finalMark && ["projectWork", "theory"].some(component => hasFinalMarkScore(finalMark, component)))) {
          recordedStudents += 1;
        }
        if (studentIncomplete || missingFinalMark.length) incompleteStudents += 1;
      }
      return {
        level, className, subject, totalStudents: roster.length,
        incompleteStudents, studentsWithoutRecords, recordedStudents, missingByComponent
      };
    });
  });
}

function teacherSheetHref(item, term) {
  const params = new URLSearchParams({
    level: item.level, className: item.className, subject: item.subject, term
  });
  return `teachers/class-lists.html?${params}`;
}

function setupReview() {
  const termInput = document.getElementById("review-term");
  if (!termInput) return;
  termInput.value = new URLSearchParams(location.search).get("term") || getReviewTerm();
  const render = () => {
    const term = termInput.value.trim();
    const items = term ? getReviewItems(term) : [];
    const outstanding = items.filter(item => item.incompleteStudents > 0);
    const completeCount = items.length - outstanding.length;
    document.getElementById("review-class-count").textContent = outstanding.length;
    document.getElementById("review-student-count").textContent = outstanding.reduce((sum, item) => sum + item.incompleteStudents, 0);
    document.getElementById("review-complete-count").textContent = completeCount;
    document.getElementById("review-table").innerHTML = !term
      ? emptyState("Enter an academic term", "Choose the term you want to check.")
      : !items.length ? emptyState("No classes to review", "Register students and assign them to classes to see marking progress.")
      : `
        <div class="table-wrap"><table class="review-table">
          <thead><tr><th>Class</th><th>Subject</th><th>Status</th><th>Students</th><th>Recorded</th><th>Not recorded</th>${REVIEW_COMPONENTS.map(component => `<th>${escapeHTML(component.label)} missing</th>`).join("")}<th>Action</th></tr></thead>
          <tbody>${items.map(item => {
            const status = item.incompleteStudents === 0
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
            ${REVIEW_COMPONENTS.map(component => `<td>${item.missingByComponent[component.key]}</td>`).join("")}
            <td>${item.incompleteStudents
              ? `<a class="button button-primary review-action" href="${teacherSheetHref(item, term)}">Continue marking</a>`
              : '<span class="review-done">Complete</span>'}</td>
          </tr>`;
          }).join("")}</tbody>
        </table></div>
        <p class="table-footnote">Showing all ${items.length} class and subject combinations for ${escapeHTML(term)}: ${completeCount} recorded, ${outstanding.length} still need marks.</p>
      `;
  };
  termInput.addEventListener("input", render);
  termInput.addEventListener("change", render);
  render();
}

function renderDepartments() {
  const departments = getSubjects();
  const records = getRecords();
  document.getElementById("department-count").textContent = SCHOOL_LEVELS.reduce((count, level) => count + departments[level].length, 0);
  document.getElementById("department-list").innerHTML = SCHOOL_LEVELS.map(level => `
    <h3 class="subject-level-heading">${level} subjects</h3>
    <ul class="department-list">${departments[level].map(subject => {
      const count = records.filter(record => record.level === level && record.department === subject).length;
      return `<li><span class="department-list-icon">◫</span><span class="department-list-name"><strong>${escapeHTML(subject)}</strong><small>${count} ${count === 1 ? "score entry" : "score entries"}</small></span><button class="icon-button delete-department" type="button" data-level="${level}" data-subject="${escapeHTML(subject)}" aria-label="Remove ${escapeHTML(subject)} from ${level}"${count ? " disabled title=\"Subject has score entries\"" : ' title="Remove subject"'}>×</button></li>`;
    }).join("")}</ul>`).join("");
}

function setupDepartmentForm() {
  const form = document.getElementById("department-form");
  if (!form) return;
  form.addEventListener("submit", event => {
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
    if (departments[level].some(subject => subject.toLocaleLowerCase() === input.toLocaleLowerCase())) {
      message.textContent = "That subject already exists for this level.";
      message.className = "form-message error";
      return;
    }
    if (!writeStorage(STORAGE_KEYS.departments, { ...departments, [level]: [...departments[level], input] })) {
      message.textContent = "Could not save this subject. Check browser storage and try again.";
      message.className = "form-message error";
      return;
    }
    form.reset();
    message.textContent = `${input} added to ${level}.`;
    message.className = "form-message success";
    updateDepartmentSelects();
    renderDepartments();
  });
  document.getElementById("department-list").addEventListener("click", event => {
    const button = event.target.closest(".delete-department");
    if (!button || button.disabled) return;
    const { level, subject } = button.dataset;
    const departments = getSubjects();
    if (!writeStorage(STORAGE_KEYS.departments, {
      ...departments, [level]: departments[level].filter(item => item !== subject)
    })) {
      const message = document.getElementById("department-message");
      message.textContent = "Could not remove this subject. Check browser storage and try again.";
      message.className = "form-message error";
      return;
    }
    updateDepartmentSelects();
    renderDepartments();
  });
}

function renderRecords() {
  const target = document.getElementById("records-table");
  if (!target) return;
  const search = document.getElementById("record-search").value.trim().toLocaleLowerCase();
  const department = document.getElementById("record-department").value;
  const [selectedLevel, selectedSubject] = department ? JSON.parse(department) : [];
  const records = getRecords().filter(record => {
    const matchesSearch = [record.studentName, record.studentId, record.className, record.term]
      .some(value => value.toLocaleLowerCase().includes(search));
    return matchesSearch && (!department || (record.level === selectedLevel && record.department === selectedSubject));
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  target.innerHTML = records.length ? `
    <div class="table-wrap"><table class="records-table">
      <thead><tr><th>Student</th><th>Level / subject</th><th>Term</th>${COMPONENTS.map(component => `<th>${escapeHTML(component.label)}</th>`).join("")}<th>Average</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${records.map(record => `
        <tr>
          <td><div class="student-cell"><span class="student-avatar">${escapeHTML(record.studentName.trim().charAt(0).toUpperCase())}</span><span><strong>${escapeHTML(record.studentName)}</strong><small>${escapeHTML(record.studentId)}</small></span></div></td>
          <td><strong>${escapeHTML(record.level)} · ${escapeHTML(record.department)}</strong><small class="cell-subtext">${escapeHTML(record.className)}</small></td>
          <td>${escapeHTML(record.term)}</td>
          ${COMPONENTS.map(component => `<td>${scoreValue(record, component.key)}</td>`).join("")}
          <td><span class="score-badge">${formatAverage(recordAverage(record))}</span></td>
          <td><button class="icon-button delete-record" type="button" data-id="${escapeHTML(record.id)}" aria-label="Delete score record for ${escapeHTML(record.studentName)}" title="Delete record">×</button></td>
        </tr>`).join("")}</tbody>
    </table></div>
    <p class="table-footnote">Showing ${records.length} ${records.length === 1 ? "record" : "records"} · Average is calculated across recorded assessment scores.</p>
  ` : emptyState(search || department ? "No matching records" : "No score entries yet", search || department ? "Try a different search or department filter." : "Score entries added by teachers will appear here.", !search && !department ? '<a class="text-link" href="teachers/class-lists.html" target="_self">Open teacher sheets →</a>' : "");
}

function setupRecords() {
  const search = document.getElementById("record-search");
  if (!search) return;
  search.addEventListener("input", renderRecords);
  document.getElementById("record-department").addEventListener("change", renderRecords);
  document.getElementById("records-table").addEventListener("click", event => {
    const button = event.target.closest(".delete-record");
    if (!button) return;
    if (!window.confirm("Delete this score record? This cannot be undone.")) return;
    const nextRecords = getRecords().filter(record => record.id !== button.dataset.id);
    if (!writeStorage(STORAGE_KEYS.records, nextRecords)) {
      window.alert("Could not delete the record. Check browser storage and try again.");
      return;
    }
    renderRecords();
  });
}

function renderReports() {
  const term = document.getElementById("report-term").value;
  const records = getRecords().filter(record => !term || record.term === term);
  const attendance = getAttendance().filter(item => !term || item.term === term);
  const finalMarks = getFinalMarks().filter(item => !term || item.term === term);
  const studentSelect = document.getElementById("report-student");
  const students = [...new Map([
    ...records.map(record => [record.studentId, {
      studentId: record.studentId, studentName: record.studentName, className: record.className
    }]),
    ...attendance.map(item => [item.studentId, {
      studentId: item.studentId, studentName: item.studentName, className: item.className
    }]),
    ...finalMarks.map(item => [item.studentId, {
      studentId: item.studentId, studentName: item.studentName, className: item.className
    }])
  ]).values()].sort((a, b) => a.studentName.localeCompare(b.studentName));
  const selected = studentSelect.value;
  studentSelect.innerHTML = `<option value="">Choose a student</option>${students.map(student =>
    `<option value="${escapeHTML(student.studentId)}">${escapeHTML(student.studentName)} · ${escapeHTML(student.className)}</option>`
  ).join("")}`;
  studentSelect.value = students.some(student => student.studentId === selected) ? selected : "";
  const report = term ? records.filter(record => record.studentId === studentSelect.value) : [];
  const selectedStudent = students.find(student => student.studentId === studentSelect.value);
  const studentAttendance = attendance.find(item => item.studentId === studentSelect.value);
  const studentFinalMarks = finalMarks.filter(item => item.studentId === studentSelect.value);
  document.getElementById("report-card").innerHTML = selectedStudent && term ? `
    <div class="report-heading"><div><h3>${escapeHTML(selectedStudent.studentName)}</h3><p>${escapeHTML(selectedStudent.studentId)} · ${escapeHTML(selectedStudent.className)} · ${escapeHTML(term)}</p></div>
    <span class="score-badge">Overall ${formatAverage(average(report.map(record => recordAverage(record))))}</span></div>
    <p class="attendance-summary"><strong>Total attendance:</strong> ${studentAttendance ? `${studentAttendance.daysPresent} days present` : "Not recorded"}</p>
    ${report.length || studentFinalMarks.length ? `<div class="table-wrap"><table><thead><tr><th>Subject</th>${COMPONENTS.map(component => `<th>${escapeHTML(component.label)}</th>`).join("")}<th>Average</th><th>Project work (/10)</th><th>Exam theory (/40)</th><th>Final mark (/50)</th></tr></thead><tbody>
      ${[...new Set([...report.map(record => record.department), ...studentFinalMarks.map(mark => mark.department)])].map(subject => {
        const subjectRecord = report.find(record => record.department === subject);
        const finalMark = studentFinalMarks.find(mark => mark.department === subject);
        return `<tr><td><strong>${escapeHTML(subjectRecord?.level || finalMark?.level || studentLevel("", selectedStudent.className))} · ${escapeHTML(subject)}</strong></td>
          ${COMPONENTS.map(component => `<td>${subjectRecord ? scoreValue(subjectRecord, component.key) : "—"}</td>`).join("")}
          <td>${subjectRecord ? `<span class="score-badge">${formatAverage(recordAverage(subjectRecord))}</span>` : "—"}</td>
          <td>${finalMark?.projectWork ?? "—"}</td><td>${finalMark?.theory ?? "—"}</td>
          <td>${finalMark ? `${finalMarkTotal(finalMark)} / 50` : "—"}</td></tr>`;
      }).join("")}
    </tbody></table></div>` : emptyState("No subject scores recorded", "Attendance is available for this student, but no subject scores have been recorded for this term.")}`
    : emptyState("Choose a term and student", "Select one academic term, then choose a student to view their terminal report.");
  if (selectedStudent && term && !report.length && !studentFinalMarks.length && studentAttendance) {
    document.getElementById("report-card").innerHTML = `
      <div class="report-heading"><div><h3>${escapeHTML(selectedStudent.studentName)}</h3><p>${escapeHTML(selectedStudent.studentId)} · ${escapeHTML(selectedStudent.className)} · ${escapeHTML(term)}</p></div></div>
      <p class="attendance-summary"><strong>Total attendance:</strong> ${studentAttendance ? `${studentAttendance.daysPresent} days present` : "Not recorded"}</p>`;
  }

  const rankTable = list => list.length ? `<ol class="rank-list">${list.map((item, index) => {
    const rank = index && item.average === list[index - 1].average ? list[index - 1].rank : index + 1;
    item.rank = rank;
    return `<li><span class="rank-number">${["1st", "2nd", "3rd"][rank - 1] || `${rank}th`}</span><span class="rank-name"><strong>${escapeHTML(item.studentName)}</strong><small>${escapeHTML(item.className)}</small></span><b>${formatAverage(item.average)}</b></li>`;
  }).join("")}</ol>` : `<p class="panel-subtitle">No scores available yet.</p>`;
  const topThree = list => {
    const ranked = studentsWithAverages(list).map((student, index, all) => ({
      ...student,
      rank: index && student.average === all[index - 1].average ? all[index - 1].rank : index + 1
    }));
    return ranked.filter(student => student.rank <= 3);
  };
  const studentsWithAverages = list => [...new Map(list.map(record => [record.studentId, {
    studentId: record.studentId, studentName: record.studentName, className: record.className,
    average: average(list.filter(item => item.studentId === record.studentId).map(recordAverage))
  }])).values()].sort((a, b) => b.average - a.average);
  const classNames = [...new Set(records.map(record => record.className))].sort();
  const subjects = getSubjects();
  document.getElementById("overall-rankings").innerHTML = records.length ? `
    <section class="ranking-block"><h3>Whole school · Overall</h3>${rankTable(topThree(records))}</section>
    ${classNames.map(className => `<section class="ranking-block"><h3>${escapeHTML(className)} · Overall</h3>${rankTable(topThree(records.filter(record => record.className === className)))}</section>`).join("")}
    ${SCHOOL_LEVELS.map(level => subjects[level].map(subject => {
      const subjectRecords = records.filter(record => record.level === level && record.department === subject);
      return subjectRecords.length ? `<section class="ranking-block"><h3>${level} · ${escapeHTML(subject)} · Whole school</h3>${rankTable(topThree(subjectRecords))}</section>` : "";
    }).join("")).join("")}
    ${classNames.map(className => SCHOOL_LEVELS.map(level => subjects[level].map(subject => {
      const subjectRecords = records.filter(record => record.className === className && record.level === level && record.department === subject);
      return subjectRecords.length ? `<section class="ranking-block"><h3>${escapeHTML(className)} · ${escapeHTML(subject)}</h3>${rankTable(topThree(subjectRecords))}</section>` : "";
    }).join("")).join("")).join("")}` : emptyState("No rankings yet", "Enter student scores to see class and school rankings.");
}

function setupReportExport() {
  const button = document.getElementById("export-report");
  if (!button) return;
  button.addEventListener("click", () => {
    const term = document.getElementById("report-term").value;
    const records = getRecords().filter(record => !term || record.term === term);
    const attendance = getAttendance().filter(item => !term || item.term === term);
    const finalMarks = getFinalMarks().filter(item => !term || item.term === term);
    const attendanceByStudent = new Map(attendance.map(item => [`${item.studentId}\u0000${item.term}`, item.daysPresent]));
    const finalMarksByStudent = new Map(finalMarks.map(item => [`${item.studentId}\u0000${item.term}\u0000${item.department}`, item]));
    const header = ["Student name", "Student ID", "Level", "Class", "Subject", "Term", ...COMPONENTS.map(component => component.label), "Average", "Project work (/10)", "Exam theory (/40)", "Final exam mark (/50)", "Total attendance (days)"];
    const rows = records.map(record => [
      record.studentName, record.studentId, record.level, record.className, record.department, record.term,
      ...COMPONENTS.map(component => record[component.key]), recordAverage(record).toFixed(1),
      finalMarksByStudent.get(`${record.studentId}\u0000${record.term}\u0000${record.department}`)?.projectWork ?? "",
      finalMarksByStudent.get(`${record.studentId}\u0000${record.term}\u0000${record.department}`)?.theory ?? "",
      finalMarkTotal(finalMarksByStudent.get(`${record.studentId}\u0000${record.term}\u0000${record.department}`) || {}) ?? "",
      attendanceByStudent.get(`${record.studentId}\u0000${record.term}`) ?? ""
    ]);
    const studentsWithRecords = new Set(records.map(record => `${record.studentId}\u0000${record.term}`));
    const extraRows = new Map();
    finalMarks.forEach(item => {
      const studentTerm = `${item.studentId}\u0000${item.term}`;
      const subjectKey = `${studentTerm}\u0000${item.department}`;
      if (records.some(record => record.studentId === item.studentId && record.term === item.term && record.department === item.department)) return;
      const row = [
        item.studentName, item.studentId, item.level, item.className, "", item.term,
        ...COMPONENTS.map(() => ""), "", "", "", "", ""
      ];
      row[4] = item.department;
      row[row.length - 4] = item.projectWork ?? "";
      row[row.length - 3] = item.theory ?? "";
      row[row.length - 2] = finalMarkTotal(item) ?? "";
      row[row.length - 1] = attendanceByStudent.get(studentTerm) ?? "";
      extraRows.set(subjectKey, row);
    });
    attendance.forEach(item => {
      const studentTerm = `${item.studentId}\u0000${item.term}`;
      if (studentsWithRecords.has(studentTerm)) return;
      const marksForStudent = finalMarks.filter(mark => mark.studentId === item.studentId && mark.term === item.term);
      if (marksForStudent.length) {
        const firstSubjectRow = extraRows.get(`${studentTerm}\u0000${marksForStudent[0].department}`);
        if (firstSubjectRow) firstSubjectRow[firstSubjectRow.length - 1] = item.daysPresent;
        return;
      }
      const key = `${studentTerm}\u0000`;
      const row = [
        item.studentName, item.studentId, item.level, item.className, "", item.term,
        ...COMPONENTS.map(() => ""), "", "", "", "", item.daysPresent
      ];
      extraRows.set(key, row);
    });
    rows.push(...extraRows.values());
    const csv = [header, ...rows].map(row => row.map(value =>
      `"${String(value).replace(/"/g, '""')}"`
    ).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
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
    const classes = CLASSES_BY_LEVEL[level] || [];
    classSelect.innerHTML = `<option value="">${level ? "Choose class" : "Choose level first"}</option>${classes.map(className =>
      `<option value="${escapeHTML(className)}">${escapeHTML(className)}</option>`
    ).join("")}`;
    classSelect.disabled = !level;
  };
  const render = () => {
    const students = getStudents().sort((a, b) => studentLevel(a.level, a.className).localeCompare(studentLevel(b.level, b.className)) || a.className.localeCompare(b.className) || a.name.localeCompare(b.name));
    document.getElementById("student-count").textContent = students.length;
    list.innerHTML = students.length ? `<div class="table-wrap"><table><thead><tr><th>Student ID</th><th>Student name</th><th>Level</th><th>Class</th></tr></thead><tbody>
      ${students.map(student => `<tr><td><strong>${escapeHTML(student.id)}</strong></td><td>${escapeHTML(student.name)}</td><td>${studentLevel(student.level, student.className)}</td><td>${escapeHTML(student.className)}</td></tr>`).join("")}
      </tbody></table></div>` : emptyState("No students registered", "Add a student to create the school roster.");
  };
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const name = data.get("name").toString().trim();
    const level = data.get("level").toString();
    const className = data.get("className").toString();
    const message = document.getElementById("student-message");
    const students = getStudents();
    const year = new Date().getFullYear();
    const sequence = students.reduce((max, student) => Math.max(max, Number(student.id.match(/^STU-\d{4}-(\d+)$/)?.[1]) || 0), 0) + 1;
    const student = { id: `STU-${year}-${String(sequence).padStart(4, "0")}`, name, className, level };
    if (!writeStorage(STORAGE_KEYS.students, [...students, student])) {
      message.textContent = "Could not save this student. Check browser storage and try again.";
      message.className = "form-message error";
      return;
    }
    form.reset();
    document.getElementById("generated-id").textContent = `Student added. ID: ${student.id}`;
    message.textContent = "";
    render();
  });
  levelSelect.addEventListener("change", updateClassOptions);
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
  const requested = new URLSearchParams(location.search);
  const students = getStudents();
  const availableLevels = new Set(students.map(student => studentLevel(student.level, student.className)));
  levelSelect.value = SCHOOL_LEVELS.includes(requested.get("level"))
    ? requested.get("level")
    : SCHOOL_LEVELS.find(level => availableLevels.has(level)) || SCHOOL_LEVELS[0];
  termInput.value = requested.get("term") || "";
  const updateChoices = () => {
    const level = levelSelect.value;
    const classes = CLASSES_BY_LEVEL[level] || [];
    const subjects = getSubjects()[level] || [];
    classSelect.innerHTML = `<option value="">${level ? "Choose class" : "Choose a level first"}</option>${classes.map(name => `<option value="${escapeHTML(name)}">${escapeHTML(name)}</option>`).join("")}`;
    subjectSelect.innerHTML = `<option value="">${level ? subjects.length ? "Choose subject" : "No subjects available" : "Choose a level first"}</option>${subjects.map(subject => `<option value="${escapeHTML(subject)}">${escapeHTML(subject)}</option>`).join("")}`;
    classSelect.disabled = !level;
    subjectSelect.disabled = !level || !subjects.length;
  };
  function render() {
    const level = levelSelect.value;
    const selectedClass = classSelect.value;
    const subject = subjectSelect.value;
    const term = termInput.value.trim();
    const roster = getStudents().filter(student =>
      studentLevel(student.level, student.className) === level &&
      normalizeClassName(student.className, level) === normalizeClassName(selectedClass, level)
    ).sort((a, b) => a.name.localeCompare(b.name));
    const records = getRecords();
    const attendance = getAttendance();
    const finalMarks = getFinalMarks();
    table.innerHTML = selectedClass ? `<div class="table-wrap"><table class="teacher-table"><thead><tr><th>#</th><th>Student ID</th><th>Student name</th><th>Attendance (days)</th>${COMPONENTS.map(component => `<th>${component.label}</th>`).join("")}</tr></thead><tbody>
      ${roster.map((student, index) => {
        const record = records.find(item => item.studentId === student.id && item.level === level && item.department === subject && item.term === term);
        const studentAttendance = attendance.find(item => item.studentId === student.id && item.term === term);
        return `<tr><td>${index + 1}</td><td>${escapeHTML(student.id)}</td><td><strong>${escapeHTML(student.name)}</strong></td>
          <td><input aria-label="Total attendance days for ${escapeHTML(student.name)}" type="number" min="0" max="365" step="1" data-attendance="${escapeHTML(student.id)}" value="${studentAttendance ? escapeHTML(studentAttendance.daysPresent) : ""}"${term ? "" : " disabled"}></td>
          ${COMPONENTS.map(component => `<td><input aria-label="${component.label} for ${escapeHTML(student.name)}" type="number" min="0" max="100" step="0.5" data-student="${escapeHTML(student.id)}" data-component="${component.key}" value="${record && record[component.key] !== undefined ? escapeHTML(record[component.key]) : ""}"${subject && term ? "" : " disabled"}></td>`).join("")}</tr>`;
      }).join("")}
    </tbody></table></div>
    <section class="final-mark-entry">
      <div class="panel-heading"><div><h3>Final exam mark (out of 50)</h3><p class="panel-subtitle">For the selected subject: project work is out of 10 and exam theory is out of 40. Choose a subject and term to enter these marks; the total is calculated automatically.</p></div></div>
      <div class="table-wrap"><table class="teacher-table final-mark-table"><thead><tr><th>Student</th><th>Project work (/10)</th><th>Exam theory (/40)</th><th>Overall mark (/50)</th></tr></thead><tbody>
        ${roster.map(student => {
          const mark = finalMarks.find(item =>
            item.studentId === student.id && item.term === term &&
            item.level === level && item.department === subject
          );
          const total = mark ? finalMarkTotal(mark) : null;
          return `<tr><td><strong>${escapeHTML(student.name)}</strong></td>
            <td><input aria-label="Project work mark out of 10 for ${escapeHTML(student.name)}" type="number" min="0" max="10" step="0.5" data-final-mark="${escapeHTML(student.id)}" data-final-component="projectWork" value="${mark?.projectWork ?? ""}"${subject && term ? "" : " disabled"}></td>
            <td><input aria-label="Exam theory mark out of 40 for ${escapeHTML(student.name)}" type="number" min="0" max="40" step="0.5" data-final-mark="${escapeHTML(student.id)}" data-final-component="theory" value="${mark?.theory ?? ""}"${subject && term ? "" : " disabled"}></td>
            <td><strong data-final-total="${escapeHTML(student.id)}">${total === null ? "—" : `${total} / 50`}</strong></td></tr>`;
        }).join("")}
      </tbody></table></div>
    </section>
    ${roster.length ? `<p class="table-footnote">${escapeHTML(level)} · ${escapeHTML(selectedClass)} · ${roster.length} students · ${escapeHTML(subject || "Choose a subject")} · ${escapeHTML(term || "Enter a term")}. Attendance can be entered without selecting a subject.</p>` : emptyState("No students registered for this class", `Check that students are assigned to ${escapeHTML(selectedClass)} in the student register.`)}` : emptyState("Choose a class", "Select a class to load its printable student list.");
    document.getElementById("save-sheet").disabled = !selectedClass || !term || !roster.length;
  }
  levelSelect.addEventListener("change", () => {
    updateChoices();
    render();
  });
  [classSelect, subjectSelect, termInput].forEach(input => {
    input.addEventListener("input", render);
    input.addEventListener("change", render);
  });
  table.addEventListener("input", event => {
    const input = event.target.closest("input[data-final-mark]");
    if (!input) return;
    const studentId = input.dataset.finalMark;
    const values = [...table.querySelectorAll("input[data-final-mark]")]
      .filter(field => field.dataset.finalMark === studentId);
    const mark = Object.fromEntries(values.map(field => [field.dataset.finalComponent, field.value]));
    const total = finalMarkTotal(mark);
    const output = [...table.querySelectorAll("[data-final-total]")]
      .find(element => element.dataset.finalTotal === studentId);
    output.textContent = total === null ? "—" : `${total} / 50`;
  });
  updateChoices();
  if (requested.get("className")) classSelect.value = requested.get("className");
  if (requested.get("subject")) subjectSelect.value = requested.get("subject");
  render();
  form.addEventListener("submit", event => {
    event.preventDefault();
    const inputs = [...table.querySelectorAll("input[data-student]")];
    const attendanceInputs = [...table.querySelectorAll("input[data-attendance]")];
    const finalMarkInputs = [...table.querySelectorAll("input[data-final-mark]")];
    const rosterIds = [...new Set(inputs.map(input => input.dataset.student))];
    const level = levelSelect.value;
    const term = termInput.value.trim();
    let nextRecords = getRecords();
    let nextAttendance = getAttendance();
    const hasScores = inputs.some(input => input.value !== "");
    const hasAttendance = attendanceInputs.some(input => input.value !== "");
    const hasFinalMarks = finalMarkInputs.some(input => input.value !== "");
    const message = document.getElementById("sheet-message");
    if (!hasScores && !hasAttendance && !hasFinalMarks) {
      message.textContent = "Enter attendance, final exam marks, or assessment scores before saving.";
      message.className = "form-message error";
      return;
    }
    if (!subjectSelect.value && (hasScores || hasFinalMarks)) {
      message.textContent = "Choose a subject before saving subject or final exam marks.";
      message.className = "form-message error";
      return;
    }
    if (attendanceInputs.some(input => input.value !== "" &&
      (!Number.isInteger(Number(input.value)) || Number(input.value) < 0 || Number(input.value) > 365))) {
      message.textContent = "Attendance must be a whole number from 0 to 365 days.";
      message.className = "form-message error";
      return;
    }
    if (inputs.some(input => input.value !== "" &&
      (!Number.isFinite(Number(input.value)) || Number(input.value) < 0 || Number(input.value) > 100))) {
      message.textContent = "Scores must be numbers from 0 to 100. Leave an assessment blank if it has not been marked yet.";
      message.className = "form-message error";
      return;
    }
    if (hasScores && !subjectSelect.value) {
      message.textContent = "Choose a subject before saving assessment marks.";
      message.className = "form-message error";
      return;
    }
    if (finalMarkInputs.some(input => input.value !== "" && (
      !Number.isFinite(Number(input.value)) || Number(input.value) < 0 ||
      Number(input.value) > (input.dataset.finalComponent === "projectWork" ? 10 : 40)
    ))) {
      message.textContent = "Project work must be 0–10 and exam theory must be 0–40.";
      message.className = "form-message error";
      return;
    }
    if (subjectSelect.value && hasScores) {
      const byStudent = new Map(rosterIds.map(id => [id, inputs.filter(input => input.dataset.student === id)]));
      for (const [id, fields] of byStudent) {
        const values = fields.map(field => field.value);
        if (values.every(value => value === "")) continue;
        const student = getStudents().find(item => item.id === id);
        const existing = nextRecords.find(record =>
          record.studentId === id && record.level === level &&
          record.department === subjectSelect.value && record.term === term
        );
        const savedScores = Object.fromEntries(fields.filter(field => field.value !== "")
          .map(field => [field.dataset.component, Number(field.value)]));
        nextRecords = nextRecords.filter(record =>
          record.studentId !== id || record.level !== level ||
          record.department !== subjectSelect.value || record.term !== term
        );
        nextRecords.push({
          ...existing,
          id: existing?.id || `${id}-${level}-${subjectSelect.value}-${term}`,
          studentId: id, studentName: student.name, className: student.className, level,
          department: subjectSelect.value, term,
          ...savedScores,
          createdAt: new Date().toISOString()
        });
      }
    }
    let nextFinalMarks = getFinalMarks();
    const studentsById = new Map(getStudents().map(student => [student.id, student]));
    const finalMarksByStudent = new Map();
    for (const input of finalMarkInputs) {
      const current = finalMarksByStudent.get(input.dataset.finalMark) || {};
      current[input.dataset.finalComponent] = input.value;
      finalMarksByStudent.set(input.dataset.finalMark, current);
    }
    for (const [studentId, values] of finalMarksByStudent) {
      if (Object.values(values).every(value => value === "")) continue;
      const student = studentsById.get(studentId);
      const existing = nextFinalMarks.find(item =>
        item.studentId === studentId && item.term === term &&
        item.level === level && item.department === subjectSelect.value
      ) || {};
      nextFinalMarks = nextFinalMarks.filter(item =>
        item.studentId !== studentId || item.term !== term ||
        item.level !== level || item.department !== subjectSelect.value
      );
      nextFinalMarks.push({
        ...existing, ...Object.fromEntries(Object.entries(values)
          .filter(([, value]) => value !== "")
          .map(([key, value]) => [key, Number(value)])),
        studentId, studentName: student.name, className: student.className,
        level, department: subjectSelect.value, term, updatedAt: new Date().toISOString()
      });
    }
    for (const input of attendanceInputs) {
      if (input.value === "") continue;
      const student = studentsById.get(input.dataset.attendance);
      nextAttendance = nextAttendance.filter(item =>
        item.studentId !== student.id || item.term !== term
      );
      nextAttendance.push({
        studentId: student.id, studentName: student.name, className: student.className,
        level, term, daysPresent: Number(input.value), updatedAt: new Date().toISOString()
      });
    }
    if (hasAttendance && !writeStorage(STORAGE_KEYS.attendance, nextAttendance)) {
      message.textContent = "Could not save attendance. Check browser storage and try again.";
      message.className = "form-message error";
      return;
    }
    if (hasFinalMarks && !writeStorage(STORAGE_KEYS.finalMarks, nextFinalMarks)) {
      message.textContent = "Could not save final exam marks. Check browser storage and try again.";
      message.className = "form-message error";
      return;
    }
    if ((subjectSelect.value && hasScores) && !writeStorage(STORAGE_KEYS.records, nextRecords)) {
      message.textContent = "Could not save scores. Check browser storage and try again.";
      message.className = "form-message error";
      return;
    }
    message.textContent = [hasAttendance && "attendance", hasFinalMarks && "final exam marks", hasScores && "class scores"]
      .filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1").replace(/^./, first => first.toUpperCase()) + " saved.";
    message.className = "form-message success";
    render();
  });
}

document.addEventListener("DOMContentLoaded", () => {
  renderSidebar();
  setupTeacherProfile();
  getSubjects();
  updateDepartmentSelects();
  setupDepartmentForm();
  setupRecords();
  setupReportExport();
  setupStudents();
  setupTeacherSheets();
  setupReview();
  if (document.body.dataset.page === "overview") renderOverview();
  if (document.body.dataset.page === "departments") renderDepartments();
  if (document.body.dataset.page === "records") renderRecords();
  if (document.body.dataset.page === "reports") {
    const terms = [...new Set([
      ...getRecords().map(record => record.term),
      ...getAttendance().map(item => item.term),
      ...getFinalMarks().map(mark => mark.term)
    ].filter(Boolean))].sort();
    document.getElementById("report-term").innerHTML = `<option value="">All terms</option>${terms.map(term => `<option>${escapeHTML(term)}</option>`).join("")}`;
    document.getElementById("report-term").addEventListener("change", renderReports);
    document.getElementById("report-student").addEventListener("change", renderReports);
    renderReports();
  }
});
