from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy.orm import Session

from app.core.config import engine
from app.db.models import Source as SourceModel
from app.repositories import learning, sources as source_repo
from app.schemas.source import Source


class CourseNotFound(Exception):
    """课程不存在"""


class InvalidSource(Exception):
    """来源参数不合法"""


def _to_schema(row: SourceModel) -> Source:
    return Source(
        id=row.id,
        course_id=row.course_id,
        kind=row.kind,
        title=row.title,
        uri=row.uri,
        note_text=row.note_text,
        status=row.status,
        created_at=row.created_at,
    )


def list_sources(course_id: str) -> list[Source]:
    with Session(engine) as session:
        if learning.get_course(session, course_id) is None:
            raise CourseNotFound()
        return [_to_schema(row) for row in source_repo.list_sources(session, course_id)]


def create_source(course_id: str, body) -> Source:
    with Session(engine) as session:
        if learning.get_course(session, course_id) is None:
            raise CourseNotFound()
        row = SourceModel(
            id=f"src_{uuid4().hex}",
            course_id=course_id,
            kind=body.kind,
            title=body.title.strip(),
            uri=body.uri if body.kind == "link" else None,
            note_text=body.note_text if body.kind == "note" else None,
            status="registered",
            created_at=datetime.now(timezone.utc),
        )
        try:
            source_repo.create_source(session, row)
        except ValueError as exc:
            session.rollback()
            raise InvalidSource(str(exc))
        session.commit()
        return _to_schema(row)
