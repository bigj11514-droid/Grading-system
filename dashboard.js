const DEMO_STUDENT_NAMES = [
  "Amara Mensah", "Kojo Owusu", "Nana Boateng", "Efua Asante", "Kofi Addo",
  "Abena Osei", "Yaw Agyeman", "Akua Frimpong", "Kwame Arthur", "Ama Sarpong",
  "Esi Appiah", "Kwaku Mensah", "Adwoa Acheampong", "Joseph Quaye", "Akosua Darko",
  "Daniel Owusu", "Mabel Tetteh", "Kwadwo Badu", "Priscilla Aidoo", "Michael Annan",
  "Abigail Koomson", "Emmanuel Baah", "Nhyira Asare", "Samuel Antwi", "Maame Serwaa",
  "Isaac Nkrumah", "Dela Adjei", "Rita Boakye", "Nana Yeboah", "Esther Kusi"
];

const DEMO_SUBJECTS = [
  "Mathematics", "English Language", "Science", "Computing", "Social Studies", "RME"
];
const GRADE_COLORS = ["#7058d8", "#4692ed", "#25b8c5", "#42b88a", "#f0b547"];
const PERFORMANCE_COLORS = ["#42b88a", "#f0b547", "#ee7182"];

const DEMO_STUDENTS = DEMO_STUDENT_NAMES.map((name, index) => {
  const startingAverage = 59 + (index * 13 % 39);
  const scores = DEMO_SUBJECTS.map((subject, subjectIndex) => ({
    subject,
    score: Math.max(35, Math.min(100, startingAverage + ((index * 11 + subjectIndex * 9) % 23 - 11)))
  }));
  const examAverage = average(scores.map(item => item.score));
  const attendance = 78 + (index * 7 % 23);
  const previousExamAverage = Math.max(0, Math.min(100, examAverage - ((index * 3) % 17 - 4)));
  const previousAttendance = Math.max(0, Math.min(100, attendance - ((index * 5) % 13 - 2)));
  return {
    id: `demo-${index + 1}`,
    name,
    grade: index % 5 + 1,
    gender: Math.floor(index / 5) % 2 === 0 ? "Female" : "Male",
    academicYear: ["2024/2025", "2025/2026"][index % 2],
    term: `Term ${Math.floor(index / 2) % 3 + 1}`,
    attendance,
    previousAttendance,
    examAverage,
    previousExamAverage,
    scores
  };
});

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function percentage(value) {
  return `${Math.round(value)}%`;
}

function studentInitials(name) {
  return name.split(/\s+/).slice(0, 2).map(part => part[0]).join("");
}

function renderStudentAvatar(student, large = false) {
  const colors = student.gender === "Female"
    ? ["#f3e9ff", "#704dc0"]
    : ["#e5f1ff", "#3973bd"];
  return `<span class="student-avatar${large ? " student-avatar-large" : ""}" style="--avatar-bg:${colors[0]};--avatar-ink:${colors[1]}" aria-hidden="true">${studentInitials(student.name)}</span>`;
}

function renderPopulationChart(students) {
  const counts = Array.from({ length: 5 }, (_, grade) =>
    students.filter(student => student.grade === grade + 1).length
  );
  const total = students.length;
  const circumference = 276.46;
  let offset = 0;
  const rings = total ? counts.map((count, index) => {
    const length = circumference * count / total;
    const circle = `<circle cx="60" cy="60" r="44" fill="none" stroke="${GRADE_COLORS[index]}" stroke-width="15" stroke-dasharray="${length} ${circumference - length}" stroke-dashoffset="${-offset}" transform="rotate(-90 60 60)"/>`;
    offset += length;
    return circle;
  }).join("") : `<circle cx="60" cy="60" r="44" fill="none" stroke="#e9eaf2" stroke-width="15"/>`;

  document.getElementById("population-chart").innerHTML = `
    <div class="population-visual">
      <svg class="population-donut" viewBox="0 0 120 120" role="img" aria-label="Student distribution across grades">
        ${rings}
        <text x="60" y="57" text-anchor="middle" class="donut-total">${total}</text>
        <text x="60" y="72" text-anchor="middle" class="donut-caption">students</text>
      </svg>
    </div>
    <ul class="population-legend">${counts.map((count, index) => `
      <li><span class="legend-grade"><i style="--legend-color:${GRADE_COLORS[index]}"></i>Grade ${index + 1}</span>
        <strong>${count}</strong><span class="legend-percent">${total ? percentage(count / total * 100) : "0%"}</span></li>
    `).join("")}</ul>`;
}

