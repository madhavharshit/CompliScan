from __future__ import annotations
import hashlib, os, secrets
from uuid import UUID
from datetime import datetime, timedelta, timezone
from typing import Optional

from pymongo import MongoClient, ASCENDING
from pymongo.errors import DuplicateKeyError

from .config import CLOUD_APP, MONGODB_URI, MONGODB_DB_NAME

_session_lifetime = timedelta(days=7)
# Internal attribution key only. The private login ID never appears in profiles or scans.
ADMIN_KEY = "@administrator"
DEFAULT_SUPERVISOR_ID = "SUP001"

_data_version = {"v": 0}


def bump_version():
    _data_version["v"] += 1


def data_version() -> int:
    return _data_version["v"]


_mongo_client: Optional[MongoClient] = None
_mongo_db: Optional = None

def _client() -> MongoClient:
    global _mongo_client, _mongo_db
    if _mongo_client is None:
        if CLOUD_APP and not MONGODB_URI.startswith("mongodb+srv://"):
            raise RuntimeError("Cloud storage requires an Atlas SRV connection")
        import certifi
        _mongo_client = MongoClient(
            MONGODB_URI,
            serverSelectionTimeoutMS=10000,
            **({"tlsCAFile": certifi.where()} if MONGODB_URI.startswith("mongodb+srv://") else {}),
            **({"tls": True, "tlsInsecure": False} if CLOUD_APP else {}),
            retryWrites=True,
        )
        _mongo_db = _mongo_client[MONGODB_DB_NAME]
        _ensure_indexes()
        global _data_version
        _data_version = {"v": 1}
    return _mongo_client

def _get_db():
    _client()
    return _mongo_db

def _officers():
    return _get_db()["officers"]

def _scans():
    return _get_db()["scans"]

def _users():
    return _get_db()["users"]

def _sessions():
    return _get_db()["sessions"]

def _ensure_indexes() -> None:
    if CLOUD_APP:
        _get_db()["evidence"].create_index([("run_id", 1), ("filename", 1)], unique=True)
    _sessions().create_index("expires_at", expireAfterSeconds=0)
    _scans().create_index("run_id", unique=True)
    _scans().create_index([("officer_id", ASCENDING)])
    _scans().create_index([("date", ASCENDING)])
    _scans().create_index([("status", ASCENDING)])
    _scans().create_index([("brand", ASCENDING)])
    _scans().create_index([("city", ASCENDING)])
    _scans().create_index([("follow_up.status", ASCENDING)])
    _scans().create_index([("follow_up.assignee_officer_id", ASCENDING)])
    _scans().create_index([("follow_up.due_date", ASCENDING)])
    _scans().create_index([("parent_run_id", ASCENDING)])

def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

def valid_password(value):
    # HTML password fields discard CR and LF before submitting a login.
    return (isinstance(value, str) and len(value.strip()) >= 8 and len(value) <= 256
            and "\n" not in value and "\r" not in value)


def bootstrap_credentials():
    keys = ("COMPLISCAN_SUPERVISOR_PASSWORD", "COMPLISCAN_OFFICER_PASSWORD")
    supervisor, officer = (os.getenv(key, "") for key in keys)
    if not all(map(valid_password, (supervisor, officer))) or supervisor == officer:
        raise RuntimeError("Configure distinct passwords of 8 to 256 characters")
    return supervisor, officer


def init_db() -> None:
    if CLOUD_APP:
        hello = _client().admin.command("hello")
        if not hello.get("setName") and hello.get("msg") != "isdbgrid":
            raise RuntimeError("Cloud storage requires MongoDB transactions")
        # Once provisioned, the accounts no longer depend on setup secrets.
        if not _officers().find_one({"_id": "OFF001"}, {"_id": 1}):
            _, officer = bootstrap_credentials()
            _officers().update_one({"_id": "OFF001"}, {"$setOnInsert": {
                "name": "Inspection Officer", "team_role": "Inspector", "status": "Active",
                "password_hash": hash_password(officer), "created_at": now_iso(),
            }}, upsert=True)
    _ensure_indexes()
    if _users().count_documents({"role": "supervisor"}) == 0:
        if CLOUD_APP:
            password, _ = bootstrap_credentials()
        else:
            password = os.getenv("COMPLISCAN_SUPERVISOR_PASSWORD")
            if not valid_password(password):
                raise RuntimeError("Set COMPLISCAN_SUPERVISOR_PASSWORD for the first local startup.")
        _users().update_one({"_id": DEFAULT_SUPERVISOR_ID}, {"$setOnInsert": {
            "name": "Supervisor",
            "role": "supervisor",
            "password_hash": hash_password(password),
            "created_at": now_iso(),
        }}, upsert=True)

    if CLOUD_APP:
        _provision_admin()

    rotation = os.getenv("COMPLISCAN_PASSWORD_ROTATION_ID", "").strip()
    if CLOUD_APP and rotation:
        _rotate_initial_accounts(str(UUID(rotation)))


def _provision_admin():
    login = os.getenv("COMPLISCAN_ADMIN_ID", "")
    secret = os.getenv("COMPLISCAN_ADMIN_PASSWORD", "")
    rotation = os.getenv("COMPLISCAN_ADMIN_PASSWORD_ROTATION_ID", "").strip()
    if not login and not secret and not rotation:
        return  # Existing installations are unaffected until provisioned.
    if (not login.isascii()
            or (login != "admin" and ("." not in login or not 8 <= len(login) <= 48))
            or any(c.isspace() for c in login) or not valid_password(secret)
            or secret in (os.getenv("COMPLISCAN_SUPERVISOR_PASSWORD"), os.getenv("COMPLISCAN_OFFICER_PASSWORD"))):
        raise RuntimeError("Invalid private account configuration")
    if rotation:
        try:
            rotation = str(UUID(rotation))
        except ValueError:
            raise RuntimeError("Invalid admin password rotation ID") from None

    users = _users()
    if not users.find_one({"_id": ADMIN_KEY}, {"_id": 1}):
        users.update_one({"_id": ADMIN_KEY}, {"$setOnInsert": {
            "role": "admin", "name": "Administrator", "password_hash": hash_password(secret),
            "created_at": now_iso(),
        }}, upsert=True)

    # Explicit, one-time owner reset; never reset the password on every restart.
    if rotation:
        selector = {"_id": ADMIN_KEY, "role": "admin", "password_rotations": {"$ne": rotation}}
        if users.find_one(selector, {"_id": 1}):
            users.update_one(selector, {
                "$set": {"password_hash": hash_password(secret)},
                "$inc": {"auth_version": 1},
                "$addToSet": {"password_rotations": rotation},
            })


def _create_account(collection, document):
    # Both collections share an ID namespace. Concurrent creates contend on the
    # same key, including when two different roles are requested simultaneously.
    uid = document["_id"]

    def create(session):
        for existing in (_users(), _officers()):
            if existing.find_one({"_id": uid}, {"_id": 1}, session=session):
                raise ValueError("This ID is already assigned.")
        _get_db()["account_ids"].insert_one({"_id": uid}, session=session)
        collection.insert_one(document, session=session)

    try:
        with _client().start_session() as session:
            session.with_transaction(create)
    except DuplicateKeyError as exc:
        raise ValueError("This ID is already assigned.") from exc


def add_supervisor(uid, name, password):
    if not valid_password(password):
        raise ValueError("Choose a password with 8 to 256 characters.")
    _create_account(_users(), {"_id": uid, "name": name, "role": "supervisor",
                                "password_hash": hash_password(password), "created_at": now_iso()})


def managed_accounts():
    accounts = []
    for role, collection, query in (("supervisor", _users(), {"role": "supervisor"}),
                                     ("officer", _officers(), {})):
        for row in collection.find(query, {"name": 1, "status": 1}).sort("_id", 1):
            accounts.append({"id": row["_id"], "name": row.get("name") or row["_id"],
                             "role": role, "status": row.get("status", "Active")})
    return accounts


