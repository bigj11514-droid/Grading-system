const DASHBOARD_SUPABASE_URL = "https://gwjibeptggbyeganpfsg.supabase.co";
const DASHBOARD_SUPABASE_KEY = "sb_publishable_3M3wFSJ5ItbiIbVeoj3Jfw_ocfiJ3Or";
let dashboardData = {
  students: [], records: [], attendance: [], subjects: [], teacherName: "", terms: [], years: [],
};
const GRADE_COLORS = ["#7058d8", "#4692ed", "#25b8c5", "#42b88a", "#f0b547"];
const PERFORMANCE_COLORS = ["#42b88a", "#f0b547", "#ee7182"];
const DASHBOARD_CLASSES = {
  Basic: ["Basic 1", "Basic 2", "Basic 3", "Basic 4", "Basic 5", "Basic 6"],
  JHS: ["JHS 1", "JHS 2", "JHS 3"],
};

function dashboardEscape(value) {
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

function validDashboardScore(value) {
  return (
    value !== null &&
    value !== undefined &&
    value !== "" &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0 &&
    Number(value) <= 100
  );
}

function average(values) {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null;
}

function percentage(value) {
  return value === null || value === undefined ? "—" : `${Math.round(value)}%`;
}

function termYear(term) {
  return String(term || "").match(/\b(20\d{2})\b/)?.[1] || "";
}

function canonicalClassName(value) {
  const match = String(value || "")
    .trim()
    .match(/^(basic|jhs)\s*([1-6])$/i);
  if (!match) return String(value || "");
  const level = match[1].toLocaleLowerCase() === "basic" ? "Basic" : "JHS";
  const grade = Number(match[2]);
  return DASHBOARD_CLASSES[level].includes(`${level} ${grade}`)
    ? `${level} ${grade}`
    : String(value);
}

function dashboardStudentLevel(student) {
  const level = String(student.level || "")
    .trim()
    .toLocaleLowerCase();
  if (level === "basic") return "Basic";
  if (level === "jhs") return "JHS";
  const className = canonicalClassName(student.className);
  if (className.startsWith("Basic ")) return "Basic";
  if (className.startsWith("JHS ")) return "JHS";
  return "";
}

function canonicalGender(value) {
  const gender = String(value || "")
    .trim()
    .toLocaleLowerCase();
  if (gender === "male" || gender === "m") return "Male";
  if (gender === "female" || gender === "f") return "Female";
  if (gender === "prefer not to say") return "Prefer not to say";
  return "";
}

function loadDashboardData() {
  return dashboardData;
}

async function fetchAllDashboardRows(client, table, columns) {
  const pageSize = 1000;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from(table)
      .select(columns)
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data || []));
    if (!data || data.length < pageSize) return rows;
  }
}

