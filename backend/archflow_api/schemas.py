import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Email = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=r"^[^@\s]{1,64}@[^@\s]{1,185}\.[^@\s]{2,}$", max_length=254)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Role = Literal["viewer", "editor", "owner"]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RegisterIn(Strict):
    email: Email
    password: str = Field(min_length=10, max_length=128)
    display_name: Name


class LoginIn(Strict):
    email: Email
    password: str = Field(min_length=1, max_length=128)


class PasswordIn(Strict):
    current: str = Field(max_length=128)
    new: str = Field(min_length=10, max_length=128)


class NameIn(Strict):
    name: Name


class MemberIn(Strict):
    email: Email
    role: Role


class RoleIn(Strict):
    role: Role


class VersionIn(Strict):
    document: dict
    editor: dict = Field(default_factory=dict)
    message: str = Field(default="", max_length=200)


class ArchiveIn(Strict):
    version_id: uuid.UUID
    title: Name
    kind: Literal["experiment", "sweep", "chaos", "comparison"]
    engine: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    seeds: list[int] = Field(default_factory=list, max_length=100)
    payload: dict


class B64(Strict):
    data: str = Field(max_length=4 * 1024 * 1024)


class RedeemIn(Strict):
    ticket: str = Field(min_length=20, max_length=200)


class CheckIn(Strict):
    session_id: uuid.UUID
    project_id: uuid.UUID
    user_id: uuid.UUID


class CompactIn(Strict):
    data: str = Field(max_length=4 * 1024 * 1024)
    through_seq: int = Field(ge=0)


class AuditIn(Strict):
    action: Literal["collab.viewer_write", "collab.oversize", "collab.malformed", "collab.rate_limited", "collab.rejected", "collab.revoked"]
    outcome: Literal["denied", "failed", "ok"]
    user_id: uuid.UUID
    project_id: uuid.UUID
    subject: str = Field(default="", max_length=80)


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserOut(Out):
    id: uuid.UUID
    email: str
    display_name: str


class WorkspaceOut(Out):
    id: uuid.UUID
    name: str
    created_at: datetime
