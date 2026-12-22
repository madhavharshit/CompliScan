from __future__ import annotations
import json, hashlib, shutil, uuid, re
from asyncio import to_thread
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import cv2
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from . import db, evidence_store, visual_identity
from .barcodes import read_codes
from .logos import wordmark
from .identity_support import apply_wordmark
from .catalogue_comparison import compare_catalogue, compare_recapture
from .open_food_facts import Catalogue
from .adaptive import readings
from .regions import apply_regions, capture_regions
from .tiles import apply_tiles, capture_tiles
from .ink import apply_ink, capture_ink
from .detector import detect
from .preprocessing import apply_corrected, capture_corrected
from .preview import preview_declarations, recognize_reduced
from . import storage as cloud_store
from .compliance import correct_declaration, evaluate, load_rules, reassess
from .config import CLOUD_APP, RULES_PATH, RUN_DIR, STATIC_DIR, UPLOAD_DIR, OFF_CACHE, OFF_MODE, SMALL_PRINT_ENABLED
from .evidence import annotate
from .declarations.extractor import extract_fields
from .declarations.gemini import GeminiSemanticResolver
from .finetuneocr import PROVIDER_NAME as OCR_PROVIDER_NAME, recognize_image as recognize_via_ocr_service, service_health as ocr_service_health
from .ocr import MAX_UPLOAD_BYTES, image_quality, prepare_upload, assess_readability

app = FastAPI(title="CompliScan", version="0.2.0")
catalogue = Catalogue(OFF_CACHE, OFF_MODE)
# Cloud frontend uses same-origin rewrites, including the evidence cookie.
if not CLOUD_APP:
    from fastapi.middleware.cors import CORSMiddleware
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
else:
    from asyncio import Lock
    cv2.setNumThreads(1)
    scan_slot = Lock()
    from pymongo.errors import PyMongoError

    @app.exception_handler(PyMongoError)
    async def storage_error(request, exc):
        return JSONResponse({"detail": "Storage unavailable. Check History before retrying."}, 503)

    from functools import lru_cache
    from time import monotonic
    from collections import deque

    @lru_cache(maxsize=1024)
    def login_attempts(host):
        return deque(maxlen=15)

    def login_allowed(host):
        times = login_attempts(host)
        now = monotonic()
        if len(times) == times.maxlen and now - times[0] < 60:
            return False
        times.append(now)
        return True

    @app.middleware("http")
    async def cloud_limits(request, call_next):
        if request.method == "POST" and request.url.path.rstrip("/") == "/api/auth/login":
            if not login_allowed(request.client.host if request.client else "unknown"):
                return JSONResponse({"detail": "Too many attempts. Try again in a minute."}, 429)

        if request.method in {"POST", "PATCH"}:
            length = request.headers.get("content-length", "")
            if not length.isdecimal() or len(length) > 9 or int(length) > 12 * 1024 * 1024:
                return JSONResponse({"detail": "Request exceeds 12 MB or lacks length"}, 413)
            if request.url.path.rstrip("/").endswith(("/scan", "/recapture", "/preview")):
                if scan_slot.locked():
                    return JSONResponse({"detail": "Scanner busy. Retry shortly."}, 429)
                async with scan_slot:
                    return _no_cache(await call_next(request))
        response = await call_next(request)
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "private, no-store"
        return response

    @app.get("/ready", include_in_schema=False)
    def ready():
        if not ocr_service_health()["reachable"]:
            raise HTTPException(503, "OCR unavailable")
        db._client().admin.command("ping")
        return {"ready": True}


class NoCacheStaticFiles(StaticFiles):
    """Frontend JS/CSS changes between releases — always revalidate so phones
    never run a stale scanner/dashboard."""
    async def get_response(self, path: str, scope) -> Response:
        # Bookmarked HTML files must use the same sign-in mode as public routes.
        if CLOUD_APP and scope["method"] in {"GET", "HEAD"} and path in {
            "landing.html", "index.html", "supervise/index.html"
        }:
            return await to_thread(_page, path)
        resp = await super().get_response(path, scope)
        resp.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        resp.headers["Pragma"] = "no-cache"
        resp.headers["Expires"] = "0"
        return resp

app.mount("/static", NoCacheStaticFiles(directory=str(STATIC_DIR)), name="static")

@app.on_event("startup")
def _db_startup():
    try:
        db.init_db()
    except Exception as e:
        if CLOUD_APP:
            raise RuntimeError("Cannot initialize cloud database. Check Atlas and Render configuration.") from None
        print(f"[db] startup retry failed: {e}")

def _tag(request: Request, obj_or_fn) -> Response:
    """ETag/304 for heavy list GETs. When the client's cached copy is current
    (no data mutations since), the expensive query never even runs."""
    if CLOUD_APP:
        # Process-local version counters can repeat after Render restarts.
        value = obj_or_fn() if callable(obj_or_fn) else obj_or_fn
        return _no_cache(Response(json.dumps(value, default=str), media_type="application/json"))
    etag = 'W/"' + hashlib.sha1((request.headers.get("authorization", "") + str(db.data_version()) + request.url.path + request.url.query).encode()).hexdigest()[:24] + '"'
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers={"ETag": etag, "Cache-Control": "private, no-cache", "Vary": "Authorization"})
    obj = obj_or_fn() if callable(obj_or_fn) else obj_or_fn
    body = json.dumps(obj, separators=(",", ":"), default=str).encode()
    return Response(content=body, media_type="application/json", headers={"ETag": etag, "Cache-Control": "private, no-cache", "Vary": "Authorization"})


def _no_cache(resp):
    resp.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    resp.headers["Pragma"] = "no-cache"
    resp.headers["Expires"] = "0"
    return resp