async function refreshDashboardData() {
  try {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    const client = window.supabase || createClient(DASHBOARD_SUPABASE_URL, DASHBOARD_SUPABASE_KEY);
    const [studentRows, scoreRows, attendanceRows, subjectRows, profileRows] = await Promise.all([
      fetchAllDashboardRows(client, "students", "student_id, student_name, level, class_name, gender"),
      fetchAllDashboardRows(client, "scores", "*"),
      fetchAllDashboardRows(client, "attendance", "student_id, student_name, class_name, level, term, days_present, updated_at"),
      fetchAllDashboardRows(client, "subjects", "level, subject_name"),
      fetchAllDashboardRows(client, "teacher_profiles", "profile_id, teacher_name"),
    ]);
    const savedStudents = studentRows.map((student) => ({
      id: student.student_id, name: student.student_name, level: student.level,
      className: student.class_name, gender: student.gender,
    }));
    const records = scoreRows.map((record) => ({
      studentId: record.student_id, studentName: record.student_name,
      className: record.class_name, level: record.level, term: record.term,
      exam: record.exam, test1: record.test1, test2: record.test2,
      groupWork: record.group_work, projectWork: record.project_work,
      department: record.subject,
    }));
    const attendance = attendanceRows.map((item) => ({
      studentId: item.student_id, studentName: item.student_name,
      className: item.class_name, level: item.level, term: item.term,
      daysPresent: item.days_present,
    }));
    const rosterById = new Map();

  if (savedStudents) {
    savedStudents.forEach((student) => {
      if (student && student.id !== undefined)
        rosterById.set(String(student.id), student);
    });
  }
  for (const entry of [...records, ...attendance]) {
    if (
      !entry ||
      entry.studentId === undefined ||
      rosterById.has(String(entry.studentId))
    )
      continue;
    rosterById.set(String(entry.studentId), {
      id: entry.studentId,
      name: entry.studentName,
      className: entry.className,
      level: entry.level,
      gender: entry.gender,
    });
  }
  const students = [...rosterById.values()].map((student) => ({
    id: String(student.id),
    name: String(student.name || "Unnamed student"),
    className: canonicalClassName(
      student.className || student.level || "Class not set",
    ),
    level: String(student.level || ""),
    gender: canonicalGender(student.gender),
    records: records.filter(
      (record) => record && String(record.studentId) === String(student.id),
    ),
    attendanceRecords: attendance.filter(
      (item) => item && String(item.studentId) === String(student.id),
    ),
  }));
  const terms = [
    ...new Set(
      [
        ...records.map((record) => record?.term),
        ...attendance.map((item) => item?.term),
      ]
        .filter(Boolean)
        .map(String),
    ),
  ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const years = [...new Set(terms.map(termYear).filter(Boolean))].sort();
    dashboardData = {
      students,
      records,
      attendance,
      subjects: subjectRows,
      teacherName: profileRows.find((profile) => profile.profile_id === "default")?.teacher_name || "",
      terms,
      years,
    };
    renderAnalyticsDashboard();
  } catch (error) {
    console.error("Could not load dashboard data from Supabase.", error);
    const updated = document.getElementById("dashboard-updated");
    if (updated) updated.textContent = `Could not load dashboard data from Supabase: ${error.message || "check the Supabase tables and read policies."}`;
  }
}

function studentInitials(name) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toLocaleUpperCase();
}

function renderStudentAvatar(student, large = false) {
  const colors =
    student.gender.toLocaleLowerCase() === "female"
      ? ["#f3e9ff", "#704dc0"]
      : student.gender.toLocaleLowerCase() === "male"
        ? ["#e5f1ff", "#3973bd"]
        : ["#eee9ff", "#5d50aa"];
  return `<span class="student-avatar${large ? " student-avatar-large" : ""}" style="--avatar-bg:${colors[0]};--avatar-ink:${colors[1]}" aria-hidden="true">${dashboardEscape(studentInitials(student.name))}</span>`;
}

function filteredEntries(entries) {
  const selectedTerm = document.getElementById("filter-term").value;
  const selectedYear = document.getElementById("filter-year").value;
  return entries.filter(
    (entry) =>
      (!selectedTerm || String(entry.term || "") === selectedTerm) &&
      (!selectedYear || termYear(entry.term) === selectedYear),
  );
}