function renderPerformanceChart(students) {
  const chart = document.getElementById("performance-chart");
  if (!students.length) {
    chart.innerHTML = '<div class="chart-empty">No students match these filters. Try changing a filter.</div>';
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
    { name: "Pass", color: PERFORMANCE_COLORS[0], matches: score => score >= 70 },
    { name: "Average", color: PERFORMANCE_COLORS[1], matches: score => score >= 50 && score < 70 },
    { name: "Fail", color: PERFORMANCE_COLORS[2], matches: score => score < 50 }
  ];
  const barsPerSubject = DEMO_SUBJECTS.map(subject => {
    const scores = students.flatMap(student =>
      student.scores.filter(item => item.subject === subject).map(item => item.score)
    );
    return categories.map(category => ({
      ...category,
      value: scores.filter(category.matches).length / scores.length * 100
    }));
  });
  const groupWidth = plotWidth / DEMO_SUBJECTS.length;
  const barWidth = 18;
  const gap = 5;
  const bars = barsPerSubject.map((values, subjectIndex) => values.map((bar, categoryIndex) => {
    const x = left + subjectIndex * groupWidth + (groupWidth - (barWidth * 3 + gap * 2)) / 2 + categoryIndex * (barWidth + gap);
    const barHeight = plotHeight * bar.value / 100;
    const y = top + plotHeight - barHeight;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth}" height="${barHeight.toFixed(1)}" rx="4" fill="${bar.color}"><title>${DEMO_SUBJECTS[subjectIndex]} · ${bar.name}: ${Math.round(bar.value)}%</title></rect><text x="${(x + barWidth / 2).toFixed(1)}" y="${Math.max(top + 10, y - 4).toFixed(1)}" text-anchor="middle" class="chart-value">${Math.round(bar.value)}%</text>`;
  }).join("")).join("");
  const grid = [0, 25, 50, 75, 100].map(value => {
    const y = top + plotHeight - plotHeight * value / 100;
    return `<line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}" class="${value === 0 ? "chart-axis" : "chart-gridline"}"/><text x="${left - 10}" y="${y + 4}" text-anchor="end" class="chart-tick">${value}%</text>`;
  }).join("");
  const labels = DEMO_SUBJECTS.map((subject, index) => {
    const x = left + groupWidth * (index + .5);
    const words = subject === "English Language" ? ["English", "Language"] : [subject];
    return `<text x="${x}" y="${height - 24}" text-anchor="middle" class="chart-label">${words.map((word, wordIndex) => `<tspan x="${x}" dy="${wordIndex ? 13 : 0}">${word}</tspan>`).join("")}</text>`;
  }).join("");

  chart.innerHTML = `<svg class="performance-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Exam performance by subject: pass, average, and fail percentages">${grid}${bars}${labels}</svg>`;
}

function renderPerformers(students) {
  const bestExam = [...students].sort((a, b) => b.examAverage - a.examAverage)[0];
  const bestAttendance = [...students].sort((a, b) => b.attendance - a.attendance)[0];
  const mostImprovedExam = [...students].sort((a, b) =>
    (b.examAverage - b.previousExamAverage) - (a.examAverage - a.previousExamAverage)
  )[0];
  const mostImprovedAttendance = [...students].sort((a, b) =>
    (b.attendance - b.previousAttendance) - (a.attendance - a.previousAttendance)
  )[0];
  const performers = [
    { label: "Top examination average", student: bestExam, value: student => percentage(student.examAverage), color: "performer-purple" },
    { label: "Best attendance", student: bestAttendance, value: student => percentage(student.attendance), color: "performer-blue" },
    { label: "Most improved exam results", student: mostImprovedExam, value: student => `+${Math.round(student.examAverage - student.previousExamAverage)} pts`, color: "performer-green" },
    { label: "Most improved attendance", student: mostImprovedAttendance, value: student => `+${Math.round(student.attendance - student.previousAttendance)} pts`, color: "performer-amber" }
  ];
  const target = document.getElementById("performer-list");
  target.innerHTML = performers.map(item => item.student ? `
    <article class="performer-card ${item.color}">
      <div class="performer-card-heading"><span>${item.label}</span><span class="performer-mark" aria-hidden="true">✦</span></div>
      <button class="performer-student" type="button" data-student-id="${item.student.id}">
        ${renderStudentAvatar(item.student, true)}
        <span class="performer-name"><strong>${item.student.name}</strong><small>Grade ${item.student.grade}</small></span>
        <strong class="performer-value">${item.value(item.student)}</strong>
      </button>
    </article>
  ` : `<article class="performer-card ${item.color} performer-empty"><span>${item.label}</span><p>No student matches the selected filters.</p></article>`).join("");
}

