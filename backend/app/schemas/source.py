from datetime import datetime
from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import Meta


class LinkSourceRegistration(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["link"]
    title: str = Field(min_length=1, max_length=200)
    uri: str = Field(max_length=2000)


class NoteSourceRegistration(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["note"]
    title: str = Field(min_length=1, max_length=200)
    note_text: str = Field(min_length=1)


SourceRegistrationRequest = Annotated[
    Union[LinkSourceRegistration, NoteSourceRegistration],
    Field(discriminator="kind"),
]


class Source(BaseModel):
    id: str
    course_id: str
    kind: Literal["link", "note"]
    title: str
    uri: str | None = None
    note_text: str | None = None
    status: str
    created_at: datetime


class SourceResponse(BaseModel):
    data: Source
    meta: Meta


class SourceListResponse(BaseModel):
    data: list[Source]
    meta: Meta
