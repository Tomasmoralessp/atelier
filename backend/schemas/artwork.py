from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from pipeline.categories import ImageType, Subject, ArtTechnique
from schemas.tags import TagResponse


class ColorResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    r: int
    g: int
    b: int
    percentage: float


class ArtworkResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    file_type: str
    file_path: str
    image_type: Optional[ImageType] = None
    subject: Optional[Subject] = None
    file_extension: str
    art_technique: Optional[ArtTechnique] = None
    tags: list[TagResponse] = []
    reviewed: bool
    classified: bool = True
    taken_at: Optional[datetime] = None
    added_at: Optional[datetime] = None
    original_name: Optional[str] = None
    source_folder: Optional[str] = None
    group_id: Optional[str] = None
    group_size: int = 0
    colors: list[ColorResponse] = []
    file_url: str = ""
    thumb_url: Optional[str] = None

    @field_validator("tags", mode="before")
    @classmethod
    def extract_tag_names(cls, value):
        # `value` here is the list of ArtWorkTag objects that come from the relationship
        return [item.tag for item in value]

    @model_validator(mode="after")
    def build_file_url(self):
        folder = "videos" if self.file_type == "video" else "images"
        self.file_url = f"/{folder}/{self.id}.{self.file_extension}"
        self.thumb_url = f"/thumbs/{self.id}.jpg"
        return self


class ArtworkUpdate(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    image_type: Optional[ImageType] = None
    subject: Optional[Subject] = None
    art_technique: Optional[ArtTechnique] = None
    tag_ids: Optional[list[int]] = None
    reviewed: Optional[bool] = None
    clear: list[Literal["subject", "art_technique"]] = []  # Labels to leave empty.


class ArtworkFilter(BaseModel):
    sort: Literal["newest", "oldest", "added"] = "newest"
    date_from: Optional[date] = None
    date_to: Optional[date] = None
    source_folder: Optional[str] = None
    q: Optional[str] = None
    file_type: Optional[str] = None
    image_type: Optional[str] = None
    file_extension: Optional[str] = None
    subject: Optional[str] = None
    art_technique: Optional[str] = None
    tag_ids: Optional[list[int]] = None
    reviewed: Optional[bool] = None
    colors: Optional[list[str]] = None
    color_threshold: float = 50.00


class ArtworkDeleteRequest(BaseModel):
    artwork_ids: list[str]


class GroupRequest(BaseModel):
    artwork_ids: list[str] = Field(min_length=2, max_length=500)
    cover_id: Optional[str] = None  # default: the first one


class GroupMembersRequest(BaseModel):
    artwork_ids: list[str] = Field(min_length=1, max_length=500)


class NotSimilarRequest(BaseModel):
    """With others: none of artwork_ids is a version of any of others.
    Without: all of artwork_ids are different works."""
    artwork_ids: list[str] = Field(min_length=1, max_length=500)
    others: list[str] = Field(default=[], max_length=500)


class ArtworkExportRequest(BaseModel):
    artwork_ids: list[str] = Field(min_length=1, max_length=2000)


class SkippedFile(BaseModel):
    name: str
    reason: str


class ImportSummaryResponse(BaseModel):
    imported: list[str] = []
    duplicates: list[str] = []
    skipped: list[SkippedFile] = []


class KnownIdsRequest(BaseModel):
    ids: list[str]


class IngestColor(BaseModel):
    rgb: list[int]
    lab: list[float]
    percentage: float


class ArtworkAnalysis(BaseModel):
    """What a desktop app computed for a queued artwork."""
    image_type: Optional[ImageType] = None
    subject: Optional[Subject] = None
    art_technique: Optional[ArtTechnique] = None
    colors: list[IngestColor] = []


class IngestMetadata(BaseModel):
    id: str
    file_type: Literal["image", "video"]
    file_extension: str
    image_type: Optional[ImageType] = None
    subject: Optional[Subject] = None
    art_technique: Optional[ArtTechnique] = None
    colors: list[IngestColor] = []
    taken_at: Optional[datetime] = None
    original_name: Optional[str] = None
    source_folder: Optional[str] = None

    @field_validator("file_extension")
    @classmethod
    def plain_extension(cls, value: str) -> str:
        if not value.isalnum():
            raise ValueError("file_extension must be alphanumeric")
        return value.lower()