def update_supervisor(uid, changes):
    sets = {}
    if "password" in changes:
        if not valid_password(changes["password"]):
            raise ValueError("Choose a password with 8 to 256 characters.")
        sets["password_hash"] = hash_password(changes["password"])
    if "status" in changes:
        if changes["status"] not in ("Active", "Suspended"):
            raise ValueError("Choose Active or Suspended.")
        sets["status"] = changes["status"]
    if not sets or set(changes) - {"password", "status"}:
        raise ValueError("Choose a password or account status.")
    result = _users().update_one({"_id": uid, "role": "supervisor"},
                                 {"$set": sets, "$inc": {"auth_version": 1}})
    if result.matched_count:
        _sessions().delete_many({"user_id": uid, "role": "supervisor"})
    return bool(result.matched_count)


def _rotate_initial_accounts(rotation):
    """Apply an explicit owner-initiated password change once, even on rolling deploys."""
    selector = {"_id": DEFAULT_SUPERVISOR_ID, "role": "supervisor"}
    if _users().find_one({**selector, "password_rotations": rotation}, {"_id": 1}):
        return
    supervisor, officer = map(hash_password, bootstrap_credentials())

    def rotate(session):
        changed = _users().update_one(
            {**selector, "password_rotations": {"$ne": rotation}},
            {"$set": {"password_hash": supervisor}, "$addToSet": {"password_rotations": rotation}},
            session=session,
        )
        if not changed.matched_count:
            if _users().find_one({**selector, "password_rotations": rotation}, session=session):
                return
            raise RuntimeError("Initial supervisor unavailable")
        updated = _officers().update_one({"_id": "OFF001"}, {"$set": {"password_hash": officer}},
                                         session=session)
        if not updated.matched_count:
            raise RuntimeError("Initial officer unavailable")
        _sessions().delete_many({"$or": [
            {"role": "supervisor", "user_id": DEFAULT_SUPERVISOR_ID},
            {"role": "officer", "user_id": "OFF001"},
        ]}, session=session)

    with _client().start_session() as session:
        session.with_transaction(rotate)


def backfill_runs() -> int:
    return 0

def upsert_officer(officer_id: str, name: str, dept: str = "Legal Metrology Department") -> None:
    if not officer_id:
        return
    # Preserve supervisor-managed fields (city/role/status/contact) on every
    # scan — only refresh identity + activity, backfill defaults on insert.
    _officers().update_one(
        {"_id": officer_id},
        {
            "$set": {"name": name or officer_id, "dept": dept or "Legal Metrology Department", "last_seen": now_iso()},
            "$setOnInsert": {
                "created_at": now_iso(),
                "status": "Active",
                "team_role": "Inspector",
                "city": "Unknown",
            },
        },
        upsert=True,
    )

def insert_scan(record: dict, *, session=None) -> None:
    bump_version()
    doc = {k: v for k, v in record.items()}
    doc["_id"] = record["run_id"]
    doc.setdefault("report_generated", 0)
    doc.setdefault("submitted", 0)
    doc.setdefault("has_result", 1)
    doc.setdefault("parent_run_id", None)
    if "follow_up" not in doc or not isinstance(doc.get("follow_up"), dict):
        doc["follow_up"] = default_followup()
    _scans().insert_one(doc, session=session)


# ============================================================
# Follow-up pipeline — Standard scope with auto-priority
# Status: NONE -> OPEN -> ASSIGNED -> IN_PROGRESS -> RESOLVED
#                        \-> OVERDUE / ESCALATED (computed + stored)
# ============================================================
FOLLOW_UP_STATUSES = ("NONE", "OPEN", "ASSIGNED", "IN_PROGRESS", "RESOLVED", "OVERDUE", "ESCALATED")
FOLLOW_UP_PRIORITIES = ("low", "medium", "high")

_OPEN_STATUSES = ("OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED")


def default_followup() -> dict:
    return {
        "status": "NONE",
        "priority": "medium",
        "due_date": None,
        "assignee_officer_id": None,
        "assignee_name": None,
        "created_by": None,
        "created_at": None,
        "resolved_at": None,
        "note": None,
        "history": [],
        # --- case pipeline (end-to-end follow-up & investigation) ---
        "stage": "none",          # none|notice|challan|verification|legal|resolved
        "notes": [],              # [{at, by, by_name, text}]
        "sla_days": CASE_SLA_DAYS,
        "initiated_at": None,
        "awaiting_challan": False,
        "notice": None,           # {version, generated_at, due_date}
        "challan": None,          # {number, amount, generated_at, paid_at, version}
        "legal": None,            # {reference, generated_at, version}
        "resolution": None,       # review_passed|challan_paid|legal_closed
    }


def auto_followup_for_scan(status: str, failed: int = 0, review: int = 0, has_conflict: bool = False,
                           officer_id: str = "", officer_name: str = "") -> dict:
    """Auto-priority rule agreed: NON-COMPLIANT always opens, REVIEW opens low.
    Auto-opened follow-ups are already initiated — the inspecting officer owns
    the re-visit and the SLA starts immediately, so the supervisor is never
    asked to press 'Initiate Follow-up'."""
    fu = default_followup()
    if status == "NON-COMPLIANT":
        fu["status"] = "OPEN"
        if has_conflict or (failed or 0) >= 2:
            fu["priority"] = "high"
        else:
            fu["priority"] = "medium"
        fu["created_at"] = now_iso()
        fu["note"] = "Auto-opened: compliance failures need re-visit."
        fu["history"] = [{"at": fu["created_at"], "by": "system", "action": "open",
                          "note": f"Auto-opened ({failed} failed, conflict={bool(has_conflict)})"}]
    elif status == "REVIEW":
        fu["status"] = "OPEN"
        fu["priority"] = "low"
        fu["created_at"] = now_iso()
        fu["note"] = "Auto-opened: needs officer review."
        fu["history"] = [{"at": fu["created_at"], "by": "system", "action": "open",
                          "note": f"Auto-opened for review ({review} to review)"}]
    if fu.get("status") == "OPEN":
        _auto_initiate(fu, officer_id, officer_name)
    return fu


def _auto_initiate(fu: dict, officer_id: str, officer_name: str) -> None:
    """Mark an auto-opened follow-up as already initiated so the supervisor
    dashboard shows it as running (Notice v1 sent, officer assigned) instead
    of asking for a redundant 'Initiate Follow-up' press."""
    now = fu["created_at"] or now_iso()
    fu["stage"] = "notice"
    fu["initiated_at"] = now
    fu["assignee_officer_id"] = officer_id or fu.get("assignee_officer_id")
    fu["assignee_name"] = officer_name or fu.get("assignee_name") or officer_id
    fu["created_by"] = fu.get("created_by") or officer_id
    fu["created_at"] = fu["created_at"] or now
    fu["sla_days"] = CASE_SLA_DAYS
    fu["due_date"] = _sla_due(now)
    fu["notice"] = {"version": 1, "generated_at": now, "due_date": fu["due_date"]}
    fu.setdefault("history", []).append({
        "at": now, "by": "system", "action": "initiate",
        "note": f"Auto-initiated with Officer {fu['assignee_name']}. Notice v1 sent to enterprise.",
    })


def _is_overdue_fu(fu: dict) -> bool:
    if not fu or fu.get("status") in ("NONE", "RESOLVED"):
        return False
    due = fu.get("due_date")
    if not due:
        return False
    try:
        return datetime.fromisoformat(str(due)) < datetime.now(timezone.utc)
    except Exception:
        return False