function getFilteredStudents(data = loadDashboardData()) {
  const selectedLevel = document.getElementById("filter-level").value;
  const selectedClass = document.getElementById("filter-grade").value;
  const selectedGender = document.getElementById("filter-gender").value;
  const scopedRecords = filteredEntries(data.records);
  const scopedAttendance = filteredEntries(data.attendance);
  return data.students
    .filter(
      (student) =>
        (!selectedLevel || dashboardStudentLevel(student) === selectedLevel) &&
        (!selectedClass || student.className === selectedClass) &&
        (!selectedGender ||
          (selectedGender === "__not_recorded"
            ? !student.gender
            : student.gender === selectedGender)),
    )
    .map((student) => {
      const studentRecords = scopedRecords.filter(
        (record) => String(record.studentId) === student.id,
      );
      const subjectScores = new Map();
      studentRecords.forEach((record) => {
        if (!validDashboardScore(record.exam) || !record.department) return;
        const subject = String(
          record.department === "English"
            ? "English Language"
            : record.department,
        );
        const scores = subjectScores.get(subject) || [];
        scores.push(Number(record.exam));
        subjectScores.set(subject, scores);
      });
      const scores = [...subjectScores].map(([subject, values]) => ({
        subject,
        score: average(values),
      }));
      const attendanceDays = scopedAttendance
        .filter(
          (item) =>
            String(item.studentId) === student.id &&
            Number.isFinite(Number(item.daysPresent)) &&
            Number(item.daysPresent) >= 0,
        )
        .map((item) => Number(item.daysPresent));
      const examScores = scores.map((item) => item.score);
      const attendanceAverage = average(attendanceDays);
      return {
        ...student,
        scores,
        examAverage: average(examScores),
        attendanceDays: attendanceAverage,
        terms: [
          ...new Set(
            studentRecords
              .map((record) => record.term)
              .filter(Boolean)
              .map(String),
          ),
        ],
      };
    });
}

function renderPopulationChart(students) {
  const classCounts = new Map();
  students.forEach((student) =>
    classCounts.set(
      student.className,
      (classCounts.get(student.className) || 0) + 1,
    ),
  );
  const classes = [...classCounts];
  const total = students.length;
  const circumference = 276.46;
  let offset = 0;
  const rings = total
    ? classes
        .map(([className, count], index) => {
          const length = (circumference * count) / total;
          const color = GRADE_COLORS[index % GRADE_COLORS.length];
          const circle = `<circle cx="60" cy="60" r="44" fill="none" stroke="${color}" stroke-width="15" stroke-dasharray="${length} ${circumference - length}" stroke-dashoffset="${-offset}" transform="rotate(-90 60 60)"><title>${dashboardEscape(className)}: ${count}</title></circle>`;
          offset += length;
          return circle;
        })
        .join("")
    : `<circle cx="60" cy="60" r="44" fill="none" stroke="#e9eaf2" stroke-width="15"/>`;

  document.getElementById("population-chart").innerHTML = `
    <div class="population-visual">
      <svg class="population-donut" viewBox="0 0 120 120" role="img" aria-label="Registered students distributed across ${classes.length} classes">
        ${rings}
        <text x="60" y="57" text-anchor="middle" class="donut-total">${total}</text>
        <text x="60" y="72" text-anchor="middle" class="donut-caption">students</text>
      </svg>
    </div>
    ${
      classes.length
        ? `<ul class="population-legend">${classes
            .map(
              ([className, count], index) => `
      <li><span class="legend-grade"><i style="--legend-color:${GRADE_COLORS[index % GRADE_COLORS.length]}"></i>${dashboardEscape(className)}</span>
        <strong>${count}</strong><span class="legend-percent">${percentage((count / total) * 100)}</span></li>
    `,
            )
            .join("")}</ul>`
        : '<p class="chart-empty">Add students to the register to see class distribution.</p>'
    }`;
}

