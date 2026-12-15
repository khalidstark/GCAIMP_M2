"""
Fills a local GCAIMP database with demo data by using the running API as each role,
so every step goes through the real procedures, checks and notifications.

What it adds:
  * one demo account per role (demo.admin, demo.instructor, demo.ta, demo.dean,
    demo.management, demo.reviewer @giu-uni.de), all with the default dev password
  * proposals at every stage: waiting for a reviewer, rejected by a reviewer,
    returned by a dean, waiting for a dean, escalated to the university, approved
  * initiatives: draft, pending, approved, rejected
  * accreditation reviews (Open, In Progress) and one broadcast per role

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

    print("Done. Sign in as demo.<role>@giu-uni.de with the default dev password.")


if __name__ == "__main__":
    main()