def with_computed_followup(doc: dict | None) -> dict | None:
    """Attach computed overdue flag without writing on every read."""
    if not doc:
        return doc
    fu = doc.get("follow_up") or default_followup()
    if _is_overdue_fu(fu) and fu.get("status") not in ("OVERDUE", "RESOLVED"):
        fu = {**fu, "status": "OVERDUE"}
    doc["follow_up"] = fu
    return doc


def update_followup(run_id: str, action: str, by_id: str, note: str = "",
                    assignee_id: str | None = None, assignee_name: str | None = None,
                    due_date: str | None = None, priority: str | None = None) -> dict:
    bump_version()
    row = _scans().find_one({"_id": run_id})
    if not row:
        raise RuntimeError("Inspection not found")
    fu = row.get("follow_up") or default_followup()
    now = now_iso()
    action = (action or "").strip().lower()

    def _log(act: str, msg: str = ""):
        fu.setdefault("history", []).append({"at": now, "by": by_id, "action": act, "note": msg or note or ""})

    if action == "open":
        if fu.get("status") in _OPEN_STATUSES:
            raise ValueError("Follow-up already open")
        fu["status"] = "OPEN"
        fu["created_by"] = by_id
        fu["created_at"] = now
        fu["resolved_at"] = None
        if priority in FOLLOW_UP_PRIORITIES:
            fu["priority"] = priority
        if note:
            fu["note"] = note
        _log("open")
    elif action == "assign":
        if not assignee_id:
            raise ValueError("assignee_id is required")
        if fu.get("status") == "NONE":
            fu["status"] = "ASSIGNED"
            fu["created_by"] = by_id
            fu["created_at"] = now
        elif fu.get("status") in ("OPEN", "ESCALATED", "OVERDUE"):
            fu["status"] = "ASSIGNED"
        elif fu.get("status") == "ASSIGNED":
            pass
        else:
            raise ValueError(f"Cannot assign from {fu.get('status')}")
        fu["assignee_officer_id"] = assignee_id
        fu["assignee_name"] = assignee_name or assignee_id
        if due_date:
            fu["due_date"] = due_date
        if priority in FOLLOW_UP_PRIORITIES:
            fu["priority"] = priority
        if note:
            fu["note"] = note
        _log("assign", f"Assigned to {fu['assignee_name']}")
    elif action == "accept":
        if fu.get("status") not in ("ASSIGNED", "OPEN", "OVERDUE"):
            raise ValueError(f"Cannot accept from {fu.get('status')}")
        fu["status"] = "IN_PROGRESS"
        if note:
            fu["note"] = note
        _log("accept")
    elif action == "resolve":
        if fu.get("status") == "NONE":
            raise ValueError("No open follow-up to resolve")
        if fu.get("status") == "RESOLVED":
            raise ValueError("Already resolved")
        fu["status"] = "RESOLVED"
        fu["resolved_at"] = now
        if note:
            fu["note"] = note
        _log("resolve")
    elif action == "reopen":
        fu["status"] = "OPEN"
        fu["resolved_at"] = None
        if note:
            fu["note"] = note
        _log("reopen")
    elif action == "escalate":
        if fu.get("status") == "NONE":
            raise ValueError("No open follow-up to escalate")
        fu["status"] = "ESCALATED"
        if priority in FOLLOW_UP_PRIORITIES:
            fu["priority"] = priority
        if note:
            fu["note"] = note
        _log("escalate")
    elif action == "note":
        if note:
            fu["note"] = note
        _log("note")
    else:
        raise ValueError("Unknown action")
    _scans().update_one({"_id": run_id}, {"$set": {"follow_up": fu}})
    return fu


# ============================================================
# Case pipeline — end-to-end follow-up & investigation tracking.
# Stages: none -> notice -> verification -> resolved
#                      \-> challan -> resolved (paid) | legal -> resolved
# The coarse `status` is kept in sync so existing reports filters,
# chips and the officer app keep working unchanged.
# ============================================================
CASE_STAGES = ("none", "notice", "challan", "verification", "legal", "resolved")
CASE_SLA_DAYS = 7
CASE_ACTIONS = ("initiate", "generate_notice", "record_outcome", "generate_challan",
                "mark_challan_paid", "escalate_legal", "resolve_case", "reopen_case", "add_note")


def case_stage(fu: dict | None) -> str:
    """Current pipeline stage, derived for legacy docs that predate it."""
    fu = fu or {}
    st = str(fu.get("stage") or "").lower()
    s = str(fu.get("status") or "NONE").upper()
    if st == "resolved" and s in _OPEN_STATUSES:
        return "notice"  # reopened legacy case → back to notice
    if st in CASE_STAGES and st != "none":
        return st
    # "none" is a placeholder for legacy auto-opened docs (never explicitly
    # initiated): derive the real stage from status, mirroring the frontend.
    # Prevents record_outcome/generate_challan from failing on legacy rows.
    if st == "none":
        if s in ("NONE", "RESOLVED"):
            return "none" if s == "NONE" else "resolved"
        if s == "ESCALATED":
            return "legal"
        if s == "IN_PROGRESS":
            return "verification"
        return "notice"  # OPEN / ASSIGNED / OVERDUE legacy → notice
    if s == "NONE":
        return "none"
    if s == "RESOLVED":
        return "resolved"
    if s == "ESCALATED":
        return "legal"
    if s == "IN_PROGRESS":
        return "verification"
    return "notice"  # OPEN / ASSIGNED / OVERDUE legacy → notice


def _sla_due(from_iso: str, days: int = CASE_SLA_DAYS) -> str:
    try:
        base = datetime.fromisoformat(str(from_iso))
    except Exception:
        base = datetime.now(timezone.utc)
    if base.tzinfo is None:
        base = base.replace(tzinfo=timezone.utc)
    return (base + timedelta(days=days)).isoformat()


def _adopt_fu(fu: dict, row: dict, now: str) -> None:
    """Adopt a legacy auto-opened follow-up: inspecting officer owns it,
    response deadline is the system SLA. Idempotent."""
    if fu.get("initiated_at"):
        return
    oid = row.get("officer_id") or fu.get("assignee_officer_id")
    oname = row.get("officer_name") or fu.get("assignee_name") or oid
    fu["assignee_officer_id"] = oid
    fu["assignee_name"] = oname
    fu["initiated_at"] = fu.get("created_at") or now
    fu["sla_days"] = CASE_SLA_DAYS
    if not fu.get("due_date"):
        fu["due_date"] = _sla_due(fu["initiated_at"])