function renderPerformanceChart(students) {
  const chart = document.getElementById("performance-chart");
  const subjects = [
    ...new Set(
      students.flatMap((student) => student.scores.map((item) => item.subject)),
    ),
  ];
  if (!subjects.length) {
    chart.innerHTML =
      '<div class="chart-empty">No exam scores are saved for this selection yet. Enter exam marks on a class score sheet to see results here.</div>';
    return;
  }

  const width = 900;
  const height = 302;
  const left = 48;
  const right = 12;
  const top = 20;
  const bottom = 52;
  const plotHeight = height - top - bottom;
  const plotWidth = width - left - right;
  const categories = [
    {
      name: "Pass",
      color: PERFORMANCE_COLORS[0],
      matches: (score) => score >= 70,
    },
    {
      name: "Average",
      color: PERFORMANCE_COLORS[1],
      matches: (score) => score >= 50 && score < 70,
    },
    {
      name: "Fail",
      color: PERFORMANCE_COLORS[2],
      matches: (score) => score < 50,
    },
  ];
  const barsPerSubject = subjects.map((subject) => {
    const scores = students.flatMap((student) =>
      student.scores
        .filter((item) => item.subject === subject)
        .map((item) => item.score),
    );
    return categories.map((category) => ({
      ...category,
      value: scores.length
        ? (scores.filter(category.matches).length / scores.length) * 100
        : 0,
    }));
  });
  const groupWidth = plotWidth / subjects.length;
  const barWidth = Math.min(18, groupWidth / 5);
  const gap = Math.min(5, groupWidth / 18);
  const bars = barsPerSubject
    .map((values, subjectIndex) =>
      values
        .map((bar, categoryIndex) => {
          const x =
            left +
            subjectIndex * groupWidth +
            (groupWidth - (barWidth * 3 + gap * 2)) / 2 +
            categoryIndex * (barWidth + gap);
          const barHeight = (plotHeight * bar.value) / 100;
          const y = top + plotHeight - barHeight;
          return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth}" height="${barHeight.toFixed(1)}" rx="4" fill="${bar.color}"><title>${dashboardEscape(subjects[subjectIndex])} · ${bar.name}: ${Math.round(bar.value)}%</title></rect><text x="${(x + barWidth / 2).toFixed(1)}" y="${Math.max(top + 10, y - 4).toFixed(1)}" text-anchor="middle" class="chart-value">${Math.round(bar.value)}%</text>`;
        })
        .join(""),
    )
    .join("");
  const grid = [0, 25, 50, 75, 100]
    .map((value) => {
      const y = top + plotHeight - (plotHeight * value) / 100;
      return `<line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}" class="${value === 0 ? "chart-axis" : "chart-gridline"}"/><text x="${left - 10}" y="${y + 4}" text-anchor="end" class="chart-tick">${value}%</text>`;
    })
    .join("");
  const labels = subjects
    .map((subject, index) => {
      const x = left + groupWidth * (index + 0.5);
      const words = subject.split(/\s+/);
      const lines =
        words.length > 2
          ? [words.slice(0, -1).join(" "), words.at(-1)]
          : [subject];
      return `<text x="${x}" y="${height - 24}" text-anchor="middle" class="chart-label">${lines.map((word, wordIndex) => `<tspan x="${x}" dy="${wordIndex ? 13 : 0}">${dashboardEscape(word)}</tspan>`).join("")}</text>`;
    })
    .join("");

  chart.innerHTML = `<svg class="performance-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Saved examination performance by subject: pass, average, and fail percentages">${grid}${bars}${labels}</svg>`;
}

function renderPerformers(students) {
  const bestExam = [...students]
    .filter((student) => student.examAverage !== null)
    .sort((a, b) => b.examAverage - a.examAverage)[0];
  const bestAttendance = [...students]
    .filter((student) => student.attendanceDays !== null)
    .sort((a, b) => b.attendanceDays - a.attendanceDays)[0];
  const performers = [
    {
      label: "Top examination average",
      student: bestExam,
      value: (student) => percentage(student.examAverage),
      color: "performer-purple",
    },
    {
      label: "Most attendance recorded",
      student: bestAttendance,
      value: (student) => `${student.attendanceDays.toFixed(1)} days`,
      color: "performer-blue",
    },
    {
      label: "Most improved exam results",
      unavailable: true,
      color: "performer-green",
    },
    {
      label: "Most improved attendance",
      unavailable: true,
      color: "performer-amber",
    },
  ];
  document.getElementById("performer-list").innerHTML = performers
    .map((item) =>
      item.student
        ? `
    <article class="performer-card ${item.color}">
      <div class="performer-card-heading"><span>${item.label}</span><span class="performer-mark" aria-hidden="true">✦</span></div>
      <button class="performer-student" type="button" data-student-id="${dashboardEscape(item.student.id)}">
        ${renderStudentAvatar(item.student, true)}
        <span class="performer-name"><strong>${dashboardEscape(item.student.name)}</strong><small>${dashboardEscape(item.student.className)}</small></span>
        <strong class="performer-value">${item.value(item.student)}</strong>
      </button>
    </article>
  `
        : `<article class="performer-card ${item.color} performer-empty"><span>${item.label}</span><p>${item.unavailable ? "Prior-term comparison is unavailable because saved marks do not include comparison history." : "No results are saved for the selected filters."}</p></article>`,
    )
    .join("");
}

