from fastapi import APIRouter, Header

from app.api.errors import error_response, request_id
from app.schemas.source import SourceRegistrationRequest
from app.services import source_service

router = APIRouter()


@router.get("/courses/{course_id}/sources")
def list_sources(course_id: str):
    try:
        data = source_service.list_sources(course_id)
    except source_service.CourseNotFound:
        return error_response(404, "NOT_FOUND", "课程不存在", {"course_id": course_id})
    return {"data": data, "meta": {"request_id": request_id()}}


@router.post("/courses/{course_id}/sources", status_code=201)
def create_source(
    course_id: str,
    payload: SourceRegistrationRequest,
    idempotency_key: str = Header(..., alias="Idempotency-Key"),
):
    try:
        source = source_service.create_source(course_id, payload)
    except source_service.CourseNotFound:
        return error_response(404, "NOT_FOUND", "课程不存在", {"course_id": course_id})
    except source_service.InvalidSource as exc:
        return error_response(400, "VALIDATION_ERROR", str(exc), {"reason": str(exc)})
    return {"data": source, "meta": {"request_id": request_id()}}