def case_action(run_id: str, action: str, by_id: str, by_name: str = "",
                result: str = "", amount: float = 0.0, note: str = "") -> dict:
    bump_version()
    """One stage-driven step of the investigation pipeline.

    Follow-ups are owned by the officer who raised the report — the
    inspecting officer is auto-assigned on initiation and the response
    deadline is a system SLA, never supervisor-set.
    Every step appends a timeline event to ``history``.
    """
    row = _scans().find_one({"_id": run_id})
    if not row:
        raise RuntimeError("Inspection not found")
    fu = row.get("follow_up") or default_followup()
    fu.setdefault("history", [])
    fu.setdefault("notes", [])
    now = now_iso()
    by_name = (by_name or "").strip() or by_id
    action = (action or "").strip().lower()
    result = (result or "").strip().lower()
    stage = case_stage(fu)
    fu["stage"] = stage
    oid = row.get("officer_id") or fu.get("assignee_officer_id")
    oname = row.get("officer_name") or fu.get("assignee_name") or oid

    def _log(act: str, msg: str = "", kind: str = "", doc: dict | None = None):
        ev: dict = {"at": now, "by": by_id, "by_name": by_name, "action": act,
                    "note": msg or note or ""}
        if kind:
            ev["kind"] = kind
        if doc:
            ev["doc"] = doc
        fu["history"].append(ev)

    if action == "initiate":
        if stage != "none" and fu.get("initiated_at"):
            raise ValueError(f"Follow-up already initiated (stage: {stage})")
        fu["status"] = "OPEN"
        fu["stage"] = "notice"
        fu["created_by"] = by_id
        fu["created_at"] = fu.get("created_at") or now
        fu["initiated_at"] = now
        fu["resolved_at"] = None
        fu["resolution"] = None
        fu["awaiting_challan"] = False
        fu["assignee_officer_id"] = oid
        fu["assignee_name"] = oname
        fu["sla_days"] = CASE_SLA_DAYS
        fu["due_date"] = _sla_due(now)
        fu["notice"] = {"version": 1, "generated_at": now, "due_date": fu["due_date"]}
        _log("initiate", f"Follow-up initiated with Officer {oname or oid}. Notice v1 sent to enterprise.",
             kind="notice", doc={"type": "notice", "version": 1})
    elif action == "generate_notice":
        if stage != "notice":
            raise ValueError(f"Notices are sent during the notice stage (now: {stage})")
        _adopt_fu(fu, row, now)
        ver = int((fu.get("notice") or {}).get("version") or 0) + 1
        fu["notice"] = {"version": ver, "generated_at": now, "due_date": fu.get("due_date")}
        _log("generate_notice", f"Notice v{ver} sent to enterprise.", kind="notice",
             doc={"type": "notice", "version": ver})
    elif action == "record_outcome":
        if stage not in ("notice", "verification"):
            raise ValueError(f"Re-inspection outcome is recorded during the notice stage (now: {stage})")
        _adopt_fu(fu, row, now)
        if result == "compliant":
            fu["stage"] = "verification"
            fu["status"] = "IN_PROGRESS"
            fu["awaiting_challan"] = False
            _log("record_outcome", "Re-inspection: enterprise is now compliant. Pending supervisor review.",
                 kind="verification")
        elif result == "non_compliant":
            fu["awaiting_challan"] = True
            if stage == "verification":
                # fresh re-visit evidence overturned the earlier review — back for challan
                fu["stage"] = "notice"
                fu["status"] = "OPEN"
            _log("record_outcome", "Re-inspection: enterprise still non-compliant. Ready to raise challan.",
                 kind="reinspection")
        else:
            raise ValueError("result must be compliant or non_compliant")
    elif action == "generate_challan":
        if stage != "notice" or not fu.get("awaiting_challan"):
            raise ValueError("Challan is raised only after a non-compliant re-inspection")
        try:
            amt = float(amount or 0)
        except (TypeError, ValueError):
            amt = 0.0
        if amt <= 0:
            raise ValueError("Challan amount must be greater than zero")
        ver = int((fu.get("challan") or {}).get("version") or 0) + 1
        short = str(run_id).replace("-", "")[:6].upper()
        fu["challan"] = {"number": f"CH-{short}-{ver}", "amount": round(amt, 2),
                         "generated_at": now, "paid_at": None, "version": ver}
        fu["stage"] = "challan"
        fu["status"] = "OPEN"
        fu["awaiting_challan"] = False
        _log("generate_challan", f"Challan {fu['challan']['number']} generated for ₹{fu['challan']['amount']:,.2f}.",
             kind="challan", doc={"type": "challan", "version": ver})
    elif action == "mark_challan_paid":
        ch = fu.get("challan") or {}
        if stage != "challan" or not ch.get("number"):
            raise ValueError("No unpaid challan on this case")
        if ch.get("paid_at"):
            raise ValueError("Challan already marked paid")
        ch["paid_at"] = now
        fu["challan"] = ch
        fu["stage"] = "resolved"
        fu["status"] = "RESOLVED"
        fu["resolved_at"] = now
        fu["resolution"] = "challan_paid"
        _log("mark_challan_paid", f"Challan {ch['number']} payment confirmed. Case closed.",
             kind="resolution")
    elif action == "escalate_legal":
        ch = fu.get("challan") or {}
        if stage != "challan" or not ch.get("number"):
            raise ValueError("Legal escalation needs an unpaid challan first")
        if ch.get("paid_at"):
            raise ValueError("Challan is paid — no escalation needed")
        ver = int((fu.get("legal") or {}).get("version") or 0) + 1
        short = str(run_id).replace("-", "")[:6].upper()
        fu["legal"] = {"reference": f"LN-{short}-{ver}", "generated_at": now, "version": ver}
        fu["stage"] = "legal"
        fu["status"] = "ESCALATED"
        _log("escalate_legal", f"Challan unpaid — escalated to legal. Legal notice {fu['legal']['reference']} generated.",
             kind="escalation", doc={"type": "legal", "version": ver})
    elif action == "resolve_case":
        if stage == "verification":
            fu["resolution"] = "review_passed"
        elif stage == "legal":
            fu["resolution"] = "legal_closed"
        else:
            raise ValueError(f"Nothing to resolve at stage '{stage}' — resolve from verification or legal")
        fu["stage"] = "resolved"
        fu["status"] = "RESOLVED"
        fu["resolved_at"] = now
        _log("resolve_case", note or "Supervisor reviewed and closed the case.", kind="resolution")
    elif action == "add_note":
        text = (note or "").strip()
        if not text:
            raise ValueError("Note text is required")
        fu["notes"].append({"at": now, "by": by_id, "by_name": by_name, "text": text})
        _log("note", text, kind="note")
    elif action == "reopen_case":
        if stage != "resolved":
            raise ValueError(f"Only resolved cases can be reopened (now: {stage})")
        fu["stage"] = "notice"
        fu["status"] = "OPEN"
        fu["resolved_at"] = None
        fu["resolution"] = None
        fu["awaiting_challan"] = False
        _log("reopen_case", note or "Case reopened for continued follow-up.", kind="system")
    else:
        raise ValueError("Unknown action")
    _scans().update_one({"_id": run_id}, {"$set": {"follow_up": fu}})
    return fu


def mark_parent_in_progress(parent_run_id: str, child_run_id: str, by_id: str) -> None:
    bump_version()
    row = _scans().find_one({"_id": parent_run_id})
    if not row:
        return
    fu = row.get("follow_up") or default_followup()
    if fu.get("status") in ("ASSIGNED", "OPEN", "OVERDUE", "ESCALATED"):
        fu["status"] = "IN_PROGRESS"
        fu.setdefault("history", []).append({
            "at": now_iso(), "by": by_id, "action": "revisit",
            "note": f"Re-visit started: {child_run_id}"})
        _scans().update_one({"_id": parent_run_id}, {"$set": {"follow_up": fu}})


def get_revisits(parent_run_id: str) -> list[dict]:
    rows = list(_scans().find({"parent_run_id": parent_run_id}, _NO_RESULT).sort("date", -1).limit(20))
    out = []
    for r in rows:
        doc = dict(r)
        doc["run_id"] = doc.pop("_id")
        out.append(with_computed_followup(doc))
    return out


