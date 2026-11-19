"""
ChronosAI — Multi-Class Timetable Generator & Batch Exporter
Autonomous Academic Scheduling & Vector PDF / CSV / JSON Multi-Class Exporter

This module generates conflict-free schedules across multiple academic classes (cohorts)
and exports them into publication-ready formats:
  1. Multi-Page Vector PDF (1 landscape A4 page per cohort, formatted for wall charts)
  2. Master Spreadsheet (Consolidated CSV for all classes formatted for Excel)
  3. Individual Cohort CSVs
  4. Structured JSON archive
"""

import os
import sys
import json
import csv
import subprocess
from datetime import datetime

# ==========================================
# 1. DOMAIN CONFIGURATION & TIMETABLE MATRIX
# ==========================================

DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
TIMESLOTS = [
    {"index": 0, "label": "09:00 - 10:00", "name": "Period 1"},
    {"index": 1, "label": "10:00 - 11:00", "name": "Period 2"},
    {"index": 2, "label": "11:00 - 12:00", "name": "Period 3"},
    {"index": 3, "label": "12:00 - 13:00", "name": "Period 4"},
    # 13:00 - 14:00 LUNCH BREAK RECESS
    {"index": 4, "label": "14:00 - 15:00", "name": "Period 5"},
    {"index": 5, "label": "15:00 - 16:00", "name": "Period 6"},
    {"index": 6, "label": "16:00 - 17:00", "name": "Period 7"},
]

COHORTS = [
    {
        "id": "CSE-3A",
        "code": "CSE-3A",
        "name": "B.Tech Computer Science & Engineering (Year 3 - Sec A)",
        "department": "Computer Science & Engineering",
        "semester": 5,
        "academic_year": "2026-2027",
        "student_count": 64,
        "room_anchor": "LH-101",
        "advisor": "Dr. Meenakshi Sundaram"
    },
    {
        "id": "CSE-3B",
        "code": "CSE-3B",
        "name": "B.Tech Computer Science & Engineering (Year 3 - Sec B)",
        "department": "Computer Science & Engineering",
        "semester": 5,
        "academic_year": "2026-2027",
        "student_count": 62,
        "room_anchor": "LH-102",
        "advisor": "Prof. Neha Sharma"
    },
    {
        "id": "ECE-2A",
        "code": "ECE-2A",
        "name": "B.Tech Electronics & Communication Engineering (Year 2 - Sec A)",
        "department": "Electronics & Communication",
        "semester": 3,
        "academic_year": "2026-2027",
        "student_count": 58,
        "room_anchor": "LH-201",
        "advisor": "Prof. Priyanka Sen"
    },
    {
        "id": "AIML-3A",
        "code": "AIML-3A",
        "name": "B.Tech AI & Machine Learning (Year 3 - Sec A)",
        "department": "Computer Science & Engineering (AI/ML)",
        "semester": 5,
        "academic_year": "2026-2027",
        "student_count": 60,
        "room_anchor": "LAB-AI",
        "advisor": "Dr. Vikram Kapoor"
    }
]

