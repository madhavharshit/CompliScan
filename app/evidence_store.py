"""Private MongoDB storage. Commit each assessment and its artifacts atomically."""
import gzip
import hashlib
import json
from pathlib import Path

from bson.errors import BSONError
from fastapi import HTTPException
from pymongo import timeout
from pymongo.errors import PyMongoError
from pymongo.write_concern import WriteConcern

from . import db


def commit(run_id, folder, images, snapshot, write):
    # Read only expected files in the isolated staging directory, never caller paths.
    names = [Path(image[key]).name for image in images for key in ("original_url", "annotated_url")]
    documents = []
    for filename in [*names, snapshot]:
        data = (folder / filename).read_bytes()
        if not data:
            raise HTTPException(500, "Empty evidence file")
        if filename == snapshot:
            data = gzip.compress(data, compresslevel=3)
        if len(data) > 15 * 1024 * 1024:
            raise HTTPException(413, "Evidence too large. Use a smaller photo.")
        documents.append(dict(run_id=run_id, filename=filename, data=data,
                              sha256=hashlib.sha256(data).hexdigest()))

    def persist(session):
        write(session)
        db._get_db()["evidence"].insert_many(documents, session=session)

    try:
        with timeout(40), db._client().start_session() as session:
            session.with_transaction(persist, write_concern=WriteConcern(w="majority"))
    except (PyMongoError, BSONError) as exc:
        raise HTTPException(503, "Could not confirm storage. Check History before retrying.") from exc


def read(run_id, filename):
    row = db._get_db()["evidence"].find_one({"run_id": run_id, "filename": filename})
    if not row:
        raise HTTPException(404, "Evidence unavailable")
    data = row["data"]
    if hashlib.sha256(data).hexdigest() != row["sha256"]:
        raise HTTPException(503, "Evidence integrity check failed")
    return data


def snapshot(run_id, filename):
    return json.loads(gzip.decompress(read(run_id, filename)))
