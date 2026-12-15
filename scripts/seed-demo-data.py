"""
Fills a local GCAIMP database with demo data by using the running API as each role,
so every step goes through the real procedures, checks and notifications.

What it adds:
  * one demo account per role (demo.admin, demo.instructor, demo.ta, demo.dean,
    demo.management, demo.reviewer @giu-uni.de), all with the default dev password
  * proposals at every stage: waiting for a reviewer, rejected by a reviewer,
    returned by a dean, waiting for a dean, escalated to the university, approved
  * initiatives: draft, pending, approved, rejected
  * accreditation reviews (Open, In Progress, Submitted) and broadcasts to every role
  * for Demo Instructor / Demo TA: course offerings (past and current), ILOs, ILO-to-PLO
    mappings, assessments that met and missed their targets, a corrective action,
    initiatives with milestones and evidence, training sessions and registrations

Notes:
  * Demo Dean becomes dean of Informatics and Computer Science (faculty 1),
    replacing the current dean; Rana Magdy becomes dean of Design (faculty 3).
  * Runs once: if demo.admin@giu-uni.de can already sign in, it stops.

Usage (API must be running):
  python scripts/seed-demo-data.py
  GCAIMP_API_URL=http://localhost/api python scripts/seed-demo-data.py   # Docker stack
"""
import http.cookiejar
import json
import os
import re
import sys
import urllib.error
import urllib.request

BASE = os.environ.get("GCAIMP_API_URL", "http://localhost:5200/api").rstrip("/")
PASSWORD = os.environ.get("GCAIMP_DEV_PASSWORD", "Password123!")  # default from AuthSeedHostedService
DOMAIN = "@giu-uni.de"
_sessions = {}


def _call(opener, method, path, body=None, quiet=False):
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(
        BASE + path, data=data, method=method,
        headers={"Content-Type": "application/json"} if data else {})
    try:
        with opener.open(request) as response:
            code, out = response.status, json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        code = error.code
        try:
            out = json.loads(error.read() or b"null")
        except ValueError:
            out = None
    if not quiet:
        message = out.get("message") if isinstance(out, dict) else ""
        reason = out.get("reason") if isinstance(out, dict) else None
        print(f"  {code} {method} {path} {message or ''}{' | ' + reason if reason else ''}")
    return code, out


def login(user):
    email = user if "@" in user else user + DOMAIN
    jar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    code, _ = _call(opener, "POST", "/auth/login", {"email": email, "password": PASSWORD}, quiet=True)
    return code, opener


def do(user, method, path, body=None):
    if user not in _sessions:
        code, opener = login(user)
        if code != 200:
            sys.exit(f"Could not sign in as {user} (HTTP {code}).")
        _sessions[user] = opener
    return _call(_sessions[user], method, path, body)


def new_id(out, label):
    """Reads a new id from the response body or from a 'New <label> = N' message."""
    if isinstance(out, list) and out:
        out = out[0]
    if isinstance(out, dict):
        for key, value in out.items():
            if key.lower() == label.lower() and value is not None:
                return int(value)
        for value in out.values():
            if isinstance(value, (dict, list)):
                found = new_id(value, label)
                if found:
                    return found
        match = re.search(label + r"\D*(\d+)", str(out.get("message", "")), re.IGNORECASE)
        if match:
            return int(match.group(1))
    return None


def proposal(user, title, course, program, version, year, kind, rationale, now, proposed):
    _, out = do(user, "POST", "/curriculum/proposals", {
        "title": title, "rationale": rationale, "modificationType": kind,
        "currentStateSummary": now, "proposedStateSummary": proposed,
        "courseCode": course, "programID": program, "versionLabel": version, "academicYear": year})
    return new_id(out, "ProposalID")


def initiative(user, title, course, semester, section, description):
    _, out = do(user, "POST", "/innovation/initiatives", {
        "title": title, "description": description, "motivation": description,
        "courseCode": course, "semesterID": semester, "sectionID": section,
        "targetStartSemesterID": 4, "implementationDeadline": "2027-06-01"})
    return new_id(out, "InitiativeID")


def add_member(name, university_id, user, rank, faculty):
    _, out = do("admin", "POST", "/members", {
        "fullName": name, "universityIDNo": university_id, "email": user + DOMAIN,
        "academicRank": rank, "employmentStatus": "Full-Time", "facultyID": faculty})
    return new_id(out, "memberId")