function renderSubjectAverages(students) {
  const subjectScores = new Map();
  students.forEach((student) =>
    student.scores.forEach((item) => {
      const scores = subjectScores.get(item.subject) || [];
      scores.push(item.score);
      subjectScores.set(item.subject, scores);
    }),
  );
  const subjects = [...subjectScores];
  document.getElementById("subject-averages").innerHTML = subjects.length
    ? subjects
        .map(([subject, scores], index) => {
          const score = average(scores);
          const color = GRADE_COLORS[index % GRADE_COLORS.length];
          return `<div class="subject-score">
      <div class="subject-ring" style="--ring-value:${score * 3.6}deg;--ring-color:${color}" role="img" aria-label="${dashboardEscape(subject)} exam average ${percentage(score)}">
        <span>${percentage(score)}</span>
      </div>
      <strong>${dashboardEscape(subject)}</strong><small>Saved exam average</small>
    </div>`;
        })
        .join("")
    : '<p class="chart-empty">No exam marks are saved for this selection yet.</p>';
}

function renderStudentCards(students, expanded = false) {
  const grade = document.getElementById("student-grade-filter").value;
  const visible = students.filter(
    (student) => !grade || student.className === grade,
  );
  const shown = expanded ? visible : visible.slice(0, 6);
  const target = document.getElementById("student-grid");
  target.innerHTML = shown.length
    ? shown
        .map(
          (student) => `
    <button class="student-card" type="button" data-student-id="${dashboardEscape(student.id)}">
      <div class="student-card-top">${renderStudentAvatar(student)}
        <span class="student-grade-tag">${dashboardEscape(student.className)}</span>
      </div>
      <strong class="student-card-name">${dashboardEscape(student.name)}</strong>
      <span class="student-card-class">${dashboardEscape(student.level || "Registered student")}</span>
      <span class="student-card-divider"></span>
      <span class="student-metrics">
        <span><small>Exam average</small><strong>${percentage(student.examAverage)}</strong></span>
        <span><small>Attendance days</small><strong>${student.attendanceDays === null ? "—" : student.attendanceDays.toFixed(1)}</strong></span>
      </span>
    </button>
  `,
        )
        .join("")
    : '<p class="chart-empty student-empty">No registered students match the selected class.</p>';
  document.getElementById("student-count-label").textContent =
    `${visible.length} ${visible.length === 1 ? "student" : "students"}${grade ? ` · ${dashboardEscape(grade)}` : ""}`;
  const moreButton = document.getElementById("show-more-students");
  moreButton.hidden = visible.length <= 6;
  moreButton.textContent = expanded
    ? "Show fewer"
    : `Show all ${visible.length}`;
  moreButton.setAttribute("aria-expanded", String(expanded));
}

