"""来源接口测试：创建、列表与异常场景。"""

import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.db.connection import make_engine
from app.db.models import Base
from app.main import app
from app.services import course_service, source_service


class TestSourcesApi(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        url = f"sqlite:///{(Path(self.tmp.name) / 'sources.db').as_posix()}"
        self.engine = make_engine(url)
        Base.metadata.create_all(self.engine)
        course_service.engine = self.engine
        source_service.engine = self.engine
        self.client = TestClient(app)

    def tearDown(self) -> None:
        self.engine.dispose()
        self.tmp.cleanup()

    def test_create_link_source(self) -> None:
        r = self.client.post(
            "/api/v1/courses",
            json={"name": "高等数学"},
            headers={"Idempotency-Key": "course-for-source"},
        )
        self.assertEqual(r.status_code, 201)
        course_id = r.json()["data"]["id"]

        r = self.client.post(
            f"/api/v1/courses/{course_id}/sources",
            json={
                "kind": "link",
                "title": "高数视频",
                "uri": "https://example.com/video",
            },
            headers={"Idempotency-Key": "source-link-1"},
        )

        self.assertEqual(r.status_code, 201)
        data = r.json()["data"]
        self.assertEqual(data["course_id"], course_id)
        self.assertEqual(data["kind"], "link")
        self.assertEqual(data["title"], "高数视频")
        self.assertEqual(data["uri"], "https://example.com/video")
        self.assertIsNone(data["note_text"])
        self.assertEqual(data["status"], "registered")

    def test_reject_link_without_uri(self) -> None:
        r = self.client.post(
            "/api/v1/courses",
            json={"name": "线性代数"},
            headers={"Idempotency-Key": "course-for-bad-source"},
        )
        self.assertEqual(r.status_code, 201)
        course_id = r.json()["data"]["id"]

        r = self.client.post(
            f"/api/v1/courses/{course_id}/sources",
            json={
                "kind": "link",
                "title": "缺少链接",
            },
            headers={"Idempotency-Key": "source-without-uri"},
        )

        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()["error"]["code"], "VALIDATION_ERROR")

    def test_list_sources(self) -> None:
        r = self.client.post(
            "/api/v1/courses",
            json={"name": "概率论"},
            headers={"Idempotency-Key": "course-for-list"},
        )
        self.assertEqual(r.status_code, 201)
        course_id = r.json()["data"]["id"]

        link = self.client.post(
            f"/api/v1/courses/{course_id}/sources",
            json={
                "kind": "link",
                "title": "课程网站",
                "uri": "https://example.com/probability",
            },
            headers={"Idempotency-Key": "source-list-link"},
        )
        self.assertEqual(link.status_code, 201)

        note = self.client.post(
            f"/api/v1/courses/{course_id}/sources",
            json={
                "kind": "note",
                "title": "课堂笔记",
                "note_text": "条件概率的定义",
            },
            headers={"Idempotency-Key": "source-list-note"},
        )
        self.assertEqual(note.status_code, 201)

        r = self.client.get(f"/api/v1/courses/{course_id}/sources")
        self.assertEqual(r.status_code, 200)
        data = r.json()["data"]
        self.assertEqual(len(data), 2)

        by_kind = {item["kind"]: item for item in data}
        self.assertEqual(by_kind["link"]["id"], link.json()["data"]["id"])
        self.assertEqual(by_kind["note"]["id"], note.json()["data"]["id"])
        self.assertEqual(by_kind["note"]["note_text"], "条件概率的定义")
        self.assertIsNone(by_kind["note"]["uri"])

    def test_unknown_course_returns_404(self) -> None:
        r = self.client.get("/api/v1/courses/no-such-course/sources")
        self.assertEqual(r.status_code, 404)
        self.assertEqual(r.json()["error"]["code"], "NOT_FOUND")

        r = self.client.post(
            "/api/v1/courses/no-such-course/sources",
            json={
                "kind": "link",
                "title": "不该创建成功",
                "uri": "https://example.com/missing",
            },
            headers={"Idempotency-Key": "source-missing-course"},
        )
        self.assertEqual(r.status_code, 404)
        self.assertEqual(r.json()["error"]["code"], "NOT_FOUND")
    def test_unknown_course_returns_404(self) -> None:
        r = self.client.get("/api/v1/courses/no-such-course/sources")
        self.assertEqual(r.status_code, 404)
        self.assertEqual(r.json()["error"]["code"], "NOT_FOUND")

        r = self.client.post(
            "/api/v1/courses/no-such-course/sources",
            json={
                "kind": "link",
                "title": "不该创建成功",
                "uri": "https://example.com/missing",
            },
            headers={"Idempotency-Key": "source-missing-course"},
        )
        self.assertEqual(r.status_code, 404)
        self.assertEqual(r.json()["error"]["code"], "NOT_FOUND")