def _page(filename: str):
    html = (STATIC_DIR / filename).read_text(encoding="utf-8")
    if CLOUD_APP:
        html = html.replace("<body>", "<body data-cloud>")
    return _no_cache(HTMLResponse(html))


@app.get("/", response_class=HTMLResponse, include_in_schema=False)
@app.get("/login", response_class=HTMLResponse, include_in_schema=False)
def login_page():
    return _page("landing.html")

@app.get("/inspect", response_class=HTMLResponse)
def inspect():
    return _page("index.html")

@app.get("/supervise", response_class=HTMLResponse)
def supervise():
    return _page("supervise/index.html")

@app.get("/api/health")
def health():
    return {"status":"ok", "ocr_service":ocr_service_health(), "rule_set":load_rules(RULES_PATH)}

# ============================================================
# Auth — single login page, role-routed to /inspect or /supervise
# ============================================================
def session_from_header(authorization: str = Header("")) -> dict:
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not signed in")
    sess = db.get_session(authorization[7:].strip())
    if not sess:
        raise HTTPException(status_code=401, detail="Session expired — please sign in again")
    return sess

def require_roles(*roles: str):
    def dep(sess: dict = Depends(session_from_header)) -> dict:
        if sess["role"] != "admin" and sess["role"] not in roles:
            raise HTTPException(status_code=403, detail="Not permitted for this role")
        return sess
    return dep

@app.post("/api/auth/login")
def api_login(payload: dict, request: Request, response: Response):
    role = str(payload.get("role", "")).strip()
    user_id = str(payload.get("id", "")).strip()
    secret = str(payload.get("secret", ""))
    if CLOUD_APP and (len(secret) > 256 or len(user_id) > 48):
        raise HTTPException(401, "Invalid credentials")
    try:
        if role == "officer":
            identity = db.verify_officer(user_id, secret)
            if not identity:
                raise HTTPException(status_code=401, detail="Invalid officer credentials" if CLOUD_APP else "Officer ID and name do not match our records")
        elif role == "supervisor":
            row = db.verify_supervisor(user_id, secret)
            if not row:
                raise HTTPException(status_code=401, detail="Supervisor ID or password is incorrect")
            identity = row
            role = identity.pop("role", "supervisor")
        else:
            raise HTTPException(status_code=400, detail="Unknown role")
        token = db.create_session(identity["id"], role, identity.pop("auth_version", 0))
        _evidence_cookie(response, request, token)
        return {"status": "ok", "token": token, "role": role, **identity}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Sign-in service unavailable") from exc

@app.get("/api/auth/me")
def api_me(request: Request, response: Response, sess: dict = Depends(session_from_header)):
    _evidence_cookie(response, request, request.headers["authorization"][7:].strip())
    return {"status": "ok", **sess}

@app.post("/api/auth/logout")
def api_logout(response: Response, sess: dict = Depends(session_from_header), authorization: str = Header("")):
    db.delete_session(authorization[7:].strip())
    response.delete_cookie("inspection_session", path="/files")
    return {"status": "ok"}

@app.post("/api/auth/change-password")
def api_change_password(payload: dict, sess: dict = Depends(require_roles("supervisor"))):
    new = payload.get("new", "")
    if not db.valid_password(new):
        raise HTTPException(400, "Choose a password with 8 to 256 characters.")
    if not db.change_supervisor_password(sess["user_id"], str(payload.get("current", "")), new):
        raise HTTPException(status_code=401, detail="Current password is incorrect")
    return {"status": "ok"}

@app.post("/api/preview")
def preview_photo(image: UploadFile = File(...), sess: dict = Depends(require_roles("officer"))):
    """Read one optional preview. Never create, amend or submit an inspection."""
    return _no_cache(JSONResponse(preview_declarations(image.file)))


def _validate_photos(files, views):
    if CLOUD_APP and len(files) > 2:
        raise HTTPException(422, "Cloud app supports two photos per upload")
    if len(files) > 6:
        raise HTTPException(422, "At most six photos per upload")
    if views is not None and (len(views) != len(files) or any(
        view not in {"front", "back", "left", "right", "top", "bottom", "unknown"}
        for view in views
    )):
        raise HTTPException(422, "Supply one valid package view per photo")