function renderStudentDetails(student) {
  if (!student) return;
  const dialog = document.getElementById("student-details-dialog");
  document.getElementById("student-details-content").innerHTML = `
    <div class="student-detail-heading">${renderStudentAvatar(student, true)}
      <div><p class="eyebrow">REGISTERED STUDENT</p><h2>${dashboardEscape(student.name)}</h2><p>${dashboardEscape(student.className)}${student.level ? ` · ${dashboardEscape(student.level)}` : ""}</p></div>
    </div>
    <div class="student-detail-stats">
      <div><small>Examination average</small><strong>${percentage(student.examAverage)}</strong></div>
      <div><small>Average attendance recorded</small><strong>${student.attendanceDays === null ? "—" : `${student.attendanceDays.toFixed(1)} days`}</strong></div>
      <div><small>Gender</small><strong>${dashboardEscape(student.gender || "Not recorded")}</strong></div>
      <div><small>Student ID</small><strong>${dashboardEscape(student.id)}</strong></div>
      <div><small>Terms with saved marks</small><strong>${student.terms.length ? dashboardEscape(student.terms.join(", ")) : "None"}</strong></div>
    </div>
    <h3>Saved examination scores</h3>
    ${
      student.scores.length
        ? `<ul class="student-subject-results">${student.scores
            .map(
              (item) => `
      <li><span>${dashboardEscape(item.subject)}</span><strong>${percentage(item.score)}</strong></li>
    `,
            )
            .join("")}</ul>`
        : '<p class="chart-empty">No examination scores saved for this student in the selected term/year.</p>'
    }`;
  dialog.showModal();
}

function updateDashboardFilterOptions(data) {
  const termSelect = document.getElementById("filter-term");
  const yearSelect = document.getElementById("filter-year");
  const levelSelect = document.getElementById("filter-level");
  const selectedLevel = levelSelect.value;
  const classOptions = selectedLevel
    ? DASHBOARD_CLASSES[selectedLevel]
    : [...DASHBOARD_CLASSES.Basic, ...DASHBOARD_CLASSES.JHS];
  const classSelects = [
    document.getElementById("filter-grade"),
    document.getElementById("student-grade-filter"),
  ];
  const selectedTerm = termSelect.value;
  const selectedYear = yearSelect.value;
  const selectedClass = classSelects[0].value;

  termSelect.innerHTML = `<option value="">All terms</option>${data.terms
    .map(
      (term) =>
        `<option value="${dashboardEscape(term)}">${dashboardEscape(term)}</option>`,
    )
    .join("")}`;
  yearSelect.innerHTML = `<option value="">All years</option>${data.years
    .map(
      (year) =>
        `<option value="${dashboardEscape(year)}">${dashboardEscape(year)}</option>`,
    )
    .join("")}`;
  classSelects.forEach((select) => {
    select.innerHTML = `<option value="">All classes</option>${classOptions
      .map(
        (className) =>
          `<option value="${dashboardEscape(className)}">${dashboardEscape(className)}</option>`,
      )
      .join("")}`;
    select.value = classOptions.includes(selectedClass) ? selectedClass : "";
  });
  termSelect.value = data.terms.includes(selectedTerm) ? selectedTerm : "";
  yearSelect.value = data.years.includes(selectedYear) ? selectedYear : "";
}

