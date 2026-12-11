import json
import hashlib
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import serve


class WorkoutApiTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.old_root = serve.ROOT
        self.old_workouts = serve.WORKOUTS
        self.old_attachments = serve.ATTACHMENTS
        self.old_comparisons = serve.COMPARISONS
        self.old_activity_cache = serve.ACTIVITY_CACHE
        self.old_activities = serve.ACTIVITIES
        self.old_overrides = serve.OVERRIDES_FILE
        self.old_profile_file = serve.PROFILE_FILE
        self.old_settings_file = serve.SETTINGS_FILE
        serve.ROOT = Path(self.temp.name)
        serve.WORKOUTS = Path(self.temp.name) / "workouts"
        serve.ATTACHMENTS = serve.WORKOUTS / "attachments.json"
        serve.COMPARISONS = Path(self.temp.name) / "comparisons"
        serve.ACTIVITY_CACHE = Path(self.temp.name) / "activity-cache"
        serve.ACTIVITIES = Path(self.temp.name) / "activities"
        serve.OVERRIDES_FILE = Path(self.temp.name) / "activity-overrides.json"
        serve.PROFILE_FILE = Path(self.temp.name) / "profile" / "athlete.json"
        serve.SETTINGS_FILE = Path(self.temp.name) / "profile" / "settings.json"
        serve.WORKOUTS.mkdir(parents=True, exist_ok=True)
        serve.ACTIVITIES.mkdir(parents=True, exist_ok=True)
        self.addCleanup(self.restore_paths)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), serve.WorkoutHandler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.stop_server)
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"

    def restore_paths(self):
        serve.ROOT = self.old_root
        serve.WORKOUTS = self.old_workouts
        serve.ATTACHMENTS = self.old_attachments
        serve.COMPARISONS = self.old_comparisons
        serve.ACTIVITY_CACHE = self.old_activity_cache
        serve.ACTIVITIES = self.old_activities
        serve.OVERRIDES_FILE = self.old_overrides
        serve.PROFILE_FILE = self.old_profile_file
        serve.SETTINGS_FILE = self.old_settings_file

    def stop_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def request(self, method, path, payload=None, headers=None):
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        request_headers = {"Content-Type": "application/json"}
        if headers:
            request_headers.update(headers)
        request = Request(
            self.base + path,
            data=data,
            method=method,
            headers=request_headers,
        )
        with urlopen(request, timeout=5) as response:
            return response.status, json.loads(response.read())

    def request_raw(self, method, path, payload=None, headers=None):
        request = Request(
            self.base + path,
            data=payload,
            method=method,
            headers=headers or {},
        )
        with urlopen(request, timeout=5) as response:
            return response.status, response.read()

    def test_template_and_attachment_roundtrip(self):
        status, saved = self.request("POST", "/api/workouts", {
            "name": "Threshold test",
            "intervals": [
                {"type": "warmup", "duration": 120},
                {"type": "work", "duration": 240},
            ],
        })
        self.assertEqual(status, 200)
        self.assertEqual(saved["template"]["slug"], "threshold-test")
        self.assertTrue((serve.WORKOUTS / "threshold-test.json").exists())

        _, listed = self.request("GET", "/api/workouts")
        self.assertEqual(len(listed["templates"]), 1)
        self.assertEqual(listed["templates"][0]["name"], "Threshold test")

        _, attached = self.request("POST", "/api/attachments", {
            "activityKey": "ride.fit",
            "slug": "threshold-test",
        })
        self.assertEqual(attached["attachments"]["ride.fit"], "threshold-test")

        _, attachments = self.request("GET", "/api/attachments")
        self.assertEqual(attachments["attachments"]["ride.fit"], "threshold-test")

        status, _ = self.request("DELETE", "/api/workouts/threshold-test")
        self.assertEqual(status, 200)
        _, after = self.request("GET", "/api/attachments")
        self.assertEqual(after["attachments"], {})

    def test_repeat_group_roundtrip(self):
        status, saved = self.request("POST", "/api/workouts", {
            "name": "Repeated pairs",
            "intervals": [
                {"type": "warmup", "duration": 300},
                {
                    "type": "repeat",
                    "repeat": 3,
                    "intervals": [
                        {"type": "work", "duration": 240},
                        {"type": "recovery", "duration": 120},
                    ],
                },
                {"type": "cooldown", "duration": 300},
            ],
        })
        self.assertEqual(status, 200)
        group = saved["template"]["intervals"][1]
        self.assertEqual(group["type"], "repeat")
        self.assertEqual(group["repeat"], 3)
        self.assertEqual([entry["type"] for entry in group["intervals"]],
                         ["work", "recovery"])

        _, listed = self.request("GET", "/api/workouts")
        self.assertEqual(listed["templates"][0]["intervals"][1]["repeat"], 3)

    def test_distance_interval_roundtrip(self):
        status, saved = self.request("POST", "/api/workouts", {
            "name": "Distance repeats",
            "intervals": [
                {"type": "warmup", "duration": 300},
                {
                    "type": "repeat",
                    "repeat": 8,
                    "intervals": [
                        {"type": "work", "distance": 400},
                        {"type": "recovery", "duration": 90},
                    ],
                },
            ],
        })
        self.assertEqual(status, 200)
        group = saved["template"]["intervals"][1]
        self.assertEqual(group["intervals"][0], {"type": "work", "distance": 400})
        self.assertEqual(group["intervals"][1], {"type": "recovery", "duration": 90})

    def test_interval_needs_exactly_one_measure(self):
        for interval in (
            {"type": "work"},
            {"type": "work", "duration": 60, "distance": 400},
            {"type": "work", "distance": 0},
        ):
            with self.subTest(interval=interval), self.assertRaises(HTTPError) as context:
                self.request("POST", "/api/workouts", {
                    "name": "Bad measure",
                    "intervals": [interval],
                })
            self.assertEqual(context.exception.code, 400)

    def test_invalid_interval_is_rejected(self):
        with self.assertRaises(HTTPError) as context:
            self.request("POST", "/api/workouts", {
                "name": "Bad",
                "intervals": [{"type": "sprint", "duration": 60}],
            })
        self.assertEqual(context.exception.code, 400)

    def test_invalid_repeat_count_is_rejected(self):
        with self.assertRaises(HTTPError) as context:
            self.request("POST", "/api/workouts", {
                "name": "Bad repeat",
                "intervals": [{
                    "type": "repeat",
                    "repeat": 0,
                    "intervals": [{"type": "work", "duration": 60}],
                }],
            })
        self.assertEqual(context.exception.code, 400)

    def test_comparison_roundtrip(self):
        state = {
            "version": 1,
            "activities": [
                {"key": "a.fit", "name": "A"},
                {"key": "b.fit", "name": "B"},
            ],
            "visible": ["a.fit"],
            "compare": ["a.fit", "b.fit"],
            "baseline": "a.fit",
            "options": {
                "xMode": "distance",
                "smoothing": 15,
                "metrics": ["hr", "pace"],
            },
        }
        status, saved = self.request("POST", "/api/comparisons", {
            "name": "Sunday long run",
            "state": state,
        })
        self.assertEqual(status, 200)
        self.assertEqual(saved["comparison"]["slug"], "sunday-long-run")
        self.assertTrue((serve.COMPARISONS / "sunday-long-run.json").exists())

        _, listed = self.request("GET", "/api/comparisons")
        self.assertEqual(len(listed["comparisons"]), 1)
        self.assertEqual(listed["comparisons"][0]["name"], "Sunday long run")

        _, loaded = self.request("GET", "/api/comparisons/sunday-long-run")
        self.assertEqual(loaded["comparison"]["state"]["visible"], ["a.fit"])
        self.assertEqual(
            loaded["comparison"]["state"]["options"]["xMode"], "distance",
        )

        status, _ = self.request("DELETE", "/api/comparisons/sunday-long-run")
        self.assertEqual(status, 200)
        _, after = self.request("GET", "/api/comparisons")
        self.assertEqual(after["comparisons"], [])

    def test_comparison_keeps_activity_summaries(self):
        summary = {
            "version": 1,
            "sport": "running",
            "date": "2026-11-01T10:00:00.000Z",
            "stats": {"distance": 10000, "duration": 3600, "avgHr": 145},
            "channels": {"hr": True, "power": False},
        }
        state = {
            "version": 1,
            "activities": [
                {"key": "morning-run.fit", "name": "Morning run", "summary": summary},
            ],
            "visible": ["morning-run.fit"],
            "compare": ["morning-run.fit"],
            "baseline": "morning-run.fit",
            "options": {"xMode": "time", "smoothing": 0, "metrics": ["hr"]},
        }
        status, _ = self.request("POST", "/api/comparisons", {
            "name": "Summary comparison",
            "state": state,
        })
        self.assertEqual(status, 200)

        _, loaded = self.request("GET", "/api/comparisons/summary-comparison")
        self.assertEqual(
            loaded["comparison"]["state"]["activities"][0]["summary"],
            summary,
        )

    def test_comparison_accepts_more_than_100_activities(self):
        activities = [
            {"key": f"activity-{index:03d}.fit", "name": f"Activity {index:03d}"}
            for index in range(130)
        ]
        state = {
            "version": 1,
            "activities": activities,
            "visible": [entry["key"] for entry in activities],
            "compare": [entry["key"] for entry in activities[:4]],
            "baseline": activities[0]["key"],
            "options": {
                "xMode": "distance",
                "smoothing": 30,
                "metrics": ["hr", "pace"],
            },
        }
        status, saved = self.request("POST", "/api/comparisons", {
            "name": "Large comparison",
            "state": state,
        })
        self.assertEqual(status, 200)
        self.assertEqual(saved["comparison"]["slug"], "large-comparison")
        self.assertTrue((serve.COMPARISONS / "large-comparison.json").exists())

        _, loaded = self.request("GET", "/api/comparisons/large-comparison")
        self.assertEqual(
            len(loaded["comparison"]["state"]["activities"]), 130,
        )

    def test_comparison_rejects_more_than_1000_activities(self):
        activities = [
            {"key": f"activity-{index}.fit"}
            for index in range(serve.MAX_COMPARISON_ACTIVITIES + 1)
        ]
        with self.assertRaises(HTTPError) as context:
            self.request("POST", "/api/comparisons", {
                "name": "Too many activities",
                "state": {"activities": activities},
            })
        self.assertEqual(context.exception.code, 400)

    def test_activity_lookup_reuses_data_activities(self):
        body = b"fake fit contents"
        (serve.ACTIVITIES / "morning ride.fit").write_bytes(body)
        digest = hashlib.sha256(body).hexdigest()

        status, payload = self.request("POST", "/api/activity-cache/lookup", {
            "files": [
                {"name": "morning ride.fit", "size": len(body), "sha256": digest},
                {"name": "morning ride.fit", "size": len(body), "sha256": "0" * 64},
                {"name": "missing.fit", "size": len(body), "sha256": digest},
            ],
        })

        self.assertEqual(status, 200)
        self.assertEqual(payload["files"], [
            {"reused": True},
            {"reused": False},
            {"reused": False},
        ])
        self.assertFalse(serve.ACTIVITY_CACHE.exists())

    def test_activity_cache_roundtrip(self):
        body = b"fake fit contents"
        status, raw = self.request_raw(
            "POST",
            "/api/activity-cache",
            body,
            {
                "Content-Type": "application/octet-stream",
                "X-File-Name": "morning%20ride.fit",
            },
        )
        self.assertEqual(status, 200)
        payload = json.loads(raw)
        file_id = payload["file"]["id"]
        self.assertTrue(serve.CACHE_ID_RE.fullmatch(file_id))
        self.assertEqual(payload["file"]["name"], "morning ride.fit")
        self.assertEqual(payload["file"]["size"], len(body))
        self.assertTrue((serve.ACTIVITY_CACHE / file_id).exists())

        status, data = self.request_raw("GET", f"/api/activity-cache/{file_id}")
        self.assertEqual(status, 200)
        self.assertEqual(data, body)

        state = {
            "version": 1,
            "activities": [
                {"key": "morning ride.fit", "name": "Morning ride", "cache": file_id},
            ],
            "visible": ["morning ride.fit"],
            "compare": ["morning ride.fit"],
            "baseline": "morning ride.fit",
            "options": {"xMode": "time", "smoothing": 0, "metrics": ["hr"]},
        }
        status, _ = self.request("POST", "/api/comparisons", {
            "name": "Cached activities",
            "state": state,
        })
        self.assertEqual(status, 200)
        _, loaded = self.request("GET", "/api/comparisons/cached-activities")
        self.assertEqual(
            loaded["comparison"]["state"]["activities"][0]["cache"], file_id,
        )

        with self.assertRaises(HTTPError) as context:
            self.request_raw(
                "POST", "/api/activity-cache", b"nope",
                {
                    "Content-Type": "application/octet-stream",
                    "X-File-Name": "ride.txt",
                },
            )
        self.assertEqual(context.exception.code, 400)

        with self.assertRaises(HTTPError) as context:
            self.request_raw("GET", f"/api/activity-cache/{'0' * 64}.fit")
        self.assertEqual(context.exception.code, 404)

        bad_state = {
            "activities": [{"key": "a.fit", "cache": "not-a-cache-id"}],
        }
        with self.assertRaises(HTTPError) as context:
            self.request("POST", "/api/comparisons", {
                "name": "Bad cache",
                "state": bad_state,
            })
        self.assertEqual(context.exception.code, 400)

    def test_comparison_requires_name_and_state(self):
        for payload in (
            {"name": "No state"},
            {"state": {"activities": [{"key": "a.fit"}]}},
            {"name": "No activities", "state": {"activities": []}},
        ):
            with self.subTest(payload=payload), self.assertRaises(HTTPError) as context:
                self.request("POST", "/api/comparisons", payload)
            self.assertEqual(context.exception.code, 400)

    def test_activity_overrides_roundtrip(self):
        status, saved = self.request("POST", "/api/activity-overrides", {
            "activities": {
                "run-a.fit": {"vo2maxActive": False, "distanceM": 10500.4},
                "run-b.fit": {"vo2maxActive": True},
                "run-c.fit": {"distanceM": -1},
                "run-d.fit": {},
            },
        })
        self.assertEqual(status, 200)
        self.assertEqual(saved["version"], 1)
        self.assertEqual(saved["activities"], {
            "run-a.fit": {"vo2maxActive": False, "distanceM": 10500.4},
        })
        self.assertTrue(serve.OVERRIDES_FILE.exists())

        _, loaded = self.request("GET", "/api/activity-overrides")
        self.assertEqual(loaded["activities"], saved["activities"])

        status, cleared = self.request("POST", "/api/activity-overrides", {
            "activities": {},
        })
        self.assertEqual(status, 200)
        self.assertEqual(cleared["activities"], {})

    def test_static_server_refuses_env_and_dotfiles(self):
        token = serve.ROOT / "env" / "garmin_tokens.json"
        token.parent.mkdir(parents=True, exist_ok=True)
        token.write_text("secret", encoding="utf-8")
        git_config = serve.ROOT / ".git" / "config"
        git_config.parent.mkdir(parents=True, exist_ok=True)
        git_config.write_text("[core]", encoding="utf-8")
        (serve.ROOT / "index.html").write_text("ok", encoding="utf-8")
        activity = serve.ROOT / "data" / "activities" / "run.fit"
        activity.parent.mkdir(parents=True, exist_ok=True)
        activity.write_bytes(b"fit")

        for path in (
            "/env/garmin_tokens.json",
            "/env/",
            "/env%2Fgarmin_tokens.json",
            "/.git/config",
        ):
            with self.subTest(path=path), self.assertRaises(HTTPError) as context:
                self.request_raw("GET", path)
            self.assertEqual(context.exception.code, 404)

        with self.assertRaises(HTTPError) as context:
            self.request_raw("HEAD", "/env/garmin_tokens.json")
        self.assertEqual(context.exception.code, 404)

        status, body = self.request_raw("GET", "/index.html")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"ok")
        status, body = self.request_raw("GET", "/data/activities/run.fit")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"fit")

    def test_foreign_host_header_is_rejected(self):
        with self.assertRaises(HTTPError) as context:
            self.request_raw(
                "GET", "/api/workouts", headers={"Host": "evil.example"},
            )
        self.assertEqual(context.exception.code, 403)

    def test_cross_origin_write_is_rejected(self):
        with self.assertRaises(HTTPError) as context:
            self.request(
                "POST", "/api/settings",
                {"vo2max": {"correctionFactor": 1.25}},
                headers={"Origin": "http://evil.example"},
            )
        self.assertEqual(context.exception.code, 403)
        self.assertFalse(serve.SETTINGS_FILE.exists())

    def test_same_origin_write_is_allowed(self):
        status, saved = self.request(
            "POST", "/api/settings",
            {"vo2max": {"correctionFactor": 1.25}},
            headers={"Origin": self.base},
        )
        self.assertEqual(status, 200)
        self.assertEqual(saved["settings"]["vo2max"]["correctionFactor"], 1.25)
        self.assertEqual(saved["settings"]["vo2max"]["positiveElevation"], 2)
        self.assertEqual(saved["settings"]["vo2max"]["negativeElevation"], -1)
        self.assertTrue(serve.SETTINGS_FILE.exists())

    def test_json_writes_require_json_content_type(self):
        body = json.dumps({"vo2max": {}}).encode("utf-8")
        with self.assertRaises(HTTPError) as context:
            self.request_raw(
                "POST", "/api/settings", body,
                {"Content-Type": "text/plain"},
            )
        self.assertEqual(context.exception.code, 415)

    def test_activity_upload_requires_octet_stream(self):
        with self.assertRaises(HTTPError) as context:
            self.request_raw(
                "POST", "/api/activity-cache", b"fit",
                {"Content-Type": "application/json", "X-File-Name": "run.fit"},
            )
        self.assertEqual(context.exception.code, 415)

    def test_cross_origin_upload_is_rejected(self):
        with self.assertRaises(HTTPError) as context:
            self.request_raw(
                "POST", "/api/activity-cache", b"fit",
                {
                    "Content-Type": "application/octet-stream",
                    "X-File-Name": "run.fit",
                    "Origin": "http://evil.example",
                },
            )
        self.assertEqual(context.exception.code, 403)

    def test_cross_origin_delete_is_rejected(self):
        self.request("POST", "/api/workouts", {
            "name": "Cross origin delete",
            "intervals": [{"type": "warmup", "duration": 60}],
        })
        target = serve.WORKOUTS / "cross-origin-delete.json"
        self.assertTrue(target.exists())

        with self.assertRaises(HTTPError) as context:
            self.request(
                "DELETE", "/api/workouts/cross-origin-delete",
                headers={"Origin": "http://evil.example"},
            )
        self.assertEqual(context.exception.code, 403)
        self.assertTrue(target.exists())


if __name__ == "__main__":
    unittest.main()