def _process_photos(files, views, run_id, upload_dir, out_dir, *, batch="", previous=(),
                    adaptive_ocr=False, region_ocr=False, preprocess_ocr=False, detector_ocr=False,
                    tiled_ocr=False):
    if CLOUD_APP and detector_ocr:
        raise HTTPException(422, "YOLO is unavailable on the cloud service")
    prefix = f"{batch}_" if batch else ""
    seen = {im.get("sha256") for im in previous}
    codes = {code for im in previous for code in im.get("barcodes", {}).get("ean13", [])}
    image_results, warnings = [], []
    for idx, upload in enumerate(files, start=1):
        try:
            # Single decode point: EXIF orientation, HEIC and size validation
            # happen here so every later stage sees normalized pixels.
            contents = upload.file.read(MAX_UPLOAD_BYTES + 1)
            digest = hashlib.sha256(contents).hexdigest()
            if batch and digest in seen:
                warnings.append("Duplicate photo skipped.")
                continue
            source_path, image = prepare_upload(contents, upload.filename or ".jpg", upload_dir, idx)
        except ValueError as exc:
            warnings.append(f"{upload.filename}: {exc}"); continue
        quality = image_quality(image)
        if quality["decision"] == "RETAKE_REQUIRED":
            warnings.append(f"{upload.filename}: {quality['guidance']}")
            continue
        barcodes = read_codes(image)
        codes.update(barcodes.get("ean13", []))
        if batch and len(codes) > 1:
            raise HTTPException(422, "Different EAN-13 detected. Use photos of the same package.")
        image_id = f"image_{prefix}{idx}"
        try:
            boxes = recognize_via_ocr_service(image, upload.filename or ".jpg", image_id)
        except RuntimeError as exc:
            warnings.append(f"{upload.filename}: {exc}"); continue
        used_backend = OCR_PROVIDER_NAME
        extra = {}
        if preprocess_ocr:
            extra.update(capture_corrected(image, image_id))
            if extra["preprocessing"]["status"] == "unavailable":
                warnings.append(f"Photo {idx}: image correction unavailable. Original readings retained.")
        if adaptive_ocr:
            try:
                reduced, size = recognize_reduced(image, image_id)
                extra.update(preview_boxes=reduced, preview_size=list(size))
            except (RuntimeError, ValueError, OSError, cv2.error):
                extra["adaptive_ocr"] = {"status": "unavailable"}
                warnings.append(f"Photo {idx}: preview unavailable. Used full OCR.")
        resolver = GeminiSemanticResolver()
        view = views[idx - 1] if views else None
        logo = wordmark(image, front=view == "front")
        if logo:
            extra["wordmark"] = logo
        if view == "front":
            roles = visual_identity.rank(image, boxes, extra.get("preview_boxes", ()),
                                         extra.get("preview_size"))
            if roles:
                extra["line_roles"] = roles
        if detector_ocr:
            extra["detector"] = detect(image, supplement=SMALL_PRINT_ENABLED)
            if extra["detector"]["status"] == "unavailable":
                warnings.append(f"Photo {idx}: YOLO unavailable. Earlier readings retained.")
            elif (extra["detector"]["status"] == "partial"
                  or extra["detector"].get("small_print", {}).get("status") == "unavailable"):
                warnings.append(f"Photo {idx}: one detector unavailable. Earlier readings retained.")
        if "preview_boxes" in extra or "corrected_boxes" in extra or region_ocr or detector_ocr or tiled_ocr:
            photo = dict(boxes=boxes, quality=quality, image_id=image_id, view=view, **extra)
            fields, comparison = readings(photo)
            if comparison:
                extra["adaptive_ocr"] = comparison
            if region_ocr or detector_ocr:
                plans, raw = capture_regions(image, photo, fields, use_context=region_ocr)
                fields, audit = apply_regions(fields, dict(regions=plans, region_boxes=raw))
                extra.update(regions=audit, region_boxes=raw)
                if any(region["status"] == "unavailable" for region in audit.values()):
                    warnings.append(f"Photo {idx}: some regions could not be read. Earlier readings retained.")
            if "corrected_boxes" in extra:
                fields, corrected = apply_corrected(fields, photo)
                extra["preprocessing"]["fields"] = corrected
            if tiled_ocr:
                captures = capture_tiles(image, image_id, fields)
                if captures:
                    fields, audit = apply_tiles(fields, {**photo, **captures})
                    extra.update(captures, small_print=audit)
                    if any("size" not in plan for plan in captures["tiles"].values()):
                        warnings.append(f"Photo {idx}: some tiles unavailable. Earlier readings retained.")
                extra.update(capture_ink(image, {**photo, **captures}))
                fields, extra["ink"] = apply_ink(fields, {**photo, **extra})
                if any("size" not in plan for plan in extra["ink_regions"].values()):
                    warnings.append(f"Photo {idx}: stamp reread unavailable. Earlier readings retained.")
            # Optional semantic hints remain display-only and cannot replace OCR.
            if resolver.enabled:
                for key, hint in extract_fields(boxes, resolver).items():
                    if not key.startswith("_") and not fields[key]["detected"] and hint["detected"]:
                        fields[key] = hint
        else:
            fields = apply_wordmark(extract_fields(boxes, resolver),
                                    {"boxes": boxes, "image_id": image_id, **extra})
        quality["readability"] = assess_readability(image, boxes)
        seen.add(digest)
        original_name = f"original_{prefix}{idx}{source_path.suffix}"
        shutil.copy2(source_path, out_dir / original_name)
        annotated_name = f"annotated_{prefix}{idx}.jpg"
        annotate(source_path, boxes, out_dir/annotated_name, fields)
        if not (out_dir / annotated_name).is_file():
            raise HTTPException(500, "Could not save annotated photo.")
        image_results.append({"filename": upload.filename, "image_id": image_id,
                              "backend": used_backend, "quality": quality, "boxes": boxes,
                              "fields": fields, "original_url": f"/files/{run_id}/{original_name}",
                              "annotated_url": f"/files/{run_id}/{annotated_name}",
                              "view": view,
                              "barcodes": barcodes, "sha256": digest, **extra})
    # Resolve all views together. Never use a proposal as another view's anchor.
    revised = [visual_identity.refine(photo, image_results) for photo in image_results]
    for photo, fields in zip(image_results, revised):
        photo["fields"] = fields
    # Validate the entire batch before sending any photos to shared storage.
    if not CLOUD_APP and cloud_store.is_cloudinary_enabled():
        for item in image_results:
            for key in ("original_url", "annotated_url"):
                name = Path(item[key]).name
                item[key] = cloud_store.upload_image(out_dir / name, run_id, name) or item[key]
    return image_results, warnings


GROUPED_BOXES = ("region_boxes", "tile_boxes", "ink_boxes")
RAW_BOXES = ("boxes", "preview_boxes", "corrected_boxes", *GROUPED_BOXES)


def _stored_image(image):
    return {k: v for k, v in image.items() if k not in RAW_BOXES}