function setupDashboardActions() {
  const menuButton = document.getElementById("mobile-menu-toggle");
  const navigation = document.getElementById("dashboard-navigation");
  menuButton.addEventListener("click", () => {
    const expanded = menuButton.getAttribute("aria-expanded") === "true";
    menuButton.setAttribute("aria-expanded", String(!expanded));
    navigation.classList.toggle("navigation-open", !expanded);
  });
  navigation.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      navigation.classList.remove("navigation-open");
      menuButton.setAttribute("aria-expanded", "false");
    }
  });
  document.querySelectorAll("[data-dashboard-popover]").forEach((button) => {
    button.addEventListener("click", () => {
      const panel = document.getElementById(button.dataset.dashboardPopover);
      const opening = panel.hidden;
      document.querySelectorAll(".dashboard-popover").forEach((item) => {
        item.hidden = true;
      });
      document
        .querySelectorAll("[data-dashboard-popover]")
        .forEach((item) => item.setAttribute("aria-expanded", "false"));
      panel.hidden = !opening;
      button.setAttribute("aria-expanded", String(opening));
    });
  });
  document.addEventListener("click", (event) => {
    if (event.target.closest(".dashboard-action-wrap")) return;
    document.querySelectorAll(".dashboard-popover").forEach((panel) => {
      panel.hidden = true;
    });
    document
      .querySelectorAll("[data-dashboard-popover]")
      .forEach((button) => button.setAttribute("aria-expanded", "false"));
  });
  document
    .getElementById("show-more-students")
    .addEventListener("click", (event) => {
      const expanded =
        event.currentTarget.getAttribute("aria-expanded") === "true";
      renderStudentCards(getFilteredStudents(), !expanded);
    });
  document
    .getElementById("student-grade-filter")
    .addEventListener("change", (event) => {
      const className = event.target.value;
      document.getElementById("filter-grade").value = className;
      if (className)
        document.getElementById("filter-level").value = dashboardStudentLevel({
          className,
        });
      renderAnalyticsDashboard();
    });
  document.getElementById("student-grid").addEventListener("click", (event) => {
    const card = event.target.closest("[data-student-id]");
    if (card)
      renderStudentDetails(
        getFilteredStudents().find(
          (student) => student.id === card.dataset.studentId,
        ),
      );
  });
  document
    .getElementById("performer-list")
    .addEventListener("click", (event) => {
      const card = event.target.closest("[data-student-id]");
      if (card)
        renderStudentDetails(
          getFilteredStudents().find(
            (student) => student.id === card.dataset.studentId,
          ),
        );
    });
  document
    .getElementById("close-student-dialog")
    .addEventListener("click", () => {
      document.getElementById("student-details-dialog").close();
    });
  document
    .getElementById("student-details-dialog")
    .addEventListener("click", (event) => {
      if (event.target === event.currentTarget) event.currentTarget.close();
    });
}

function renderAnalyticsDashboard() {
  const data = loadDashboardData();
  updateDashboardFilterOptions(data);
  const students = getFilteredStudents(data);
  const studentsWithAttendance = students.filter(
    (student) => student.attendanceDays !== null,
  );
  const attendanceAverage = average(
    studentsWithAttendance.map((student) => student.attendanceDays),
  );
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  document.getElementById("dashboard-greeting").textContent =
    `${greeting}, ${data.teacherName || "Principal Carter"}`;
  document.getElementById("kpi-student-total").textContent =
    students.length.toLocaleString();
  document.getElementById("kpi-attendance").textContent =
    attendanceAverage === null ? "—" : `${attendanceAverage.toFixed(1)} days`;
  const examAverage = average(
    students
      .map((student) => student.examAverage)
      .filter((value) => value !== null),
  );
  document.getElementById("kpi-exam-average").textContent =
    percentage(examAverage);
  document.getElementById("dashboard-scope-label").textContent = students.length
    ? `${students.length} registered ${students.length === 1 ? "student" : "students"} match the current filters`
    : data.students.length
      ? "No students match these filters"
      : "No students in the register yet";
  renderPopulationChart(students);
  renderPerformanceChart(students);
  renderPerformers(students);
  renderSubjectAverages(students);
  renderStudentCards(students);
  const lastUpdated = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date());
  document.getElementById("dashboard-updated").textContent =
    `Loaded ${data.students.length} students, ${data.records.length} scores, ${data.attendance.length} attendance entries, and ${data.subjects.length} subjects from Supabase · Refreshed ${lastUpdated}`;
}

document.addEventListener("DOMContentLoaded", () => {
  if (
    document.body.dataset.page !== "overview" ||
    !document.querySelector(".analytics-dashboard")
  )
    return;
  setupDashboardActions();
  window.addEventListener("classmark:data-updated", refreshDashboardData);
  [
    "filter-year",
    "filter-level",
    "filter-grade",
    "filter-term",
    "filter-gender",
  ].forEach((id) => {
    document.getElementById(id).addEventListener("change", () => {
      if (id === "filter-grade") {
        const className = document.getElementById("filter-grade").value;
        if (className)
          document.getElementById("filter-level").value = dashboardStudentLevel(
            { className },
          );
        document.getElementById("student-grade-filter").value = className;
      }
      renderAnalyticsDashboard();
    });
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) refreshDashboardData();
  });
  refreshDashboardData();
});