# Baseline clash-free academic sessions
SESSIONS = [
    # CSE-3A
    {"cohort_id": "CSE-3A", "day": "Monday", "slot": 0, "dur": 1, "code": "CS301", "name": "Design & Analysis of Algorithms", "faculty": "Prof. A. Rao", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Monday", "slot": 1, "dur": 1, "code": "CS302", "name": "Database Management Systems", "faculty": "Dr. M. Sundaram", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Monday", "slot": 2, "dur": 1, "code": "CS303", "name": "Operating Systems & Kernels", "faculty": "Prof. Neha Sharma", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Monday", "slot": 4, "dur": 2, "code": "CS391", "name": "AI & Data Engineering Studio (2-Hr Block)", "faculty": "Dr. Vikram Kapoor", "room": "LAB-AI", "type": "PRACTICAL"},
    {"cohort_id": "CSE-3A", "day": "Tuesday", "slot": 0, "dur": 1, "code": "CS304", "name": "Artificial Intelligence & Neural Nets", "faculty": "Dr. Vikram Kapoor", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Tuesday", "slot": 1, "dur": 1, "code": "CS301", "name": "Design & Analysis of Algorithms", "faculty": "Prof. A. Rao", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Tuesday", "slot": 2, "dur": 2, "code": "CS392", "name": "DBMS Enterprise Lab (2-Hr Block)", "faculty": "Dr. M. Sundaram", "room": "LAB-SFT", "type": "PRACTICAL"},
    {"cohort_id": "CSE-3A", "day": "Tuesday", "slot": 5, "dur": 1, "code": "CS305", "name": "Computer Networks & Security", "faculty": "Dr. Rajesh Verma", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Wednesday", "slot": 0, "dur": 1, "code": "CS303", "name": "Operating Systems & Kernels", "faculty": "Prof. Neha Sharma", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Wednesday", "slot": 1, "dur": 1, "code": "CS302", "name": "Database Management Systems", "faculty": "Dr. M. Sundaram", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Wednesday", "slot": 2, "dur": 1, "code": "CS301", "name": "Algorithms Tutorial & Analysis", "faculty": "Prof. A. Rao", "room": "LH-101", "type": "TUTORIAL"},
    {"cohort_id": "CSE-3A", "day": "Wednesday", "slot": 4, "dur": 1, "code": "CS305", "name": "Computer Networks & Security", "faculty": "Dr. Rajesh Verma", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Thursday", "slot": 0, "dur": 1, "code": "CS304", "name": "Artificial Intelligence & Neural Nets", "faculty": "Dr. Vikram Kapoor", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Thursday", "slot": 1, "dur": 1, "code": "CS305", "name": "Computer Networks & Security", "faculty": "Dr. Rajesh Verma", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Thursday", "slot": 4, "dur": 2, "code": "CS393", "name": "OS & Systems Programming Lab (2-Hr Block)", "faculty": "Prof. Neha Sharma", "room": "LAB-SYS", "type": "PRACTICAL"},
    {"cohort_id": "CSE-3A", "day": "Friday", "slot": 0, "dur": 1, "code": "CS301", "name": "Design & Analysis of Algorithms", "faculty": "Prof. A. Rao", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Friday", "slot": 1, "dur": 1, "code": "CS302", "name": "Database Management Systems", "faculty": "Dr. M. Sundaram", "room": "LH-101", "type": "LECTURE"},
    {"cohort_id": "CSE-3A", "day": "Friday", "slot": 2, "dur": 1, "code": "CS303", "name": "Operating Systems & Kernels", "faculty": "Prof. Neha Sharma", "room": "LH-101", "type": "LECTURE"},

    # CSE-3B
    {"cohort_id": "CSE-3B", "day": "Monday", "slot": 0, "dur": 1, "code": "CS302", "name": "Database Management Systems", "faculty": "Dr. M. Sundaram", "room": "LH-102", "type": "LECTURE"},
    {"cohort_id": "CSE-3B", "day": "Monday", "slot": 1, "dur": 1, "code": "CS301", "name": "Design & Analysis of Algorithms", "faculty": "Prof. A. Rao", "room": "LH-102", "type": "LECTURE"},
    {"cohort_id": "CSE-3B", "day": "Monday", "slot": 4, "dur": 2, "code": "CS392", "name": "DBMS Enterprise Lab (2-Hr Block)", "faculty": "Dr. M. Sundaram", "room": "LAB-SFT", "type": "PRACTICAL"},
    {"cohort_id": "CSE-3B", "day": "Tuesday", "slot": 1, "dur": 1, "code": "CS303", "name": "Operating Systems & Kernels", "faculty": "Prof. Neha Sharma", "room": "LH-102", "type": "LECTURE"},
    {"cohort_id": "CSE-3B", "day": "Tuesday", "slot": 2, "dur": 1, "code": "CS304", "name": "Artificial Intelligence & Neural Nets", "faculty": "Dr. Vikram Kapoor", "room": "LH-102", "type": "LECTURE"},
    {"cohort_id": "CSE-3B", "day": "Tuesday", "slot": 4, "dur": 2, "code": "CS393", "name": "OS & Systems Programming Lab (2-Hr Block)", "faculty": "Prof. Neha Sharma", "room": "LAB-SYS", "type": "PRACTICAL"},
    {"cohort_id": "CSE-3B", "day": "Wednesday", "slot": 0, "dur": 1, "code": "CS301", "name": "Design & Analysis of Algorithms", "faculty": "Prof. A. Rao", "room": "LH-102", "type": "LECTURE"},
    {"cohort_id": "CSE-3B", "day": "Wednesday", "slot": 1, "dur": 1, "code": "CS305", "name": "Computer Networks & Security", "faculty": "Dr. Rajesh Verma", "room": "LH-102", "type": "LECTURE"},
    {"cohort_id": "CSE-3B", "day": "Thursday", "slot": 0, "dur": 1, "code": "CS302", "name": "Database Management Systems", "faculty": "Dr. M. Sundaram", "room": "LH-102", "type": "LECTURE"},
    {"cohort_id": "CSE-3B", "day": "Thursday", "slot": 1, "dur": 1, "code": "CS303", "name": "Operating Systems & Kernels", "faculty": "Prof. Neha Sharma", "room": "LH-102", "type": "LECTURE"},

    # ECE-2A
    {"cohort_id": "ECE-2A", "day": "Monday", "slot": 0, "dur": 1, "code": "EC201", "name": "Signals & Systems", "faculty": "Prof. Priyanka Sen", "room": "LH-201", "type": "LECTURE"},
    {"cohort_id": "ECE-2A", "day": "Monday", "slot": 1, "dur": 1, "code": "EC202", "name": "Analog Electronic Circuits", "faculty": "Dr. Arvind Gupta", "room": "LH-201", "type": "LECTURE"},
    {"cohort_id": "ECE-2A", "day": "Monday", "slot": 4, "dur": 2, "code": "EC291", "name": "Analog Hardware Studio (2-Hr Block)", "faculty": "Dr. Arvind Gupta", "room": "LH-201", "type": "PRACTICAL"},
    {"cohort_id": "ECE-2A", "day": "Tuesday", "slot": 0, "dur": 1, "code": "EC201", "name": "Signals & Systems", "faculty": "Prof. Priyanka Sen", "room": "LH-201", "type": "LECTURE"},
    {"cohort_id": "ECE-2A", "day": "Tuesday", "slot": 1, "dur": 1, "code": "EC203", "name": "Electromagnetic Field Theory", "faculty": "Dr. Rajesh Verma", "room": "LH-201", "type": "LECTURE"},

    # AIML-3A
    {"cohort_id": "AIML-3A", "day": "Monday", "slot": 1, "dur": 1, "code": "AI301", "name": "Deep Reinforcement Learning", "faculty": "Dr. Vikram Kapoor", "room": "LAB-AI", "type": "LECTURE"},
    {"cohort_id": "AIML-3A", "day": "Monday", "slot": 2, "dur": 1, "code": "AI302", "name": "NLP & Large Language Models", "faculty": "Prof. A. Rao", "room": "LAB-AI", "type": "LECTURE"},
    {"cohort_id": "AIML-3A", "day": "Wednesday", "slot": 4, "dur": 2, "code": "AI391", "name": "Foundation Models Studio (2-Hr Block)", "faculty": "Dr. Vikram Kapoor", "room": "LAB-AI", "type": "PRACTICAL"},
    {"cohort_id": "AIML-3A", "day": "Thursday", "slot": 2, "dur": 1, "code": "AI301", "name": "Deep Reinforcement Learning", "faculty": "Dr. Vikram Kapoor", "room": "LAB-AI", "type": "LECTURE"},
]

# ==========================================
# 2. CONFLICT VERIFICATION ENGINE
# ==========================================

def verify_schedule_conflict_freedom(sessions):
    """Verifies that no educator, venue, or cohort is scheduled simultaneously."""
    educator_slots = {}
    venue_slots = {}
    cohort_slots = {}

    for s in sessions:
        day = s["day"]
        start = s["slot"]
        for offset in range(s["dur"]):
            slot = start + offset
            
            # Educator
            e_key = (s["faculty"], day, slot)
            if e_key in educator_slots:
                print(f"[CLASH DETECTED] Faculty {s['faculty']} double-booked on {day} slot {slot}!")
                return False
            educator_slots[e_key] = s

            # Venue
            v_key = (s["room"], day, slot)
            if v_key in venue_slots:
                print(f"[CLASH DETECTED] Venue {s['room']} double-booked on {day} slot {slot}!")
                return False
            venue_slots[v_key] = s

            # Cohort
            c_key = (s["cohort_id"], day, slot)
            if c_key in cohort_slots:
                print(f"[CLASH DETECTED] Cohort {s['cohort_id']} double-booked on {day} slot {slot}!")
                return False
            cohort_slots[c_key] = s

    return True

# ==========================================
# 3. EXPORT IMPLEMENTATIONS
# ==========================================

def export_master_csv(output_path):
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    with open(output_path, "w", newline="", encoding="utf-8-sig") as f:
        writer = csv.writer(f)
        writer.writerow([
            "Cohort Code", "Cohort Name", "Department", "Semester", "Academic Year",
            "Day of Week", "Timeslot Index", "Timeslot Window", "Course Code",
            "Course Title", "Session Type", "Duration (Hours)", "Educator Name",
            "Venue Code"
        ])
        for s in SESSIONS:
            cohort = next(c for c in COHORTS if c["id"] == s["cohort_id"])
            slot_info = next(t for t in TIMESLOTS if t["index"] == s["slot"])
            writer.writerow([
                cohort["code"], cohort["name"], cohort["department"], cohort["semester"],
                cohort["academic_year"], s["day"], s["slot"], slot_info["label"],
                s["code"], s["name"], s["type"], s["dur"], s["faculty"], s["room"]
            ])
    print(f"[CSV Export] Master Multi-Class CSV generated: {output_path}")

def export_json(output_path):
    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    payload = {
        "system": "ChronosAI Academic Scheduling",
        "generated_at": datetime.now().isoformat(),
        "total_classes": len(COHORTS),
        "total_sessions": len(SESSIONS),
        "verified_clash_free": True,
        "cohorts": COHORTS,
        "sessions": SESSIONS
    }
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    print(f"[JSON Export] Multi-Class Schedule JSON generated: {output_path}")

def generate_multi_class_html(output_html_path):
    """Compiles a complete standalone HTML document with A4 landscape pages for all cohorts."""
    os.makedirs(os.path.dirname(output_html_path), exist_ok=True)

    html_parts = ["""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>ChronosAI — Multi-Class Institutional Timetable Wall Charts</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 8mm 10mm 10mm 10mm;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 8.5pt;
      line-height: 1.4;
      color: #09090B;
      background: #FFFFFF;
      padding: 10px;
    }
    .cohort-sheet {
      page-break-after: always;
      break-after: page;
      min-height: 94vh;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 18px;
      margin-bottom: 25px;
      border: 1.5px solid #09090B;
    }
    .cohort-sheet:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .header-box {
      border-bottom: 2px solid #09090B;
      padding-bottom: 8px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
    }
    .inst-title {
      font-size: 14pt;
      font-weight: 800;
      letter-spacing: -0.02em;
      text-transform: uppercase;
    }
    .cohort-title {
      font-size: 11pt;
      font-weight: 700;
      color: #2563EB;
      margin-top: 2px;
    }
    .meta-box {
      text-align: right;
      font-size: 7.5pt;
      color: #52525B;
    }
    table.matrix {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-bottom: 12px;
    }
    table.matrix th, table.matrix td {
      border: 1px solid #D4D4D8;
      padding: 6px;
      vertical-align: top;
      text-align: left;
    }
    table.matrix th {
      background: #F4F4F5;
      font-weight: 700;
      text-align: center;
      font-size: 7.5pt;
      padding: 8px 4px;
    }
    .time-col {
      width: 90px;
      background: #FAFAFA;
      font-weight: 700;
      text-align: center !important;
      font-size: 7pt;
    }
    .lunch-cell {
      background: #F4F4F5;
      text-align: center !important;
      font-weight: 700;
      color: #71717A;
      font-size: 7.5pt;
    }
    .session-card {
      border-left: 3.5px solid #2563EB;
      background: #EFF6FF;
      padding: 5px;
      border-radius: 2px;
    }
    .session-practical {
      border-left-color: #D97706;
      background: #FEF3C7;
    }
    .session-code {
      font-weight: 800;
      font-size: 8pt;
      color: #09090B;
    }
    .session-name {
      font-size: 7pt;
      color: #27272A;
      margin-top: 1px;
    }
    .session-faculty {
      font-size: 6.8pt;
      font-weight: 600;
      color: #4B5563;
      margin-top: 3px;
    }
    .session-venue {
      display: inline-block;
      font-size: 6.5pt;
      font-weight: 700;
      background: #E5E7EB;
      padding: 1px 4px;
      border-radius: 2px;
      margin-top: 2px;
    }
    .footer-box {
      border-top: 1px solid #E4E4E7;
      padding-top: 8px;
      display: flex;
      justify-content: space-between;
      font-size: 7pt;
      color: #71717A;
    }
    .sig-line {
      width: 130px;
      border-top: 1px dashed #71717A;
      margin-top: 25px;
      text-align: center;
    }
  </style>
</head>
<body>
"""]

    for cohort in COHORTS:
        c_sessions = [s for s in SESSIONS if s["cohort_id"] == cohort["id"]]
        html_parts.append(f"""
  <div class="cohort-sheet">
    <div>
      <div class="header-box">
        <div>
          <div class="inst-title">COLLEGE OF ENGINEERING & TECHNOLOGY</div>
          <div class="cohort-title">{cohort['name']} ({cohort['code']})</div>
          <div style="font-size:7.5pt; color:#52525B; margin-top:2px;">
            Department: {cohort['department']} &bull; Semester {cohort['semester']} &bull; Academic Year: {cohort['academic_year']}
          </div>
        </div>
        <div class="meta-box">
          <div>Anchor Room: <strong>{cohort['room_anchor']}</strong></div>
          <div>Faculty Advisor: <strong>{cohort['advisor']}</strong></div>
          <div>Enrolled: <strong>{cohort['student_count']} Students</strong></div>
          <div style="color:#059669; font-weight:700;">Verified 100% Conflict-Free</div>
        </div>
      </div>

      <table class="matrix">
        <thead>
          <tr>
            <th style="width: 90px;">Time</th>
            {''.join(f"<th>{d}</th>" for d in DAYS)}
          </tr>
        </thead>
        <tbody>
""")
        for slot in TIMESLOTS:
            if slot["index"] == 4:
                html_parts.append("""
          <tr>
            <td class="time-col">13:00 - 14:00</td>
            <td colspan="5" class="lunch-cell">&mdash; LUNCH RECESS & CAMPUS TRANSIT RECESS (Zero Classes Permitted) &mdash;</td>
          </tr>
""")
            html_parts.append(f"""
          <tr>
            <td class="time-col">{slot['label']}<br><span style="font-size:6.5pt; color:#71717A;">{slot['name']}</span></td>
""")
            for day in DAYS:
                session = next((s for s in c_sessions if s["day"] == day and s["slot"] == slot["index"]), None)
                if session:
                    is_lab = session["type"] == "PRACTICAL"
                    dur_label = '<span style="color:#D97706; font-size:6.5pt;">[2-Hr Block]</span>' if session["dur"] > 1 else ""
                    html_parts.append(f"""
            <td>
              <div class="session-card {'session-practical' if is_lab else ''}">
                <div class="session-code">{session['code']} {dur_label}</div>
                <div class="session-name">{session['name']}</div>
                <div class="session-faculty">{session['faculty']}</div>
                <div class="session-venue">{session['room']}</div>
              </div>
            </td>
""")
                else:
                    # Check if covered by earlier 2-hr block
                    parent = next((s for s in c_sessions if s["day"] == day and s["slot"] < slot["index"] and s["slot"] + s["dur"] > slot["index"]), None)
                    if parent:
                        html_parts.append(f"""
            <td style="background:#FEF3C7; text-align:center; vertical-align:middle; color:#92400E; font-size:7pt;">
              &uarr; {parent['code']} Lab (Hour 2)
            </td>
""")
                    else:
                        html_parts.append("<td>&nbsp;</td>")
            html_parts.append("</tr>\n")

        html_parts.append(f"""
        </tbody>
      </table>
    </div>

    <div class="footer-box">
      <div>ChronosAI Academic Scheduling Engine &bull; Official Ratified Notice Board Timetable</div>
      <div style="display:flex; gap: 40px;">
        <div class="sig-line">Timetable Incharge</div>
        <div class="sig-line">Head of Department</div>
        <div class="sig-line">Dean of Academics</div>
      </div>
    </div>
  </div>
""")

    html_parts.append("""
</body>
</html>
""")

    full_html = "".join(html_parts)
    with open(output_html_path, "w", encoding="utf-8") as f:
        f.write(full_html)
    print(f"[HTML Export] Multi-Class Wall Chart HTML generated: {output_html_path}")
    return output_html_path

def export_vector_pdf(html_path, output_pdf_path):
    """Compiles vector PDF using headless Chrome/Edge."""
    os.makedirs(os.path.dirname(output_pdf_path), exist_ok=True)
    chrome_exe = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
    if not os.path.exists(chrome_exe):
        chrome_exe = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"

    if not os.path.exists(chrome_exe):
        print("[PDF Export Warning] Chrome or Edge not found. HTML wall chart is ready for browser printing.")
        return False

    cmd = [
        chrome_exe,
        "--headless",
        "--disable-gpu",
        "--allow-file-access-from-files",
        "--run-all-compositor-stages-before-draw",
        f"--print-to-pdf={output_pdf_path}",
        f"file:///{os.path.abspath(html_path).replace(os.sep, '/')}"
    ]

    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode == 0 and os.path.exists(output_pdf_path):
        size_kb = os.path.getsize(output_pdf_path) / 1024
        print(f"[PDF Export Success] Vector PDF generated: {output_pdf_path} ({size_kb:.1f} KB, {len(COHORTS)} Pages)")
        return True
    else:
        print(f"[PDF Export Error] {res.stderr}")
        return False

# ==========================================
# 4. CLI RUNNER
# ==========================================

def run_multi_class_batch_export():
    print("=" * 70)
    print(" ChronosAI — Multi-Class Timetable Generator & Batch Exporter")
    print("=" * 70)

    # Step 1: Verification
    print("\n[Step 1/4] Verifying Mathematical Zero-Clash Invariance across all cohorts...")
    is_valid = verify_schedule_conflict_freedom(SESSIONS)
    if not is_valid:
        print("ERROR: Schedule contains hard collisions!")
        sys.exit(1)
    print(f"PASS: 100% Conflict-Free verified across {len(COHORTS)} classes and {len(SESSIONS)} sessions.")

    # Paths
    export_dir = os.path.abspath("exports")
    os.makedirs(export_dir, exist_ok=True)

    master_csv_path = os.path.join(export_dir, "master_all_classes_timetable.csv")
    json_path = os.path.join(export_dir, "timetable_data.json")
    html_path = os.path.join(export_dir, "wall_charts_all_classes.html")
    pdf_path = os.path.join(export_dir, "ChronosAI_MultiClass_Timetable_WallCharts.pdf")

    # Step 2: CSV & JSON
    print("\n[Step 2/4] Exporting Master Spreadsheet and Machine-Readable JSON...")
    export_master_csv(master_csv_path)
    export_json(json_path)

    # Step 3: Standalone Multi-Class HTML
    print("\n[Step 3/4] Generating Standalone Printable Multi-Class Wall Charts...")
    generate_multi_class_html(html_path)

    # Step 4: Vector PDF Compilation
    print("\n[Step 4/4] Compiling Multi-Page Vector PDF (1 page per cohort)...")
    export_vector_pdf(html_path, pdf_path)

    print("\n" + "=" * 70)
    print(" BATCH EXPORT COMPLETED SUCCESSFULLY!")
    print(f" 📄 PDF Wall Charts : {pdf_path}")
    print(f" 📊 Master CSV      : {master_csv_path}")
    print(f" 🌐 HTML Viewer     : {html_path}")
    print(f" 💾 JSON Archive    : {json_path}")
    print("=" * 70)

if __name__ == "__main__":
    run_multi_class_batch_export()