def _serialize_images(image_results):
    serialized = []
    for item in image_results:
        raw = {}
        for key in RAW_BOXES:
            if key not in item:
                continue
            if key in GROUPED_BOXES:
                raw[key] = {k: [b.to_dict() for b in boxes] for k, boxes in item[key].items()}
            else:
                raw[key] = [b.to_dict() for b in item[key]]
        serialized.append({
            **item, **raw,
            "fields": {k: v for k, v in item["fields"].items() if not k.startswith("_")},
        })
    return serialized


def _scan_workspace():
    if CLOUD_APP:
        with TemporaryDirectory() as folder:
            yield Path(folder)
    else:
        yield None


@app.post("/api/scan")
def scan(
    files: list[UploadFile] = File(...),
    views: list[str] | None = Form(None),
    compare_food: bool = Form(False),
    adaptive_ocr: bool = Form(False),
    region_ocr: bool = Form(False),
    tiled_ocr: bool = Form(False),
    detector_ocr: bool = Form(False),
    preprocess_ocr: bool = Form(False),
    backend: str = Form("paddle"),
    city: str = Form("Unknown"),
    lat: str = Form(""),
    lng: str = Form(""),
    parent_run_id: str = Form(""),
    workspace: Path | None = Depends(_scan_workspace),
    sess: dict = Depends(require_roles("officer", "supervisor")),
):
    # FastAPI dispatches a sync handler to its worker pool. OCR uses blocking HTTP.
    _validate_photos(files, views)
    if parent_run_id.strip():
        _inspection(parent_run_id.strip(), sess, allow_assignee=True)
    run_id = uuid.uuid4().hex[:12]
    if CLOUD_APP:
        upload_dir, out_dir = workspace / "uploads", workspace / "results"
    else:
        upload_dir, out_dir = UPLOAD_DIR/run_id, RUN_DIR/run_id
    upload_dir.mkdir(parents=True, exist_ok=True); out_dir.mkdir(parents=True, exist_ok=True)
    image_results, warnings = _process_photos(files, views, run_id, upload_dir, out_dir,
                                              adaptive_ocr=adaptive_ocr, region_ocr=region_ocr,
                                              preprocess_ocr=preprocess_ocr, detector_ocr=detector_ocr,
                                              tiled_ocr=tiled_ocr)
    if not image_results:
        return {"error": "No readable images were uploaded.", "warnings": warnings}
    rules = load_rules(RULES_PATH)
    compliance = evaluate(image_results, rules)
    response = {"inspection_id":f"LM-{run_id.upper()}", "backend_requested":backend, "rule_set_id":rules["rule_set_id"], "disclaimer":rules["disclaimer"], "legal_notice":rules.get("legal_notice"), "warnings":warnings, "images":[], "compliance":compliance}
    response["images"] = _serialize_images(image_results)
    if len({code for im in image_results for code in im["barcodes"].get("ean13", [])}) > 1:
        warnings.append("Different EAN-13 codes detected. Check that all photos show the same product.")
    (out_dir/"result.json").write_text(json.dumps(response, indent=2, ensure_ascii=False))
    # The authoritative assessment remains separate from immutable OCR snapshots.
    if compare_food:
        response["catalogue"] = compare_catalogue(image_results, compliance["fields"], catalogue)
    response["revision"] = 0
    response["run_id"] = run_id
    response["result_file"] = f"/files/{run_id}/result.json"

    # ---- shared database: attribution comes from the signed-in session ----
    officer_id = sess["user_id"]
    officer_name = sess.get("name") or officer_id
    if not CLOUD_APP:
        db.upsert_officer(officer_id, officer_name, sess.get("dept") or "Legal Metrology Department")
    try:
        lat_f = float(lat) if str(lat).strip() not in ("", "None") else None
        lng_f = float(lng) if str(lng).strip() not in ("", "None") else None
    except ValueError:
        lat_f, lng_f = None, None
    # If the phone couldn't reverse-geocode, derive city server-side so the
    # heatmap can still group by region.
    city_val = (city or "").strip() or "Unknown"
    if CLOUD_APP:
        lat_f = lng_f = None
    if city_val == "Unknown" and lat_f is not None and lng_f is not None:
        try:
            import urllib.request, json as _json
            with urllib.request.urlopen(
                f"https://nominatim.openstreetmap.org/reverse?format=json&lat={lat_f}&lon={lng_f}&zoom=10&addressdetails=1",
                timeout=4) as _r:
                _addr = _json.loads(_r.read()).get("address", {})
                city_val = _addr.get("city") or _addr.get("town") or _addr.get("village") or _addr.get("county") or city_val
        except Exception:
            pass
    comp_fields = compliance.get("fields", {}) or {}
    overall_status = compliance.get("overall_status", "REVIEW")
    summary = compliance.get("summary", {}) or {}
    has_conflict = bool(compliance.get("conflicts"))
    # Auto-priority follow-up: NON-COMPLIANT always opens, REVIEW opens low.
    auto_fu = db.auto_followup_for_scan(
        overall_status, failed=summary.get("failed", 0),
        review=summary["review"] + summary["not_assessable"], has_conflict=has_conflict,
        officer_id=officer_id, officer_name=officer_name)
    parent_clean = (parent_run_id or "").strip() or None
    record = {
        "run_id": run_id,
        "inspection_id": response["inspection_id"],
        "officer_id": officer_id or None,
        "officer_name": officer_name,
        "date": datetime.now(timezone.utc).isoformat(),
        **db.identity_summary(comp_fields),
        "city": city_val,
        "lat": lat_f,
        "lng": lng_f,
        "status": overall_status,
        "passed": summary.get("passed", 0),
        "failed": summary.get("failed", 0),
        "review": summary["review"] + summary["not_assessable"],
        "not_assessable": summary.get("not_assessable", 0),
        "image_count": len(response["images"]),
        "parent_run_id": parent_clean,
        "follow_up": auto_fu,
        # Persist slim result in MongoDB so Cloudinary images survive ephemeral disk
        "result": {
            "revision": 0, "corrections": [], "rule_set_id": rules["rule_set_id"],
            "run_id": run_id, "result_file": response["result_file"],
            "inspection_id": response["inspection_id"],
            "disclaimer": response["disclaimer"],
            "legal_notice": response.get("legal_notice"),
            "warnings": response["warnings"],
            **({"catalogue": response["catalogue"]} if compare_food else {}),
            "compliance": compliance,
            "images": [_stored_image(im) for im in response["images"]],
        },
        "has_result": 1,
    }
    if CLOUD_APP:
        evidence_store.commit(run_id, out_dir, image_results, "result.json",
                              lambda session: db.insert_scan(record, session=session))
    else:
        db.insert_scan(record)
    # If this scan is a re-visit, move the parent follow-up to IN_PROGRESS.
    if parent_clean:
        try:
            db.mark_parent_in_progress(parent_clean, run_id, sess["user_id"])
        except Exception:
            pass
    response["follow_up"] = auto_fu
    response["parent_run_id"] = parent_clean
    return response