function renderSubjectAverages(students) {
  const target = document.getElementById("subject-averages");
  target.innerHTML = DEMO_SUBJECTS.slice(0, 3).map((subject, index) => {
    const scores = students.flatMap(student => student.scores
      .filter(item => item.subject === subject).map(item => item.score));
    const score = average(scores);
    const color = [GRADE_COLORS[0], GRADE_COLORS[1], GRADE_COLORS[2]][index];
    return `<div class="subject-score">
      <div class="subject-ring" style="--ring-value:${score * 3.6}deg;--ring-color:${color}" role="img" aria-label="${students.length ? `${subject} average ${percentage(score)}` : `${subject}: no results`}">
        <span>${students.length ? percentage(score) : "—"}</span>
      </div>
      <strong>${subject}</strong><small>${students.length ? "Class average" : "No results"}</small>
    </div>`;
  }).join("");
}

function renderStudentCards(students, expanded = false) {
  const grade = document.getElementById("student-grade-filter").value;
  const visible = students.filter(student => !grade || String(student.grade) === grade);
  const shown = expanded ? visible : visible.slice(0, 6);
  const target = document.getElementById("student-grid");
  target.innerHTML = shown.length ? shown.map(student => `
    <button class="student-card" type="button" data-student-id="${student.id}">
      <div class="student-card-top">${renderStudentAvatar(student)}
        <span class="student-grade-tag">Grade ${student.grade}</span>
      </div>
      <strong class="student-card-name">${student.name}</strong>
      <span class="student-card-class">Student · ${student.gender}</span>
      <span class="student-card-divider"></span>
      <span class="student-metrics">
        <span><small>Exam average</small><strong>${percentage(student.examAverage)}</strong></span>
        <span><small>Attendance</small><strong>${percentage(student.attendance)}</strong></span>
      </span>
    </button>
  `).join("") : '<p class="chart-empty student-empty">No students match this grade and dashboard filter.</p>';
  document.getElementById("student-count-label").textContent =
    `${visible.length} ${visible.length === 1 ? "student" : "students"}${grade ? ` · Grade ${grade}` : ""}`;
  const moreButton = document.getElementById("show-more-students");
  moreButton.hidden = visible.length <= 6;
  moreButton.textContent = expanded ? "Show fewer" : `Show all ${visible.length}`;
  moreButton.setAttribute("aria-expanded", String(expanded));
}

function renderStudentDetails(student) {
  const dialog = document.getElementById("student-details-dialog");
  document.getElementById("student-details-content").innerHTML = `
    <div class="student-detail-heading">${renderStudentAvatar(student, true)}
      <div><p class="eyebrow">STUDENT PROFILE · DEMO DATA</p><h2>${student.name}</h2><p>Grade ${student.grade} · ${student.gender}</p></div>
    </div>
    <div class="student-detail-stats">
      <div><small>Examination average</small><strong>${percentage(student.examAverage)}</strong></div>
      <div><small>Attendance</small><strong>${percentage(student.attendance)}</strong></div>
      <div><small>Academic year</small><strong>${student.academicYear}</strong></div>
      <div><small>Term</small><strong>${student.term}</strong></div>
    </div>
    <h3>Subject results</h3>
    <ul class="student-subject-results">${student.scores.map(item => `
      <li><span>${item.subject}</span><strong>${percentage(item.score)}</strong></li>
    `).join("")}</ul>`;
  dialog.showModal();
}