def list_followups(status: str = "open", priority: str = "all", assignee: str = "",
                   q: str = "", limit: int = 200) -> list[dict]:
    query: dict = {}
    s = (status or "open").lower()
    if s in ("open", "needs-attention", "active"):
        query["follow_up.status"] = {"$in": ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"]}
    elif s.upper() in FOLLOW_UP_STATUSES:
        query["follow_up.status"] = s.upper()
    elif s not in ("all", ""):
        query["follow_up.status"] = {"$in": ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"]}
    if (priority or "all").lower() in ("low", "medium", "high"):
        query["follow_up.priority"] = priority.lower()
    if assignee.strip():
        query["follow_up.assignee_officer_id"] = assignee.strip()
    if q.strip():
        query["$or"] = [
            {"product": {"$regex": q.strip(), "$options": "i"}},
            {"brand": {"$regex": q.strip(), "$options": "i"}},
            {"officer_name": {"$regex": q.strip(), "$options": "i"}},
            {"city": {"$regex": q.strip(), "$options": "i"}},
        ]
    rows = list(_scans().find(query, _SLIM_RESULT).sort("follow_up.due_date", 1).limit(max(1, min(500, limit))))
    out = []
    for r in rows:
        doc = dict(r)
        doc["run_id"] = doc.pop("_id")
        out.append(with_computed_followup(doc))
    return out


def get_followup_overview() -> dict:
    open_q = {"follow_up.status": {"$in": ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"]}}
    total_open = _scans().count_documents(open_q)
    high = _scans().count_documents({**open_q, "follow_up.priority": "high"})
    overdue = 0
    try:
        rows = list(_scans().find({**open_q, "follow_up.due_date": {"$ne": None}}).limit(500))
        now = datetime.now(timezone.utc)
        for r in rows:
            try:
                if datetime.fromisoformat(str((r.get("follow_up") or {}).get("due_date"))) < now:
                    overdue += 1
            except Exception:
                continue
    except Exception:
        overdue = 0
    return {"open": total_open, "high_priority": high, "overdue": overdue}

def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 600_000).hex()
    return f"pbkdf2-v2${salt}${digest}"

def check_password(password: str, stored: str | None) -> bool:
    try:
        algo, salt, digest = (stored or "").split("$")
        if algo not in {"pbkdf2", "pbkdf2-v2"}:
            return False
        iterations = 600_000 if algo == "pbkdf2-v2" else 200_000
        candidate = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), iterations).hex()
        return secrets.compare_digest(candidate, digest)
    except Exception:
        return False

def ensure_default_supervisor() -> bool:
    return _users().count_documents({"_id": DEFAULT_SUPERVISOR_ID}) == 0

def verify_officer(officer_id: str, name: str) -> dict | None:
    row = _officers().find_one({"_id": officer_id})
    if not row or row.get("status", "Active") != "Active":
        return None
    if CLOUD_APP:
        if not check_password(name, row.get("password_hash")):
            return None
    elif row["name"].strip().lower() != (name or "").strip().lower():
        return None
    return {"id": row["_id"], "name": row["name"], "dept": row.get("dept", "Legal Metrology Department"),
            "auth_version": row.get("auth_version", 0)}

def verify_supervisor(supervisor_id: str, password: str) -> dict | None:
    private_id = os.getenv("COMPLISCAN_ADMIN_ID", "") if CLOUD_APP else ""
    if private_id and secrets.compare_digest(supervisor_id.encode(), private_id.encode()):
        row = _users().find_one({"_id": ADMIN_KEY, "role": "admin"})
    else:
        row = _users().find_one({"_id": supervisor_id, "role": "supervisor"})
    if not row or row.get("status", "Active") != "Active" or not check_password(password, row.get("password_hash")):
        return None
    return {"id": row["_id"], "name": row["name"], "role": row["role"],
            "auth_version": row.get("auth_version", 0)}


def _session_key(token):
    return hashlib.sha256(token.encode()).hexdigest() if CLOUD_APP else token


def create_session(user_id: str, role: str, auth_version: int = 0) -> str:
    token = secrets.token_hex(32)
    now = datetime.now(timezone.utc)
    _sessions().insert_one({
        "_id": _session_key(token),
        "auth_version": auth_version,
        "user_id": user_id,
        "role": role,
        "created_at": now.isoformat(),
        "expires_at": now + _session_lifetime,
    })
    return token

def get_session(token: str) -> dict | None:
    row = _sessions().find_one({"_id": _session_key(token)})
    if not row:
        return None
    try:
        expiry = row["expires_at"]
        if isinstance(expiry, str):
            expiry = datetime.fromisoformat(expiry)
        if expiry.tzinfo is None:
            expiry = expiry.replace(tzinfo=timezone.utc)
        if expiry <= datetime.now(timezone.utc):
            _sessions().delete_one({"_id": _session_key(token)})
            return None
    except Exception:
        return None
    identity = session_identity(row["user_id"], row["role"])
    if not identity or identity.pop("auth_version", 0) != row.get("auth_version", 0):
        return None
    return {"user_id": row["user_id"], "role": row["role"], **identity}

def session_identity(user_id: str, role: str) -> dict | None:
    if role == "officer":
        row = _officers().find_one({"_id": user_id})
    elif role == "supervisor" or (role == "admin" and user_id == ADMIN_KEY and CLOUD_APP
                                  and os.getenv("COMPLISCAN_ADMIN_ID")):
        row = _users().find_one({"_id": user_id, "role": role})
    else:
        return None
    if not row or row.get("status", "Active") != "Active":
        return None
    identity = {"id": row["_id"], "name": row["name"], "auth_version": row.get("auth_version", 0)}
    if role == "officer":
        identity["dept"] = row.get("dept", "Legal Metrology Department")
    identity["prefs"] = row.get("prefs") or {}
    return identity

def delete_session(token: str) -> None:
    _sessions().delete_one({"_id": _session_key(token)})

def change_supervisor_password(supervisor_id: str, current: str, new: str) -> bool:
    role = "admin" if supervisor_id == ADMIN_KEY else "supervisor"
    row = _users().find_one({"_id": supervisor_id, "role": role})
    if not row or not check_password(current or "", row.get("password_hash", "")):
        return False
    changed = _users().update_one({"_id": supervisor_id, "password_hash": row["password_hash"]},
                                  {"$set": {"password_hash": hash_password(new)}, "$inc": {"auth_version": 1}})
    if not changed.matched_count:
        return False
    _sessions().delete_many({"user_id": supervisor_id, "role": role})
    return True

def flag_scan(run_id: str, column: str) -> dict:
    if column not in ("report_generated", "submitted"):
        raise ValueError("Unknown flag")
    bump_version()
    result = _scans().update_one({"_id": run_id}, {"$set": {column: 1}})
    if result.matched_count == 0:
        raise RuntimeError("Inspection not found")
    return {"status": "ok", column: 1}


def _assessment_changes(assessment):
    summary = assessment["summary"]
    return {
        "result.compliance": assessment, "status": assessment["overall_status"],
        "passed": summary["passed"], "failed": summary["failed"], "review": summary["review"] + summary["not_assessable"],
        "not_assessable": summary["not_assessable"],
    }


def identity_summary(fields):
    summary = {"product": fields["product_name"]["value"] or "Unnamed product"}
    # Legacy assessments have no brand field. Leave their stored summary intact.
    if "brand" in fields:
        for key in ("brand", "flavour"):
            reading = fields.get(key) or {}
            summary[key] = reading.get("value") if reading.get("confidence", 0) >= .55 else None
        summary["brand"] = summary["brand"] or "Unknown brand"
    return summary


def save_assessment(row: dict, assessment: dict, event: dict) -> bool:
    """Compare-and-set one document. Never modify raw image fields or close a case."""
    changes = _assessment_changes(assessment)
    if event["field"] == "product_name":
        changes["product"] = event["after"]
    revision = row["result"].get("revision", 0)
    updated = _scans().update_one(
        {"_id": row["run_id"], "officer_id": row["officer_id"],
         "result.revision": revision, "submitted": {"$ne": 1}},
        {"$set": changes, "$inc": {"result.revision": 1},
         "$push": {"result.corrections": {**event, "revision": revision + 1}}},
    )
    if updated.matched_count:
        bump_version()
    return bool(updated.matched_count)


def save_recapture(row, assessment, additions, warnings, event, *, session=None):
    """Append to one open inspection, conditional on the officer's last seen revision."""
    changes = _assessment_changes(assessment)
    fields = assessment["fields"]
    changes.update(**identity_summary(fields),
                   image_count=len(row["result"]["images"]) + len(additions))
    selector = {"_id": row["run_id"], "officer_id": row["officer_id"],
                "result.revision": row["result"]["revision"], "submitted": {"$ne": 1}}
    updated = _scans().update_one(selector, {
        "$set": changes, "$inc": {"result.revision": 1},
        "$push": {"result.images": {"$each": additions}, "result.warnings": {"$each": warnings},
                  "result.recaptures": event},
    }, session=session)
    if updated.matched_count:
        bump_version()
    return bool(updated.matched_count)


def get_scan(run_id: str) -> dict | None:
    row = _scans().find_one({"_id": run_id})
    if not row:
        return None
    row = dict(row)
    row["run_id"] = row.pop("_id")
    return with_computed_followup(row)

def scan_exists(run_id: str) -> bool:
    return _scans().find_one({"_id": run_id}) is not None

# Heavy nested blobs excluded from list payloads (big Atlas-latency win).
# Full results are lazy-loaded per case from the detail endpoints instead.
_SLIM_RESULT = {"result.corrections": 0, "result.recaptures": 0, "result.images": 0, "result.catalogue": 0, "result.compliance.fields": 0,
                "result.compliance.checks.field": 0}
# Officer list: nothing in the row views touches `result`, and openHistoryEntry
# lazy-fetches detail when raw is null — so drop the blob entirely.
_NO_RESULT = {"result": 0}


def _flag_ids(checks: list) -> list[str]:
    out = []
    for c in checks or []:
        if c.get("status") == "FAIL":
            out.append(str(c.get("id") or "").strip())
    return [x for x in out if x]


def get_scans(status: str = "all", q: str = "", limit: int = 200, followup: str = "", priority: str = "all") -> list[dict]:
    query = {}
    if status.upper() in ("COMPLIANT", "NON-COMPLIANT", "REVIEW"):
        query["status"] = status.upper()
    if (followup or "").lower() in ("open", "needs-attention", "active", "followup"):
        query["follow_up.status"] = {"$in": ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"]}
    elif (followup or "").upper() in ("OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED", "RESOLVED", "NONE"):
        query["follow_up.status"] = followup.upper()
    if (priority or "all").lower() in ("low", "medium", "high"):
        query["follow_up.priority"] = priority.lower()
    if q.strip():
        query["$or"] = [
            {"product": {"$regex": q.strip(), "$options": "i"}},
            {"brand": {"$regex": q.strip(), "$options": "i"}},
            {"officer_name": {"$regex": q.strip(), "$options": "i"}},
            {"city": {"$regex": q.strip(), "$options": "i"}},
            {"inspection_id": {"$regex": q.strip(), "$options": "i"}},
        ]
    rows = list(_scans().find(query, _SLIM_RESULT).sort("date", -1).limit(max(1, min(500, limit))))
    out = []
    for r in rows:
        doc = dict(r)
        doc["run_id"] = doc.pop("_id")
        out.append(with_computed_followup(doc))
    return out

def get_scan_detail(run_id: str) -> dict | None:
    row = _scans().find_one({"_id": run_id})
    if not row:
        return None
    doc = dict(row)
    doc["run_id"] = doc.pop("_id")
    return with_computed_followup(doc)

def get_map_pins() -> list[dict]:
    rows = list(_scans().find({"lat": {"$ne": None}, "lng": {"$ne": None}}, _SLIM_RESULT)
                .sort("date", -1).limit(500))
    out = []
    for r in rows:
        doc = dict(r)
        doc["run_id"] = doc.pop("_id")
        checks = ((doc.get("result") or {}).get("compliance") or {}).get("checks") or []
        doc["flags"] = _flag_ids(checks)
        out.append(doc)
    return out


def get_map_analytics(days: int = 30) -> dict:
    """Aggregations that power the map page: scan/flag counts by city.
    Server-side so it is fast and DB-synced."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=max(1, min(180, days)))).isoformat()
    base = {"date": {"$gte": cutoff}}
    by_city = list(_scans().aggregate([
        {"$match": base},
        {"$group": {
            "_id": "$city",
            "scans": {"$sum": 1},
            "violations": {"$sum": {"$cond": [{"$eq": ["$status", "NON-COMPLIANT"]}, 1, 0]}},
            "review": {"$sum": {"$cond": [{"$eq": ["$status", "REVIEW"]}, 1, 0]}},
            "compliant": {"$sum": {"$cond": [{"$eq": ["$status", "COMPLIANT"]}, 1, 0]}},
            "open_followups": {"$sum": {"$cond": [
                {"$in": [{"$ifNull": ["$follow_up.status", "NONE"]}, _OPEN_STATUSES]}, 1, 0]}},
            "escalated": {"$sum": {"$cond": [{"$eq": ["$follow_up.status", "ESCALATED"]}, 1, 0]}},
        }},
        {"$sort": {"violations": -1}},
    ]))
    # Per-city failing-check breakdown for the heat overlay.
    flag_by_city = list(_scans().aggregate([
        {"$match": {**base, "status": "NON-COMPLIANT"}},
        {"$project": {
            "city": 1,
            "flags": {"$map": {
                "input": {"$filter": {
                    "input": {"$ifNull": ["$result.compliance.checks", []]},
                    "as": "c", "cond": {"$eq": ["$$c.status", "FAIL"]}}},
                "as": "c", "in": "$$c.id"}},
        }},
    ]))
    flags_map: dict[str, dict] = {}
    for r in flag_by_city:
        c = r.get("city") or "Unknown"
        bucket = flags_map.setdefault(c, {**{fid: 0 for fid in _KNOWN_FLAG_IDS}, "other": 0})
        for fid in r.get("flags") or []:
            if fid in bucket:
                bucket[fid] += 1
            else:
                bucket["other"] += 1
    cities = []
    for row in by_city:
        name = row.get("_id") or "Unknown"
        cities.append({
            "city": name, "scans": row["scans"], "violations": row["violations"],
            "review": row["review"], "compliant": row["compliant"],
            "open_followups": row["open_followups"], "escalated": row["escalated"],
            "rate": round(100 * row["violations"] / row["scans"], 1) if row["scans"] else 0,
            "flags": flags_map.get(name, {}),
        })
    return {"days": days, "cities": cities}


_KNOWN_FLAG_IDS = ("manufacturer", "address", "product_name", "net_quantity",
                   "mrp", "date", "consumer_care", "readability")


def get_brands(limit: int = 10) -> list[dict]:
    pipeline = [
        {"$group": {"_id": "$brand", "total": {"$sum": 1}, "violations": {"$sum": {"$cond": [{"$eq": ["$status", "NON-COMPLIANT"]}, 1, 0]}}}},
        {"$sort": {"violations": -1, "total": -1}},
        {"$limit": max(1, min(50, limit))},
    ]
    rows = list(_scans().aggregate(pipeline))
    return [{"brand": r["_id"], "total": r["total"], "violations": r["violations"]} for r in rows]

def get_locations() -> list[dict]:
    pipeline = [
        {"$group": {"_id": "$city", "total": {"$sum": 1}, "violations": {"$sum": {"$cond": [{"$eq": ["$status", "NON-COMPLIANT"]}, 1, 0]}}}},
        {"$sort": {"violations": -1}},
    ]
    rows = list(_scans().aggregate(pipeline))
    return [{"city": r["_id"], "total": r["total"], "violations": r["violations"]} for r in rows]

def get_officer_scans(officer_id: str, status: str = "all", q: str = "", limit: int = 200, followup: str = "") -> list[dict]:
    query: dict = {"officer_id": officer_id}
    if status.upper() in ("COMPLIANT", "NON-COMPLIANT", "REVIEW"):
        query["status"] = status.upper()
    if (followup or "").lower() in ("open", "assigned", "mine"):
        query["follow_up.assignee_officer_id"] = officer_id
        query["follow_up.status"] = {"$in": ["ASSIGNED", "OPEN", "IN_PROGRESS", "OVERDUE", "ESCALATED"]}
    if q.strip():
        qr = {"$regex": q.strip(), "$options": "i"}
        query["$or"] = [{"product": qr}, {"brand": qr}, {"city": qr}, {"inspection_id": qr}]
        # $or must be at top level with officer_id – use $and
        base = {"officer_id": officer_id}
        if status.upper() in ("COMPLIANT", "NON-COMPLIANT", "REVIEW"):
            base["status"] = status.upper()
        if (followup or "").lower() in ("open", "assigned", "mine"):
            base["follow_up.assignee_officer_id"] = officer_id
            base["follow_up.status"] = {"$in": ["ASSIGNED", "OPEN", "IN_PROGRESS", "OVERDUE", "ESCALATED"]}
        query = {"$and": [base, {"$or": [{"product": qr}, {"brand": qr}, {"city": qr}, {"inspection_id": qr}]}]}
    rows = list(_scans().find(query, _NO_RESULT).sort("date", -1).limit(max(1, min(500, limit))))
    out = []
    for r in rows:
        doc = dict(r)
        doc["run_id"] = doc.pop("_id")
        out.append(with_computed_followup(doc))
    return out

def get_officer_overview(officer_id: str) -> dict:
    total = _scans().count_documents({"officer_id": officer_id})
    violations = _scans().count_documents({"officer_id": officer_id, "status": "NON-COMPLIANT"})
    compliant = _scans().count_documents({"officer_id": officer_id, "status": "COMPLIANT"})
    pending = _scans().count_documents({"officer_id": officer_id, "submitted": {"$ne": 1}})
    assigned = _scans().count_documents({
        "follow_up.assignee_officer_id": officer_id,
        "follow_up.status": {"$in": ["ASSIGNED", "OPEN", "IN_PROGRESS", "OVERDUE", "ESCALATED"]}})
    return {"total_scans": total, "violations": violations, "compliant": compliant, "pending": pending,
            "followups_assigned": assigned}

def get_officers() -> list[dict]:
    # One scan-stats aggregation + one officers read — instead of 3 count
    # queries per officer (which cost ~4s of Atlas round-trips).
    stats = {row["_id"]: row for row in _scans().aggregate([
        {"$group": {
            "_id": "$officer_id",
            "scans": {"$sum": 1},
            "violations": {"$sum": {"$cond": [{"$eq": ["$status", "NON-COMPLIANT"]}, 1, 0]}},
            "compliant": {"$sum": {"$cond": [{"$eq": ["$status", "COMPLIANT"]}, 1, 0]}},
        }},
    ]) if row.get("_id")}
    officers = list(_officers().find({}).sort("name", 1))
    out = []
    for r in officers:
        doc = dict(r)
        oid = doc.pop("_id")
        st = stats.get(oid) or {}
        scans_count = int(st.get("scans") or 0)
        raw_city = (doc.get("city") or "").strip()
        raw_dept = (doc.get("dept") or "").strip()
        if raw_city:
            city = raw_city
        elif raw_dept and raw_dept != "Legal Metrology Department":
            city = raw_dept
        else:
            city = "Unknown"
        out.append({
            "id": oid,
            "name": doc.get("name") or oid,
            "dept": doc.get("dept") or "Legal Metrology Department",
            "email": doc.get("email") or "",
            "phone": doc.get("phone") or "",
            "team_role": doc.get("team_role") or doc.get("role") or "Inspector",
            "city": city,
            "status": doc.get("status") or "Active",
            "reporting_to": doc.get("reporting_to") or "",
            "created_at": doc.get("created_at"),
            "last_seen": doc.get("last_seen"),
            "scans": scans_count,
            "scans_count": scans_count,
            "violations": int(st.get("violations") or 0),
            "compliant": int(st.get("compliant") or 0),
        })
    out.sort(key=lambda o: (-o["scans"], o["name"].lower()))
    return out

def officer_exists(officer_id: str) -> bool:
    return _officers().find_one({"_id": officer_id}) is not None

def add_officer(officer_id: str, name: str, dept: str = "Legal Metrology Department",
                email: str = "", phone: str = "", team_role: str = "Inspector",
                city: str = "Unknown", status: str = "Active", reporting_to: str = "", password: str = "") -> None:
    bump_version()

    oid = (officer_id or "").strip()
    if not oid:
        raise ValueError("Officer ID is required")
    clean_name = (name or "").strip() or oid
    clean_city = (city or "").strip() or "Unknown"
    clean_dept = (dept or "").strip() or clean_city
    if clean_dept == "Legal Metrology Department" and clean_city != "Unknown":
        clean_dept = clean_city
    role = (team_role or "Inspector").strip().title()
    if role.lower() not in ("inspector", "supervisor"):
        role = "Inspector"
    st = (status or "Active").strip().title()
    if st.lower() not in ("active", "on leave", "suspended", "pending"):
        st = "Active"
    # Normalise "on leave" casing ("On Leave") for the UI pills.
    if st.lower() == "on leave":
        st = "On Leave"
    if st.lower() == "pending":
        st = "Pending"
    profile = {
        "name": clean_name,
        "dept": clean_dept,
        "email": (email or "").strip(),
        "phone": (phone or "").strip(),
        "team_role": role,
        "role": role,
        "city": clean_city,
        "status": st,
        "reporting_to": (reporting_to or "").strip(),
        "last_seen": now_iso(),
    }
    if CLOUD_APP:
        if not valid_password(password):
            raise ValueError("Choose an officer password with 8 to 256 characters.")
        if oid == DEFAULT_SUPERVISOR_ID:
            raise ValueError("This ID is reserved.")
        _create_account(_officers(), {"_id": oid, **profile, "created_at": now_iso(),
                                      "password_hash": hash_password(password)})
    else:
        _officers().update_one({"_id": oid}, {"$set": profile, "$setOnInsert": {"created_at": now_iso()}},
                               upsert=True)


TEAM_STATUSES = ("Active", "On Leave", "Suspended", "Pending")
TEAM_ROLES = ("Inspector", "Supervisor")


def update_officer(officer_id: str, patch: dict) -> bool:
    bump_version()
    """Status / role / city edits from the ... row menu. Returns True if found."""
    oid = (officer_id or "").strip()
    if not oid:
        return False
    sets: dict = {}
    if "name" in patch and str(patch["name"]).strip():
        sets["name"] = str(patch["name"]).strip()
    if "email" in patch:
        sets["email"] = str(patch.get("email") or "").strip()
    if "phone" in patch:
        sets["phone"] = str(patch.get("phone") or "").strip()
    if "team_role" in patch or "role" in patch:
        role = str(patch.get("team_role") or patch.get("role") or "").strip().title()
        if role.lower() in ("inspector", "supervisor"):
            sets["team_role"] = role
            sets["role"] = role
    if "city" in patch and str(patch["city"]).strip():
        sets["city"] = str(patch["city"]).strip()
    if "dept" in patch and str(patch["dept"]).strip():
        sets["dept"] = str(patch["dept"]).strip()
    if "status" in patch:
        st = str(patch.get("status") or "").strip()
        norm = st.title()
        if norm.lower() == "on leave":
            norm = "On Leave"
        if norm in TEAM_STATUSES:
            sets["status"] = norm
    if "reporting_to" in patch:
        sets["reporting_to"] = str(patch.get("reporting_to") or "").strip()
    if CLOUD_APP and patch.get("password"):
        password = patch["password"]
        if not valid_password(password):
            raise ValueError("Choose an officer password with 8 to 256 characters.")
        sets["password_hash"] = hash_password(password)
    if not sets:
        return _officers().find_one({"_id": oid}) is not None
    revoke = CLOUD_APP and ("password_hash" in sets or sets.get("status", "Active") != "Active")
    update = {"$set": sets}
    if revoke:
        update["$inc"] = {"auth_version": 1}
    res = _officers().update_one({"_id": oid}, update)
    if revoke:
        _sessions().delete_many({"role": "officer", "user_id": oid})
    return res.matched_count > 0

def remove_officer(officer_id: str) -> None:
    bump_version()
    if CLOUD_APP:
        # Keep attribution and prevent ID reuse from exposing previous inspections.
        update_officer(officer_id, {"status": "Suspended"})
        return
    _officers().delete_one({"_id": officer_id})
    _scans().update_many({"officer_id": officer_id}, {"$set": {"officer_id": None}})


# ============================================================
# Officer preferences — synced to the shared DB so every device
# a officer signs in on sees the same settings (was localStorage-only).
# ============================================================
def get_officer_prefs(officer_id: str) -> dict:
    row = _officers().find_one({"_id": officer_id}, {"prefs": 1})
    return dict((row or {}).get("prefs") or {})


def set_supervisor_prefs(supervisor_id: str, patch: dict) -> dict:
    bump_version()
    allowed = ("lang",)
    sets = {f"prefs.{k}": patch[k] for k in allowed if k in patch}
    if sets:
        _users().update_one({"_id": supervisor_id}, {"$set": sets})
    row = _users().find_one({"_id": supervisor_id}, {"prefs": 1})
    return dict((row or {}).get("prefs") or {})


def set_officer_prefs(officer_id: str, patch: dict) -> dict:
    bump_version()
    allowed = ("default_backend", "assisted_analysis", "lang")
    sets = {f"prefs.{k}": patch[k] for k in allowed if k in patch}
    if sets:
        _officers().update_one({"_id": officer_id}, {"$set": sets})
    return get_officer_prefs(officer_id)


def get_supervisor_prefs(supervisor_id: str) -> dict:
    row = _users().find_one({"_id": supervisor_id}, {"prefs": 1})
    return dict((row or {}).get("prefs") or {})


def set_supervisor_prefs(supervisor_id: str, patch: dict) -> dict:
    allowed = ("lang",)
    sets = {f"prefs.{k}": patch[k] for k in allowed if k in patch}
    if sets:
        _users().update_one({"_id": supervisor_id}, {"$set": sets})
    return get_supervisor_prefs(supervisor_id)

def get_dashboard_overview() -> dict:
    total = _scans().count_documents({})
    violations = _scans().count_documents({"status": "NON-COMPLIANT"})
    compliant = _scans().count_documents({"status": "COMPLIANT"})
    officials = _officers().count_documents({})
    try:
        fu = get_followup_overview()
    except Exception:
        fu = {"open": 0, "high_priority": 0, "overdue": 0}
    return {"total_scans": total, "violations": violations, "compliant": compliant, "officials": officials,
            "followups_open": fu.get("open", 0), "followups_high": fu.get("high_priority", 0),
            "followups_overdue": fu.get("overdue", 0)}


def _product_category(name: str) -> str:
    """Keyword category mirror of the dashboard's productCategory() — keeps
    server KPI filters consistent with client-side charts."""
    import re
    s = (name or "").lower()
    if re.search(r"oil|vanaspati", s):
        return "Edible Oils"
    if re.search(r"milk|curd|butter|cheese|dairy|ghee|paneer", s):
        return "Dairy"
    if re.search(r"soap|detergent|shampoo|face wash|cosmetic|lotion|cream", s):
        return "Personal Care"
    if re.search(r"biscuit|chips|noodle|snack|namkeen|mixture", s):
        return "Snacks"
    if re.search(r"tea|coffee|drink|beverage|water|juice|cola", s):
        return "Beverages"
    if re.search(r"atta|flour|rice|sugar|salt|dal|pulses|poha|sooji|rava|cereal|wheat|soya", s):
        return "Staples"
    if re.search(r"paint|cement", s):
        return "Hardware"
    if re.search(r"garment|apparel|clothing|saree|shirt|reliance clothing", s):
        return "Apparel"
    return "Other"


def get_dashboard_kpis(days: int = 30, city: str = "all", brands: str = "all", categories: str = "all") -> dict:
    """KPI pack for the compliance dashboard: current vs previous period totals,
    deltas, daily series for sparklines, and distinct brand count."""
    from datetime import timedelta
    days = max(7, min(90, days))
    today = datetime.now(timezone.utc).date()
    cur_start = today - timedelta(days=days - 1)
    prev_start = cur_start - timedelta(days=days)

    def base(extra: dict | None = None) -> dict:
        q = dict(extra or {})
        cities = [c.strip() for c in str(city or "all").split(",") if c.strip() and c.strip().lower() != "all"]
        if cities:
            q["city"] = {"$in": cities}
        brand_list = [b.strip() for b in str(brands or "all").split(",") if b.strip() and b.strip().lower() != "all"]
        if brand_list:
            q["brand"] = {"$in": brand_list}
        return q

    cat_list = [c.strip() for c in str(categories or "all").split(",") if c.strip() and c.strip().lower() != "all"]

    def in_category(doc: dict) -> bool:
        return not cat_list or _product_category(doc.get("product")) in cat_list

    # Reuse the filtered rows for daily counts, including category filters.
    # Dates are persisted as UTC ISO strings, so midnight boundaries are shared.
    dates = [cur_start + timedelta(days=i) for i in range(days)]
    daily = {day.isoformat(): [0, 0] for day in dates}

    def period(start, end, *, collect_daily=False):
        query = base({"date": {"$gte": start.isoformat(), "$lt": end.isoformat()}})
        fields = {"_id": 0, "status": 1, "brand": 1, "product": 1, "date": 1}
        total = viol = comp = 0
        seen_brands = set()
        for row in _scans().find(query, fields):
            if not in_category(row):
                continue
            flagged = row.get("status") == "NON-COMPLIANT"
            total += 1
            viol += flagged
            comp += row.get("status") == "COMPLIANT"
            if row.get("brand"):
                seen_brands.add(row["brand"])
            if collect_daily:
                bucket = daily.get(row["date"][:10])
                if bucket is not None:
                    bucket[0] += 1
                    bucket[1] += flagged
        return {"total": total, "violations": viol, "compliant": comp, "brands": len(seen_brands),
                "rate": round(100.0 * comp / total, 1) if total else 0.0}

    cur = period(cur_start, today + timedelta(days=1), collect_daily=True)
    prev = period(prev_start, cur_start)

    def pct(a, b):
        # No baseline (fresh database) → null so the UI shows "—" instead of junk %.
        if not b:
            return None
        return round(100.0 * (a - b) / b, 1)

    labels = [day.strftime("%d %b") for day in dates]
    scans = [counts[0] for counts in daily.values()]
    viols = [counts[1] for counts in daily.values()]
    return {"days": days, "current": cur, "previous": prev,
            "delta": {"total": pct(cur["total"], prev["total"]),
                      "violations": pct(cur["violations"], prev["violations"]),
                      "rate": round(cur["rate"] - prev["rate"], 1) if cur["total"] and prev["total"] else None,
                      "brands": pct(cur["brands"], prev["brands"])},
            "series": {"labels": labels, "scans": scans, "violations": viols}}

def get_dashboard_trends(days: int = 7) -> dict:
    from datetime import timedelta
    days = max(1, min(30, days))
    today = datetime.now(timezone.utc).date()
    labels, comp, noncomp = [], [], []
    for i in range(days - 1, -1, -1):
        day = today - timedelta(days=i)
        day_str = day.isoformat()
        labels.append(day.strftime("%d %b"))
        comp.append(_scans().count_documents({"date": {"$gte": day_str, "$lt": (day + timedelta(days=1)).isoformat()}, "status": "COMPLIANT"}))
        noncomp.append(_scans().count_documents({"date": {"$gte": day_str, "$lt": (day + timedelta(days=1)).isoformat()}, "status": "NON-COMPLIANT"}))
    return {"labels": labels, "compliant": comp, "non_compliant": noncomp}