def _inspection(run_id: str, sess: dict, allow_assignee: bool = False) -> dict:
    row = db.get_scan(run_id)
    if not row:
        raise HTTPException(404, "Inspection not found")
    assigned = (row.get("follow_up") or {}).get("assignee_officer_id")
    if (sess["role"] not in ("admin", "supervisor") and row.get("officer_id") != sess["user_id"]
            and not (allow_assignee and assigned == sess["user_id"])):
        raise HTTPException(403, "Inspection access denied")
    return row


def _evidence_cookie(response, request, token):
    # Same-origin <img> requests cannot set the normal Authorization header.
    response.set_cookie("inspection_session", token, path="/files", httponly=True,
                        secure=CLOUD_APP or request.url.scheme == "https", samesite="strict")


def _current_result(row):
    result = row.get("result")
    if not result:
        raise HTTPException(404, "Inspection result unavailable")
    return result


@app.get("/files/{run_id}/{filename}")
def local_evidence(run_id: str, filename: str, request: Request):
    token = request.cookies.get("inspection_session", "")
    auth = request.headers.get("authorization") or ("Bearer " + token if token else "")
    sess = session_from_header(auth)
    if not re.fullmatch(r"[A-Za-z0-9_-]+", run_id):
        raise HTTPException(404, "Invalid inspection")
    row = _inspection(run_id, sess, allow_assignee=True)
    if filename == "result.json":
        return _no_cache(JSONResponse(_current_result(row)))
    if not re.fullmatch(r"(?:original|annotated)_(?:[0-9a-f]{32}_)?\d+\.(?:jpg|jpeg|png|webp|bmp)", filename):
        raise HTTPException(404, "Invalid evidence")
    url = f"/files/{run_id}/{filename}"
    images = _current_result(row).get("images", [])
    path = RUN_DIR / run_id / filename
    if not any(url in (im.get("original_url"), im.get("annotated_url")) for im in images):
        raise HTTPException(404, "Evidence unavailable")
    if CLOUD_APP:
        from mimetypes import guess_type
        return _no_cache(Response(evidence_store.read(run_id, filename),
                                  media_type=guess_type(filename)[0] or "application/octet-stream",
                                  headers={"X-Content-Type-Options": "nosniff"}))
    if not path.is_file():
        raise HTTPException(404, "Evidence unavailable")
    return _no_cache(FileResponse(path))


@app.post("/api/inspection/{run_id}/verify-field")
def verify_field(run_id: str, payload: dict, sess: dict = Depends(require_roles("officer", "supervisor"))):
    row = _inspection(run_id, sess)
    result = _current_result(row)
    revision = result.get("revision", 0)
    if row.get("submitted") or payload.get("revision") != revision:
        raise HTTPException(409, "Inspection submitted or changed. Reload the inspection.")
    key = str(payload.get("field", "")).strip()
    try:
        assessment, event = correct_declaration(
            result, load_rules(RULES_PATH), key, payload.get("value"), sess["user_id"], db.now_iso())
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if not db.save_assessment(row, assessment, event):
        raise HTTPException(409, "Inspection changed. Reload before editing.")
    return {"status": "ok", "revision": revision + 1, "compliance": assessment,
            "field": assessment["fields"][key]}


def _with_boxes(run_id, result):
    """Restore optional OCR overlays by photo ID, never by upload position."""
    if not re.fullmatch(r"[A-Za-z0-9_-]+", run_id):
        return result
    files = ["result.json"]
    for event in result.get("recaptures", []):
        batch = event["batch"]
        if re.fullmatch(r"[0-9a-f]{32}", batch):
            files.append(f"result_{batch}.json")
    boxes = {}
    for filename in files:
        try:
            raw = (evidence_store.snapshot(run_id, filename) if CLOUD_APP
                   else json.loads((RUN_DIR / run_id / filename).read_text()))
            if raw.get("inspection_id") == result.get("inspection_id"):
                for image in raw.get("images", []):
                    boxes[image["image_id"]] = {k: image[k] for k in RAW_BOXES if k in image}
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
            if CLOUD_APP:
                raise HTTPException(503, "Could not restore the OCR record.") from exc
    return {**result, "images": [{**im, "boxes": [], **boxes.get(im.get("image_id"), {})}
                                 for im in result.get("images", [])]}


@app.get("/api/result/{run_id}")
def get_result(run_id: str, sess: dict = Depends(require_roles("officer", "supervisor"))):
    row = _inspection(run_id, sess, allow_assignee=True)
    return _no_cache(JSONResponse(_with_boxes(run_id, _current_result(row))))