def dean_of(faculty_name):
    """Email of the member who is currently dean of the given faculty."""
    _, members = _call(_sessions["admin"], "GET", "/members", quiet=True)
    for member in members or []:
        member_id = member.get("memberId") or member.get("MemberID")
        if "Dean" not in json.dumps(member):
            continue
        _, profile = _call(_sessions["admin"], "GET", f"/members/{member_id}", quiet=True)
        if isinstance(profile, dict) and faculty_name in (profile.get("deanOfFaculties") or []):
            return profile["email"]
    sys.exit(f"No dean found for {faculty_name}.")


def mapping_id(user, course, ilo, plo):
    _, rows = do(user, "GET", "/outcomes/mappings")
    for row in rows or []:
        low = {k.lower(): v for k, v in row.items()}
        if (low.get("coursecode"), low.get("ilocode"), low.get("plocode")) == (course, ilo, plo):
            return low.get("mappingid")
    sys.exit(f"Mapping {course} {ilo} -> {plo} not found.")


def evidence(user, path, fields):
    """Sends a multipart form (the evidence endpoint takes a file or a link)."""
    boundary = "----gcaimp-demo-boundary"
    body = b"".join(
        f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        for k, v in fields.items()) + f"--{boundary}--\r\n".encode()
    request = urllib.request.Request(BASE + path, data=body, method="POST",
                                     headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with _sessions[user].open(request) as response:
            print(f"  {response.status} POST {path} {json.loads(response.read() or b'null').get('message', '')}")
    except urllib.error.HTTPError as error:
        print(f"  {error.code} POST {path} {error.read()[:200]!r}")


def teaching_data(instructor, ta):
    """Offerings, outcomes, initiatives and training for Demo Instructor and Demo TA."""
    me, dean, reviewer = "demo.instructor", "demo.dean", "demo.reviewer"

    print("Offerings")
    for course, semester, section, mode, enrolled in [
            ("CSEN202", 1, "T2", "Hybrid", 140), ("CSEN202", 3, "T2", "In-Person", 150),
            ("CSEN602", 2, "T1", "Online", 55), ("CSEN602", 3, "T1", "In-Person", 60)]:
        do("admin", "POST", "/offerings", {"courseCode": course, "semesterID": semester, "sectionID": section,
                                           "deliveryMode": mode, "enrolledCount": enrolled, "instructorID": instructor})
    for course, semester, section in [("CSEN202", 3, "T2"), ("CSEN602", 3, "T1")]:
        do("admin", "POST", "/offerings/teaching-assistant",
           {"courseCode": course, "semesterID": semester, "sectionID": section, "taid": ta})

    print("ILOs and mappings")
    for course, code, text, level in [
            ("CSEN202", "ILO2", "Write unit tests that check program behaviour", "Apply"),
            ("CSEN202", "ILO3", "Debug programs systematically using a debugger", "Analyze"),
            ("CSEN602", "ILO1", "Configure IP addressing and static routing for a small network", "Apply"),
            ("CSEN602", "ILO2", "Analyze network traffic to explain how TCP/IP protocols behave", "Analyze")]:
        do(me, "POST", f"/outcomes/courses/{course}/ilos", {"iloCode": code, "statement": text, "cognitiveLevel": level})
    for course, ilo, plo, coverage, point in [
            ("CSEN202", "ILO2", "PLO2", "Introduced", True), ("CSEN202", "ILO3", "PLO1", "Introduced", False),
            ("CSEN602", "ILO1", "PLO2", "Reinforced", True), ("CSEN602", "ILO2", "PLO1", "Reinforced", True)]:
        do(me, "POST", "/outcomes/mappings", {"courseCode": course, "iloCode": ilo, "programID": 1, "ploCode": plo,
                                              "coverageLevel": coverage, "isAssessmentPoint": point})
    tests = mapping_id(me, "CSEN202", "ILO2", "PLO2")
    routing = mapping_id(me, "CSEN602", "ILO1", "PLO2")
    traffic = mapping_id(me, "CSEN602", "ILO2", "PLO1")
    programs = mapping_id(me, "CSEN202", "ILO1", "PLO2")
    for mid in (tests, routing, traffic):  # CSEN202 ILO3 stays Pending for the reviewer
        do(reviewer, "PUT", f"/outcomes/mappings/{mid}/review", {"mappingStatus": "Approved"})

    print("Assessments")
    missed = None
    for course, ilo, semester, section, mid, instrument, description, target, attained, size, notes in [
            ("CSEN202", "ILO1", 1, "T2", programs, "Final exam Q1", "Write a program that processes a list of grades", 70, 78, 138, "Most students met the target."),
            ("CSEN202", "ILO2", 1, "T2", tests, "Lab 6 unit tests", "Write unit tests for a given function", 70, 58, 131, "Students wrote tests but missed edge cases."),
            ("CSEN202", "ILO2", 3, "T2", tests, "Lab 6 unit tests (repeat)", "Same task after the extra testing lab", 70, 73, 146, "Clear improvement after the extra lab."),
            ("CSEN602", "ILO2", 2, "T1", traffic, "Wireshark assignment", "Explain a captured TCP handshake", 70, 81, 52, "Strong results."),
            ("CSEN602", "ILO1", 3, "T1", routing, "Midterm practical", "Configure routing for a three-router network", 75, 64, 58, "Subnetting mistakes were common.")]:
        _, out = do(me, "POST", "/outcomes/assessments", {
            "courseCode": course, "iloCode": ilo, "semesterID": semester, "sectionID": section, "mappingID": mid,
            "instrument": instrument, "description": description, "targetThreshold": target,
            "attainedValue": attained, "sampleSize": size, "analysisNotes": notes})
        if instrument == "Lab 6 unit tests":
            missed = new_id(out, "Assessment")
    if missed:  # the Midterm practical stays without a corrective action
        do(me, "PUT", f"/outcomes/assessments/{missed}/corrective-action",
           {"correctiveAction": "Added an extra lab on edge cases and test design before the repeat assessment."})

    print("Initiatives")
    autograder = initiative(me, "Unit-test autograder for Introduction to Programming", "CSEN202", 3, "T2",
                            "Students get instant feedback from automatic unit tests on every lab submission.")
    challenge = initiative(me, "Packet Tracer challenge week", "CSEN602", 3, "T1",
                           "A week of timed network-building challenges with a class leaderboard.")
    initiative(me, "AI feedback on networking quizzes", "CSEN602", 3, "T1",
               "An AI tool explains wrong quiz answers to each student.")
    for title, description, due in [
            ("Set up the autograder", "Install the tool and connect it to the course page", "2026-12-01"),
            ("Pilot in two labs", "Run it in labs 5 and 6 and collect feedback", "2027-01-10"),
            ("Full rollout", "Use it in every lab", "2027-03-01")]:
        do(me, "POST", f"/innovation/initiatives/{autograder}/milestones",
           {"title": title, "description": description, "dueDate": due})
    do(me, "POST", f"/innovation/initiatives/{challenge}/milestones",
       {"title": "Prepare challenge files", "description": "Ten graded Packet Tracer files", "dueDate": "2027-02-20"})
    do(me, "POST", f"/innovation/initiatives/{autograder}/request-approval")
    do(me, "POST", f"/innovation/initiatives/{challenge}/request-approval")
    do(dean, "POST", f"/innovation/initiatives/{autograder}/decide",
       {"decision": "Approved", "comments": "Good plan. Share the pilot results with the faculty."})
    do(me, "POST", f"/innovation/initiatives/{autograder}/milestones/1/complete", {"completionDate": "2026-11-28"})
    evidence(me, f"/innovation/initiatives/{autograder}/evidence", {
        "Title": "Autograder setup guide", "ArtifactType": "Document", "MilestoneSeqNo": "1",
        "Description": "How the autograder is configured for CSEN202", "Url": "https://example.org/csen202-autograder-guide"})

    print("More proposals")
    returned = proposal(me, "Replace the Computer Networks midterm with a lab practical", "CSEN602", 1, "v3", "2026-2027",
                        "Assessment Change", "A practical shows configuration skills better than a written midterm.",
                        "Written midterm 25%.", "Lab practical 25%.")
    approved = proposal(me, "Add Git basics to Introduction to Programming", "CSEN202", 1, "v3", "2026-2027",
                        "Content Update", "Students need version control from their first project.",
                        "No version control taught.", "One lecture and one lab on Git.")
    do(reviewer, "POST", f"/curriculum/proposals/{returned}/review",
       {"decision": "Returned", "comments": "Please explain how the practical will be graded fairly across sections."})
    do(reviewer, "POST", f"/curriculum/proposals/{approved}/review", {"decision": "Approved", "comments": "Useful and low cost."})
    do(dean, "POST", f"/curriculum/proposals/{approved}/decide",
       {"decision": "Approved", "comments": "Approved for the next academic year."})

    print("Training")
    _, out = do(dean, "POST", "/innovation/training/sessions", {
        "toolID": 2, "title": "GitHub Copilot for programming labs", "topic": "AI pair programming in labs",
        "description": "Set lab rules for Copilot and review student usage logs.", "sessionDate": "2027-01-20",
        "durationMinutes": 120, "trainer": "Demo Instructor", "capacity": 20, "mode": "In Person",
        "venue": "Lab C7.204", "campus": "New Cairo", "requiredEquipment": "Laptop", "recordingAvailable": False})
    in_person = new_id(out, "SessionID")
    _, out = do(dean, "POST", "/innovation/training/sessions", {
        "toolID": 1, "title": "Writing good prompts for course material", "topic": "ChatGPT Edu for teaching",
        "description": "Prompt patterns for quizzes, examples and feedback.", "sessionDate": "2027-02-03",
        "durationMinutes": 60, "trainer": "Dr. Sara Hamdy", "capacity": 40, "mode": "Online", "platform": "Zoom",
        "meetingLink": "https://example.org/giu-training-prompts", "recordingAvailable": True})
    online = new_id(out, "SessionID")
    for user, session in [(me, in_person), (me, online), ("demo.ta", in_person), ("demo.ta", online),
                          ("sara.hamdy", in_person), ("ahmed.nabil", online)]:
        do(user, "POST", f"/innovation/training/sessions/{session}/register")

    print("Accreditation")
    _, out = do(reviewer, "POST", "/accreditation/reviews", {"programID": 1, "accreditingBody": "ASIIN", "reviewType": "Program",
                                                             "reviewCycle": "6-year", "nextReviewDue": "2027-05-30"})
    submitted = new_id(out, "ReviewID")
    if submitted:
        do(reviewer, "PUT", f"/accreditation/reviews/{submitted}",
           {"status": "Submitted", "decision": None, "submissionDate": "2026-12-12"})
    do(reviewer, "POST", "/accreditation/reviews", {"programID": 2, "accreditingBody": "NAQAAE", "reviewType": "Institutional",
                                                    "reviewCycle": "5-year", "nextReviewDue": "2027-03-15"})

    print("Broadcasts from Demo Management")
    for role, text, urgency, category in [
            ("Academic Instructor", "Please upload your Spring 2027 course outlines by 5 January.", "Medium", "Deadline"),
            ("Teaching Assistant", "TA training on GitHub Copilot is on 20 January in Lab C7.204.", "Low", "Training"),
            ("Dean", "The faculty dashboard now shows Winter 2026-2027 numbers.", "Low", "Announcement"),
            ("Curriculum Reviewer", "Three proposals are waiting for review before the break.", "High", "Reminder"),
            ("University Management", "Budget requests for innovation projects are due on 15 January.", "Medium", "Deadline")]:
        do("demo.management", "POST", "/notifications/broadcast",
           {"messageContent": text, "urgency": urgency, "category": category, "targetRole": role})

    print("Contact details and one read notification")
    for user, phone in [(me, "01001234519"), ("demo.ta", "01001234520"), (dean, "01001234521"),
                        ("demo.management", "01001234522"), (reviewer, "01001234523")]:
        do(user, "PATCH", "/members/me/contact", {"phone": phone})
    _, inbox = do(me, "GET", "/notifications")
    decision = next((n for n in inbox or [] if n.get("Category") == "Approval"), None)
    if decision:
        do(me, "POST", f"/notifications/{decision['NotificationID']}/read")


def main():
    if login("demo.admin")[0] == 200:
        print("Demo data is already there (demo.admin can sign in). Nothing to do.")
        return

    print("Demo accounts")
    do("admin", "POST", "/auth/register-admin", {
        "fullName": "Demo Admin", "universityIDNo": "DEMO-ADM", "email": "demo.admin" + DOMAIN,
        "password": PASSWORD, "academicRank": "Administrator", "employmentStatus": "Full-Time",
        "adminLevel": "Standard"})
    instructor = add_member("Demo Instructor", "DEMO-INS", "demo.instructor", "Lecturer", 1)
    ta = add_member("Demo TA", "DEMO-TA", "demo.ta", "Teaching Assistant", 1)
    dean = add_member("Demo Dean", "DEMO-DEAN", "demo.dean", "Professor", 1)
    management = add_member("Demo Management", "DEMO-MGT", "demo.management", "Professor", None)
    reviewer = add_member("Demo Reviewer", "DEMO-REV", "demo.reviewer", "Associate Professor", 1)
    do("admin", "POST", f"/members/{instructor}/roles/instructor",
       {"researchArea": "Software Engineering", "officeLocation": "C3.210", "teachingLoad": 12})
    do("admin", "POST", f"/members/{ta}/roles/ta", {"assistantLevel": "Junior", "supervisorID": instructor})
    do("admin", "POST", f"/members/{dean}/roles/dean",
       {"facultyID": 1, "approvalAuthorityScope": "Faculty proposals and initiatives"})
    do("admin", "POST", f"/members/{management}/roles/management",
       {"managementTitle": "Vice President for Academic Affairs", "decisionAuthorityLevel": "University",
        "governanceScope": "All faculties"})
    do("admin", "POST", f"/members/{reviewer}/roles/reviewer",
       {"reviewDomain": "Computer Science", "reviewAuthorityLevel": "Senior",
        "committeeMembership": "Curriculum Committee"})
    do("admin", "POST", "/members/15/roles/dean",
       {"facultyID": 3, "approvalAuthorityScope": "Faculty proposals and initiatives"})

    business_dean = dean_of("Business Administration")

    print("Proposals")
    waiting_reviewer = proposal(
        "sara.hamdy", "Add a generative AI ethics unit to Software Engineering", "CSEN502", 1, "v3", "2026-2027",
        "Content Update", "Students already use AI tools in projects; they need guidance on responsible use.",
        "No AI ethics coverage.", "Two-week unit on AI ethics and attribution.")
    approved = proposal(
        "ahmed.nabil", "Split Database I lab into two weekly sessions", "CSEN501", 1, "v3", "2026-2027",
        "Structure Change", "Lab groups of 40 are too large for hands-on SQL practice.",
        "One 3-hour lab per week.", "Two 90-minute labs with smaller groups.")
    escalated = proposal(
        "omar.fathy", "Add a data analytics capstone to Business Informatics", "BINF301", 3, "v1", "2025-2026",
        "Content Update", "Employers ask for practical analytics experience.",
        "Theory-only final unit.", "Team capstone using real company data.")
    rejected = proposal(
        "omar.fathy", "Replace the Enterprise Systems final exam with a project", "BINF402", 3, "v1", "2025-2026",
        "Assessment Change", "A project reflects ERP work better than a written exam.",
        "60% written final exam.", "60% ERP configuration project.")
    returned = proposal(
        "nour.adel", "Make Discrete Mathematics a prerequisite for Machine Learning", "CSEN601", 1, "v3", "2026-2027",
        "Prerequisite Change", "Students struggle with probability and logic in ML.",
        "No prerequisite.", "MATH203 required before CSEN601.")
    waiting_dean = proposal(
        "ahmed.nabil", "Add Packet Tracer labs to Computer Networks", "CSEN602", 1, "v3", "2026-2027",
        "Content Update", "Students need hands-on practice configuring networks.",
        "Lectures only.", "Four graded Packet Tracer labs.")
    proposal(
        "demo.instructor", "Add unit testing to Introduction to Programming", "CSEN202", 1, "v3", "2026-2027",
        "Content Update", "Students should learn to test from the first course.",
        "No testing taught.", "Two labs on unit tests.")
    _ = waiting_reviewer

    print("Reviews and decisions")
    do("laila.mostafa", "POST", f"/curriculum/proposals/{approved}/review",
       {"decision": "Approved", "comments": "Clear benefit, no extra staff needed."})
    do("tamer.ali", "POST", f"/curriculum/proposals/{escalated}/review",
       {"decision": "Approved", "comments": "Strong industry case."})
    do("tamer.ali", "POST", f"/curriculum/proposals/{rejected}/review",
       {"decision": "Rejected", "comments": "Accreditation requires an individual written assessment."})
    do("laila.mostafa", "POST", f"/curriculum/proposals/{returned}/review",
       {"decision": "Approved", "comments": "Reasonable prerequisite."})
    do("laila.mostafa", "POST", f"/curriculum/proposals/{waiting_dean}/review",
       {"decision": "Approved", "comments": "Good practical addition."})
    do("demo.dean", "POST", f"/curriculum/proposals/{approved}/decide",
       {"decision": "Escalated", "comments": "Affects room scheduling; needs university approval."})
    do("demo.dean", "POST", f"/curriculum/proposals/{returned}/decide",
       {"decision": "Returned", "comments": "Please add data on student results first."})
    do(business_dean, "POST", f"/curriculum/proposals/{escalated}/decide",
       {"decision": "Escalated", "comments": "Needs budget for company partnerships."})
    do("hossam.kamel", "POST", "/curriculum/approvals/university-decision",
       {"itemType": "Proposal", "itemID": approved, "decision": "Approved",
        "comments": "Rooms confirmed for next semester."})

    print("Initiatives")
    pending = initiative("sara.hamdy", "Peer code review with GitHub Classroom", "CSEN301", 3, "T2",
                         "Students review each other's code weekly.")
    accepted = initiative("ahmed.nabil", "AI pair programming in the Software Engineering project", "CSEN502", 3, "T1",
                          "Teams use an AI assistant with a usage log.")
    refused = initiative("omar.fathy", "Chatbot office hours for Business Informatics", "BINF301", 3, "T1",
                         "A course chatbot answers common questions at night.")
    initiative("ahmed.nabil", "Auto-graded SQL lab exercises", "CSEN501", 3, "T1",
               "Instant feedback on SQL queries in labs.")
    do("sara.hamdy", "POST", f"/innovation/initiatives/{pending}/request-approval")
    do("ahmed.nabil", "POST", f"/innovation/initiatives/{accepted}/request-approval")
    do("omar.fathy", "POST", f"/innovation/initiatives/{refused}/request-approval")
    do("demo.dean", "POST", f"/innovation/initiatives/{accepted}/decide",
       {"decision": "Approved", "comments": "Go ahead, report results at mid-term."})
    do(business_dean, "POST", f"/innovation/initiatives/{refused}/decide",
       {"decision": "Rejected", "comments": "Student data privacy plan is missing."})

    print("Accreditation")
    do("tamer.ali", "POST", "/accreditation/reviews",
       {"programID": 3, "accreditingBody": "FIBAA", "reviewType": "Program", "reviewCycle": "5-year",
        "nextReviewDue": "2027-04-15"})
    _, out = do("laila.mostafa", "POST", "/accreditation/reviews",
                {"programID": 2, "accreditingBody": "ABET", "reviewType": "Program", "reviewCycle": "6-year",
                 "nextReviewDue": "2027-02-28"})
    review = new_id(out, "ReviewID")
    if review:
        do("laila.mostafa", "PUT", f"/accreditation/reviews/{review}",
           {"status": "In Progress", "decision": None, "submissionDate": None})

    print("Broadcasts")
    for user, text, urgency, category, role in [
        ("hossam.kamel", "Curriculum proposals for Spring 2027 close on 10 January.", "High", "Deadline", "Academic Instructor"),
        ("dina.ibrahim", "Lab schedules for Spring 2027 are now published.", "Low", "Announcement", "Teaching Assistant"),
        ("hossam.kamel", "Please finish pending approvals before the winter break.", "Medium", "Reminder", "Dean"),
        ("dina.ibrahim", "Accreditation evidence is due two weeks before each review.", "Medium", "Accreditation", "Curriculum Reviewer"),
    ]:
        do(user, "POST", "/notifications/broadcast",
           {"messageContent": text, "urgency": urgency, "category": category, "targetRole": role})

    teaching_data(instructor, ta)

    print("Done. Sign in as demo.<role>@giu-uni.de with the default dev password.")


if __name__ == "__main__":
    main()