function setupDashboardActions() {
  const menuButton = document.getElementById("mobile-menu-toggle");
  const navigation = document.getElementById("dashboard-navigation");
  menuButton.addEventListener("click", () => {
    const expanded = menuButton.getAttribute("aria-expanded") === "true";
    menuButton.setAttribute("aria-expanded", String(!expanded));
    navigation.classList.toggle("navigation-open", !expanded);
  });
  navigation.addEventListener("click", event => {
    if (event.target.closest("a")) {
      navigation.classList.remove("navigation-open");
      menuButton.setAttribute("aria-expanded", "false");
    }
  });

  document.querySelectorAll("[data-dashboard-popover]").forEach(button => {
    button.addEventListener("click", () => {
      const panel = document.getElementById(button.dataset.dashboardPopover);
      const opening = panel.hidden;
      document.querySelectorAll(".dashboard-popover").forEach(item => { item.hidden = true; });
      document.querySelectorAll("[data-dashboard-popover]").forEach(item => item.setAttribute("aria-expanded", "false"));
      panel.hidden = !opening;
      button.setAttribute("aria-expanded", String(opening));
    });
  });
  document.addEventListener("click", event => {
    if (event.target.closest(".dashboard-action-wrap")) return;
    document.querySelectorAll(".dashboard-popover").forEach(panel => { panel.hidden = true; });
    document.querySelectorAll("[data-dashboard-popover]").forEach(button => button.setAttribute("aria-expanded", "false"));
  });

  document.getElementById("show-more-students").addEventListener("click", event => {
    const expanded = event.currentTarget.getAttribute("aria-expanded") === "true";
    renderStudentCards(getFilteredStudents(), !expanded);
  });
  document.getElementById("student-grade-filter").addEventListener("change", () => {
    renderStudentCards(getFilteredStudents());
  });
  document.getElementById("student-grid").addEventListener("click", event => {
    const card = event.target.closest("[data-student-id]");
    if (card) renderStudentDetails(DEMO_STUDENTS.find(student => student.id === card.dataset.studentId));
  });
  document.getElementById("performer-list").addEventListener("click", event => {
    const card = event.target.closest("[data-student-id]");
    if (card) renderStudentDetails(DEMO_STUDENTS.find(student => student.id === card.dataset.studentId));
  });
  document.getElementById("close-student-dialog").addEventListener("click", () => {
    document.getElementById("student-details-dialog").close();
  });
  document.getElementById("student-details-dialog").addEventListener("click", event => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  });
}

function getFilteredStudents() {
  const year = document.getElementById("filter-year").value;
  const grade = document.getElementById("filter-grade").value;
  const term = document.getElementById("filter-term").value;
  const gender = document.getElementById("filter-gender").value;
  return DEMO_STUDENTS.filter(student =>
    (!year || student.academicYear === year) &&
    (!grade || String(student.grade) === grade) &&
    (!term || student.term === term) &&
    (!gender || student.gender === gender)
  );
}

function renderAnalyticsDashboard() {
  const students = getFilteredStudents();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  document.getElementById("dashboard-greeting").textContent = `${greeting}, Principal Carter`;
  document.getElementById("kpi-student-total").textContent = students.length.toLocaleString();
  document.getElementById("kpi-attendance").textContent = students.length ? percentage(average(students.map(student => student.attendance))) : "—";
  document.getElementById("kpi-exam-average").textContent = students.length ? percentage(average(students.map(student => student.examAverage))) : "—";
  document.getElementById("dashboard-scope-label").textContent = students.length
    ? `${students.length} ${students.length === 1 ? "student" : "students"} in current view`
    : "No students match current filters";
  renderPopulationChart(students);
  renderPerformanceChart(students);
  renderPerformers(students);
  renderSubjectAverages(students);
  renderStudentCards(students);
  document.getElementById("dashboard-updated").textContent = `Demo data · Updated ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date())}`;
}

document.addEventListener("DOMContentLoaded", () => {
  if (document.body.dataset.page !== "overview" || !document.querySelector(".analytics-dashboard")) return;
  setupDashboardActions();
  ["filter-year", "filter-grade", "filter-term", "filter-gender"].forEach(id => {
    document.getElementById(id).addEventListener("change", renderAnalyticsDashboard);
  });
  renderAnalyticsDashboard();
});