@app.post("/api/inspection/{run_id}/recapture")
def recapture(run_id: str, revision: int = Form(...), target: str = Form(...),
              files: list[UploadFile] = File(...), views: list[str] | None = Form(None),
              adaptive_ocr: bool = Form(False),
              region_ocr: bool = Form(False),
              tiled_ocr: bool = Form(False),
              detector_ocr: bool = Form(False),
              preprocess_ocr: bool = Form(False),
              sess: dict = Depends(require_roles("officer"))):
    row = _inspection(run_id, sess)
    result = _current_result(row)
    rules = load_rules(RULES_PATH)
    previous = result.get("compliance", {})
    images = result.get("images", [])
    if row.get("submitted") or result.get("revision") != revision:
        raise HTTPException(409, "Inspection submitted or changed. Reopen it from History.")
    if (not re.fullmatch(r"[A-Za-z0-9_-]+", run_id) or result.get("run_id") != run_id
            or previous.get("rule_set_id") != rules["rule_set_id"] or not images):
        raise HTTPException(409, "This inspection requires a fresh scan.")
    if target != "package" and target not in {check["id"] for check in previous["checks"]}:
        raise HTTPException(422, "Unknown recapture target.")
    _validate_photos(files, views)
    if len(images) + len(files) > 12:
        raise HTTPException(422, "At most twelve photos including recaptures.")

    # Distinct filenames even if two requests race for the same revision.
    batch = uuid.uuid4().hex
    folder = RUN_DIR / run_id
    if not CLOUD_APP:
        folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=None if CLOUD_APP else folder) as staging:
        work = Path(staging)
        additions, warnings = _process_photos(files, views, run_id, work / "uploads", work,
                                              batch=batch, previous=images, adaptive_ocr=adaptive_ocr,
                                              region_ocr=region_ocr, preprocess_ocr=preprocess_ocr,
                                              detector_ocr=detector_ocr, tiled_ocr=tiled_ocr)
        if not additions:
            raise HTTPException(422, warnings[0] if warnings else "No readable photos.")
        assessment = reassess(previous, images, additions, rules, target)
        serialized = _serialize_images(additions)
        extra = [_stored_image(im) for im in serialized]
        event = {
            "batch": batch, "by": sess["user_id"], "at": db.now_iso(), "revision": revision + 1,
            "target": target, "image_ids": [im["image_id"] for im in extra],
            "previous_assessment": previous, "status": assessment["overall_status"],
            "warnings": warnings,
        }
        if (result.get("catalogue") or {}).get("status") == "found":
            event["comparisons"] = compare_recapture(result, additions)
        raw = {"inspection_id": result["inspection_id"], "images": serialized}
        (work / f"result_{batch}.json").write_text(json.dumps(raw, ensure_ascii=False))
        def append(**options):
            if not db.save_recapture(row, assessment, extra, warnings, event, **options):
                raise HTTPException(409, "Inspection changed. Reopen it from History.")

        if CLOUD_APP:
            evidence_store.commit(run_id, work, additions, f"result_{batch}.json",
                                  lambda session: append(session=session))
        else:
            paths = [path.rename(folder / path.name) for path in work.iterdir() if path.is_file()]
            try:
                append()
            except HTTPException:
                for path in paths:
                    path.unlink(missing_ok=True)
                raise
    updated = {**result, "images": images + extra, "compliance": assessment, "revision": revision + 1,
               "warnings": result.get("warnings", []) + warnings,
               "recaptures": result.get("recaptures", []) + [event],
               "follow_up": row.get("follow_up"), "parent_run_id": row.get("parent_run_id")}
    return _no_cache(JSONResponse(_with_boxes(run_id, updated)))


def _flag_scan(run_id: str, sess: dict, column: str) -> dict:
    if column not in ("report_generated", "submitted"):
        raise HTTPException(status_code=400, detail="Unknown flag")
    row = db.get_scan(run_id)
    if not row:
        raise HTTPException(status_code=404, detail="Inspection not found")
    if sess["role"] == "officer" and row.get("officer_id") != sess["user_id"]:
        raise HTTPException(status_code=403, detail="Not your inspection")
    try:
        return db.flag_scan(run_id, column)
    except RuntimeError:
        raise HTTPException(status_code=404, detail="Inspection not found")
    except Exception:
        raise HTTPException(status_code=500, detail="Failed to update scan")

@app.post("/api/inspection/{run_id}/report")
def api_mark_report(run_id: str, sess: dict = Depends(require_roles("officer", "supervisor"))):
    """Officer generated the PDF report — visible on the supervisor dashboard."""
    return _flag_scan(run_id, sess, "report_generated")

@app.post("/api/inspection/{run_id}/submit")
def api_mark_submitted(run_id: str, sess: dict = Depends(require_roles("officer", "supervisor"))):
    """Officer submitted the case to their supervisor."""
    return _flag_scan(run_id, sess, "submitted")


# ============================================================
# Follow-up pipeline — Standard scope
# ============================================================
def _check_followup_permission(row: dict, sess: dict, action: str) -> None:
    action = (action or "").lower()
    if sess["role"] in ("admin", "supervisor"):
        return
    # Officer rules: case work happens on their own / assigned reports only.
    fu = row.get("follow_up") or {}
    if action in ("accept", "note", "record_outcome", "add_note"):
        if fu.get("assignee_officer_id") != sess["user_id"] and row.get("officer_id") != sess["user_id"]:
            raise HTTPException(status_code=403, detail="Not assigned to you")
        return
    if action in ("resolve",):
        if fu.get("assignee_officer_id") != sess["user_id"] and row.get("officer_id") != sess["user_id"]:
            raise HTTPException(status_code=403, detail="Not your follow-up")
        return
    raise HTTPException(status_code=403, detail="Only supervisor can perform this action")


@app.post("/api/inspection/{run_id}/followup")
def api_followup(run_id: str, payload: dict, sess: dict = Depends(require_roles("officer", "supervisor"))):
    action = str(payload.get("action", "")).lower().strip()
    row = db.get_scan(run_id)
    if not row:
        raise HTTPException(status_code=404, detail="Inspection not found")
    try:
        _check_followup_permission(row, sess, action)
    except HTTPException:
        raise
    assignee_id = str(payload.get("assignee_id", "") or payload.get("assignee", "")).strip() or None
    assignee_name = str(payload.get("assignee_name", "") or "").strip() or None
    if assignee_id and not assignee_name:
        try:
            from .db import _officers as _off
            orow = _off().find_one({"_id": assignee_id})
            if orow:
                assignee_name = orow.get("name") or assignee_id
        except Exception:
            assignee_name = assignee_id
    try:
        if action in db.CASE_ACTIONS:
            fu = db.case_action(
                run_id, action, sess["user_id"],
                by_name=str(payload.get("by_name", "") or sess.get("name") or sess["user_id"]),
                result=str(payload.get("result", "") or ""),
                amount=payload.get("amount", 0) or 0,
                note=str(payload.get("note", "") or ""),
            )
        else:
            fu = db.update_followup(
                run_id, action, sess["user_id"],
                note=str(payload.get("note", "") or ""),
                assignee_id=assignee_id, assignee_name=assignee_name,
                due_date=str(payload.get("due_date", "") or "") or None,
                priority=str(payload.get("priority", "") or "").lower() or None,
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except RuntimeError:
        raise HTTPException(status_code=404, detail="Inspection not found")
    return {"status": "ok", "follow_up": fu}


@app.get("/api/inspection/{run_id}/revisits")
def api_revisits(run_id: str, sess: dict = Depends(require_roles("officer", "supervisor"))):
    _inspection(run_id, sess, allow_assignee=True)
    return {"revisits": db.get_revisits(run_id)}


# ============================================================
# Officer — per-officer history synced to MongoDB
# ============================================================
@app.get("/api/officer/scans")
def api_officer_scans(request: Request, status: str = "all", q: str = "", limit: int = 200, followup: str = "", sess: dict = Depends(require_roles("officer"))):
    return _tag(request, lambda: {"scans": db.get_officer_scans(sess["user_id"], status, q, limit, followup)})


@app.get("/api/officer/followups")
def api_officer_followups(request: Request, sess: dict = Depends(require_roles("officer"))):
    """Queue assigned to this officer + own scans needing attention."""
    def build():
        assigned = db.list_followups(status="open", assignee=sess["user_id"], limit=200)
        own_open = [s for s in db.get_officer_scans(sess["user_id"], "all", "", 200)
                    if (s.get("follow_up") or {}).get("status") in ("OPEN", "IN_PROGRESS", "OVERDUE", "ESCALATED")
                    and (s.get("follow_up") or {}).get("assignee_officer_id") != sess["user_id"]]
        seen = {s["run_id"] for s in assigned}
        combined = list(assigned) + [s for s in own_open if s["run_id"] not in seen]
        combined.sort(key=lambda s: ((s.get("follow_up") or {}).get("due_date") or "9999",
                                     {"high": 0, "medium": 1, "low": 2}.get((s.get("follow_up") or {}).get("priority", "medium"), 1)))
        return {"followups": combined}
    return _tag(request, build)

@app.get("/api/officer/overview")
def api_officer_overview(sess: dict = Depends(require_roles("officer"))):
    return db.get_officer_overview(sess["user_id"])


@app.get("/api/officer/prefs")
def api_officer_prefs_get(sess: dict = Depends(require_roles("officer"))):
    if sess["role"] == "admin":
        return {"prefs": db.get_supervisor_prefs(sess["user_id"])}
    return {"prefs": db.get_officer_prefs(sess["user_id"])}


@app.post("/api/officer/prefs")
def api_officer_prefs_set(payload: dict, sess: dict = Depends(require_roles("officer"))):
    if sess["role"] == "admin":
        return {"prefs": db.set_supervisor_prefs(sess["user_id"], payload or {})}
    return {"prefs": db.set_officer_prefs(sess["user_id"], payload or {})}


@app.post("/api/auth/prefs")
def api_auth_prefs_set(payload: dict, sess: dict = Depends(session_from_header)):
    """Persist interface prefs (language) for either role."""
    if sess["role"] == "officer":
        return {"prefs": db.set_officer_prefs(sess["user_id"], payload or {})}
    return {"prefs": db.set_supervisor_prefs(sess["user_id"], payload or {})}

@app.get("/api/officer/scans/{run_id}")
def api_officer_scan_detail(run_id: str, sess: dict = Depends(require_roles("officer"))):
    return _inspection(run_id, sess, allow_assignee=True)

# ============================================================
# Supervisor dashboard APIs — same database the officers write to
# ============================================================
@app.get("/api/dashboard/overview")
def api_overview(_sup: dict = Depends(require_roles("supervisor"))):
    return db.get_dashboard_overview()


@app.get("/api/dashboard/trends")
def api_trends(days: int = 7, _sup: dict = Depends(require_roles("supervisor"))):
    return db.get_dashboard_trends(days)


@app.get("/api/dashboard/kpis")
def api_kpis(days: int = 30, city: str = "all", cities: str = "all", brand: str = "all", brands: str = "all", category: str = "all", categories: str = "all", _sup: dict = Depends(require_roles("supervisor"))):
    picked_brands = brands if (brands or "all").lower() != "all" else brand
    picked_cities = cities if (cities or "all").lower() != "all" else city
    picked_cats = categories if (categories or "all").lower() != "all" else category
    return db.get_dashboard_kpis(days, picked_cities, picked_brands, picked_cats)


@app.get("/api/dashboard/scans")
def api_scans(request: Request, status: str = "all", q: str = "", limit: int = 200, followup: str = "", priority: str = "all", _sup: dict = Depends(require_roles("supervisor"))):
    return _tag(request, lambda: {"scans": db.get_scans(status, q, limit, followup, priority)})


@app.get("/api/dashboard/followups")
def api_followups(request: Request, status: str = "open", priority: str = "all", assignee: str = "", q: str = "", limit: int = 200, _sup: dict = Depends(require_roles("supervisor"))):
    return _tag(request, {"followups": db.list_followups(status, priority, assignee, q, limit),
                          "overview": db.get_followup_overview()})


@app.get("/api/dashboard/scans/{run_id}")
def api_scan_detail(run_id: str, _sup: dict = Depends(require_roles("supervisor"))):
    detail = db.get_scan_detail(run_id)
    if not detail:
        return {"error": "Scan not found"}
    # Always compute similar from MongoDB (works even when file missing)
    try:
        brand = detail.get("brand")
        detail["similar"] = [] if not brand or brand == "Unknown brand" else [
            s for s in db.get_scans("NON-COMPLIANT")
            if s.get("brand") == brand and s.get("run_id") != run_id
        ][:5]
    except Exception:
        detail["similar"] = detail.get("similar") or []
    try:
        detail["revisits"] = db.get_revisits(run_id)
    except Exception:
        detail["revisits"] = detail.get("revisits") or []
    return detail


@app.get("/api/dashboard/map-pins")
def api_map_pins(request: Request, _sup: dict = Depends(require_roles("supervisor"))):
    return _tag(request, lambda: {"pins": db.get_map_pins()})


@app.get("/api/dashboard/map-analytics")
def api_map_analytics(days: int = 30, _sup: dict = Depends(require_roles("supervisor"))):
    return db.get_map_analytics(days)


@app.get("/api/dashboard/brands")
def api_brands(limit: int = 10, _sup: dict = Depends(require_roles("supervisor"))):
    return {"brands": db.get_brands(limit)}


@app.get("/api/dashboard/locations")
def api_locations(_sup: dict = Depends(require_roles("supervisor"))):
    return {"locations": db.get_locations()}


@app.get("/api/admin/accounts")
def api_accounts(_admin: dict = Depends(require_roles("admin"))):
    return {"accounts": db.managed_accounts()}


@app.post("/api/admin/supervisors")
def api_supervisor_add(payload: dict, _admin: dict = Depends(require_roles("admin"))):
    uid, name = payload.get("id"), payload.get("name")
    if not isinstance(uid, str) or not re.fullmatch(r"[A-Z0-9_-]{2,48}", uid):
        raise HTTPException(422, "Use 2–48 uppercase letters, numbers, hyphens or underscores for the ID.")
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 100 or set(payload) - {"id", "name", "password"}:
        raise HTTPException(422, "Provide a name, ID and password.")
    try:
        db.add_supervisor(uid, name.strip(), payload.get("password"))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"status": "ok", "id": uid}


@app.patch("/api/admin/supervisors/{uid}")
def api_supervisor_update(uid: str, payload: dict, _admin: dict = Depends(require_roles("admin"))):
    try:
        found = db.update_supervisor(uid, payload)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if not found:
        raise HTTPException(404, "Supervisor not found")
    return {"status": "ok"}


@app.get("/api/dashboard/officers")
def api_officers(_sup: dict = Depends(require_roles("supervisor"))):
    return {"officers": db.get_officers()}


@app.post("/api/dashboard/officers")
def api_officer_add(payload: dict, _sup: dict = Depends(require_roles("supervisor"))):
    officer_id = str(payload.get("id", "") or payload.get("employee_id", "")).strip()
    name = str(payload.get("name", "")).strip()
    if not officer_id:
        return {"error": "Officer ID is required"}
    if CLOUD_APP and not re.fullmatch(r"[A-Z0-9_-]{2,48}", officer_id):
        raise HTTPException(422, "Use 2–48 uppercase letters, numbers, hyphens or underscores for the ID.")
    if not name:
        return {"error": "Full name is required"}
    city = str(payload.get("city", "") or "").strip() or "Unknown"
    dept = str(payload.get("dept", "") or "").strip() or city
    try:
        db.add_officer(
            officer_id, name, dept,
            email=str(payload.get("email", "") or ""),
            phone=str(payload.get("phone", "") or ""),
            team_role=str(payload.get("team_role", "") or payload.get("role", "") or "Inspector"),
            city=city,
            status=str(payload.get("status", "") or "Active"),
            reporting_to=str(payload.get("reporting_to", "") or ""),
            password=payload["password"] if isinstance(payload.get("password"), str) else "",
        )
    except ValueError as exc:
        return {"error": str(exc)}
    return {"status": "ok", "id": officer_id}


@app.patch("/api/dashboard/officers/{officer_id}")
def api_officer_update(officer_id: str, payload: dict, _sup: dict = Depends(require_roles("supervisor"))):
    try:
        found = db.update_officer(officer_id, payload or {})
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if not found:
        raise HTTPException(status_code=404, detail="Officer not found")
    return {"status": "ok"}


@app.delete("/api/dashboard/officers/{officer_id}")
def api_officer_remove(officer_id: str, _sup: dict = Depends(require_roles("supervisor"))):
    db.remove_officer(officer_id)
    return {"status": "ok"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=False)
