#!/usr/bin/env python3
"""Serve GPXstack and persist workouts, comparisons and activity-file caches."""

from __future__ import annotations

import hashlib
import json
import math
import re
import sys
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent.parent
WORKOUTS = ROOT / "workouts"
ATTACHMENTS = WORKOUTS / "attachments.json"
COMPARISONS = ROOT / "comparisons"
ACTIVITIES = ROOT / "data" / "activities"
ACTIVITY_CACHE = ROOT / "data" / "activity-cache"
OVERRIDES_FILE = ROOT / "data" / "activity-overrides.json"
PROFILE = ROOT / "profile"
PROFILE_FILE = PROFILE / "athlete.json"
SETTINGS_FILE = PROFILE / "settings.json"
INTERVAL_TYPES = {"warmup", "work", "recovery", "cooldown", "rest"}
SEX_VALUES = {"", "female", "male", "other"}
CACHE_ID_RE = re.compile(r"^[0-9a-f]{64}\.(?:fit|tcx|gpx|zip)$")
MAX_BODY = 32 * 1024 * 1024
MAX_ACTIVITY_FILE = 50 * 1024 * 1024
MAX_COMPARISON_ACTIVITIES = 10000


def slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", str(value).lower()).strip("-")
    return slug or "workout"


def normalize_interval(raw: object) -> dict:
    if not isinstance(raw, dict):
        raise ValueError("Each interval must be an object")
    interval_type = str(raw.get("type", "")).lower()
    if interval_type not in INTERVAL_TYPES:
        raise ValueError(f"Unknown interval type: {interval_type or '(empty)'}")
    duration = raw.get("duration")
    distance = raw.get("distance")
    if (duration is None) == (distance is None):
        raise ValueError("Each interval needs exactly one of duration or distance")
    if duration is not None:
        if isinstance(duration, bool) or not isinstance(duration, (int, float)):
            raise ValueError("Interval duration must be a number of seconds")
        if duration <= 0 or duration > 86400:
            raise ValueError("Interval duration must be between 1 s and 24 h")
        return {"type": interval_type, "duration": int(round(duration))}
    if isinstance(distance, bool) or not isinstance(distance, (int, float)):
        raise ValueError("Interval distance must be a number of metres")
    if distance <= 0 or distance > 200000:
        raise ValueError("Interval distance must be between 1 m and 200 km")
    return {"type": interval_type, "distance": int(round(distance))}


def normalize_entry(raw: object) -> dict:
    if isinstance(raw, dict) and str(raw.get("type", "")).lower() == "repeat":
        repeat = raw.get("repeat")
        if isinstance(repeat, bool) or not isinstance(repeat, int):
            raise ValueError("Repeat count must be an integer")
        if repeat < 1 or repeat > 99:
            raise ValueError("Repeat count must be between 1 and 99")
        intervals = raw.get("intervals")
        if not isinstance(intervals, list) or not intervals:
            raise ValueError("A repeat group needs at least one interval")
        if len(intervals) > 100:
            raise ValueError("A repeat group can have at most 100 intervals")
        return {
            "type": "repeat",
            "repeat": repeat,
            "intervals": [normalize_interval(entry) for entry in intervals],
        }
    return normalize_interval(raw)


def normalize_template(payload: object) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("Template must be a JSON object")
    name = str(payload.get("name", "")).strip()
    if not name:
        raise ValueError("Template name is required")
    if len(name) > 80:
        raise ValueError("Template name must be 80 characters or fewer")
    intervals = payload.get("intervals")
    if not isinstance(intervals, list) or not intervals:
        raise ValueError("Add at least one interval")
    if len(intervals) > 100:
        raise ValueError("A template can have at most 100 intervals")
    return {"name": name, "intervals": [normalize_entry(entry) for entry in intervals]}


def default_profile() -> dict:
    return {
        "name": "",
        "birthDate": "",
        "sex": "",
        "weightKg": None,
        "restingHr": None,
        "maxHrHistory": [],
    }


def normalize_profile_date(value: object, label: str, optional: bool = False) -> str:
    text = str(value or "").strip()
    if not text and optional:
        return ""
    try:
        parsed = datetime.strptime(text, "%Y-%m-%d")
    except ValueError as exc:
        raise ValueError(f"{label} must be a valid date") from exc
    if parsed.date().isoformat() != text:
        raise ValueError(f"{label} must be a valid date")
    return text


def normalize_profile_number(
    value: object,
    label: str,
    minimum: float,
    maximum: float,
) -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{label} must be a number")
    if value < minimum or value > maximum:
        raise ValueError(f"{label} must be between {minimum} and {maximum}")
    return float(value)


def normalize_profile(payload: object) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("Profile must be an object")
    name = str(payload.get("name", "")).strip()
    if len(name) > 80:
        raise ValueError("Display name must be 80 characters or fewer")
    sex = str(payload.get("sex", "")).lower()
    if sex not in SEX_VALUES:
        raise ValueError("Sex must be female, male, other or not set")
    history = {}
    raw_history = payload.get("maxHrHistory", [])
    if not isinstance(raw_history, list):
        raise ValueError("Max HR history must be a list")
    if len(raw_history) > 500:
        raise ValueError("Max HR history has too many entries")
    for entry in raw_history:
        if not isinstance(entry, dict):
            raise ValueError("Each max HR entry must be an object")
        date = normalize_profile_date(entry.get("date"), "Max HR date")
        max_hr = entry.get("maxHr")
        if isinstance(max_hr, bool) or not isinstance(max_hr, (int, float)):
            raise ValueError("Max HR must be a number")
        if max_hr < 100 or max_hr > 250:
            raise ValueError("Max HR must be between 100 and 250 bpm")
        history[date] = round(float(max_hr))
    return {
        "name": name,
        "birthDate": normalize_profile_date(
            payload.get("birthDate"), "Date of birth", optional=True
        ),
        "sex": sex,
        "weightKg": normalize_profile_number(
            payload.get("weightKg"), "Weight", 20, 300
        ),
        "restingHr": normalize_profile_number(
            payload.get("restingHr"), "Resting HR", 30, 120
        ),
        "maxHrHistory": [
            {"date": date, "maxHr": history[date]}
            for date in sorted(history)
        ],
    }


def read_profile() -> dict:
    payload = read_json(PROFILE_FILE, None)
    if not isinstance(payload, dict):
        return default_profile()
    try:
        return normalize_profile(payload)
    except ValueError:
        return default_profile()


def default_settings() -> dict:
    return {
        "vo2max": {
            "model": "daniels-gilbert",
            "useElevationCorrection": True,
            "positiveElevation": 2,
            "negativeElevation": -1,
            "correctionFactor": 1.0,
        }
    }


def normalize_settings(payload: object) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("Settings must be an object")
    vo2max = payload.get("vo2max")
    if not isinstance(vo2max, dict):
        vo2max = {}
    use_elevation = vo2max.get("useElevationCorrection", True)
    if not isinstance(use_elevation, bool):
        raise ValueError("useElevationCorrection must be a boolean")
    positive = vo2max.get("positiveElevation", 5)
    negative = vo2max.get("negativeElevation", -4)
    factor = vo2max.get("correctionFactor", 1.0)
    for value, label, minimum, maximum in (
        (positive, "positiveElevation", -20, 20),
        (negative, "negativeElevation", -20, 20),
        (factor, "correctionFactor", 0.5, 2),
    ):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f"{label} must be a number")
        if value < minimum or value > maximum:
            raise ValueError(f"{label} must be between {minimum} and {maximum}")
    return {
        "vo2max": {
            "model": "daniels-gilbert",
            "useElevationCorrection": use_elevation,
            "positiveElevation": float(positive),
            "negativeElevation": float(negative),
            "correctionFactor": float(factor),
        }
    }


def read_settings() -> dict:
    payload = read_json(SETTINGS_FILE, None)
    if not isinstance(payload, dict):
        return default_settings()
    try:
        return normalize_settings(payload)
    except ValueError:
        return default_settings()


def normalize_activity_overrides(payload: object) -> dict:
    raw = payload.get("activities") if isinstance(payload, dict) and "activities" in payload else payload
    if not isinstance(raw, dict):
        raise ValueError("Activity overrides must be an object")
    activities = {}
    for key, value in raw.items():
        name = str(key).strip()
        if not name or not isinstance(value, dict):
            continue
        rule = {}
        if value.get("vo2maxActive") is False:
            rule["vo2maxActive"] = False
        distance = value.get("distanceM")
        if isinstance(distance, (int, float)) and not isinstance(distance, bool):
            distance = float(distance)
            if math.isfinite(distance) and distance > 0:
                rule["distanceM"] = round(distance, 3)
        if rule:
            activities[name] = rule
    return {"activities": activities}


def read_activity_overrides() -> dict:
    payload = read_json(OVERRIDES_FILE, None)
    if not isinstance(payload, dict):
        return {"activities": {}}
    activities = payload.get("activities")
    if not isinstance(activities, dict):
        activities = {}
    result = dict(payload)
    result["activities"] = activities
    return result


def read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        return default


def write_json(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def activity_file_matches(name: str, size: int, digest: str) -> bool:
    if Path(name).suffix.lower() not in {".fit", ".tcx", ".gpx", ".zip"}:
        return False
    candidate = ACTIVITIES / Path(name).name
    try:
        if candidate.stat().st_size != size:
            return False
        return hashlib.sha256(candidate.read_bytes()).hexdigest() == digest
    except OSError:
        return False


def cache_activity_file(name: str, data: bytes) -> str:
    suffix = Path(name).suffix.lower()
    if suffix not in {".fit", ".tcx", ".gpx", ".zip"}:
        raise ValueError("Activity files must be .fit, .tcx, .gpx or .zip")
    digest = hashlib.sha256(data).hexdigest()
    file_id = f"{digest}{suffix}"
    ACTIVITY_CACHE.mkdir(parents=True, exist_ok=True)
    target = ACTIVITY_CACHE / file_id
    if not target.exists():
        target.write_bytes(data)
    return file_id


def read_attachments() -> dict:
    payload = read_json(ATTACHMENTS, {})
    if not isinstance(payload, dict):
        return {}
    return {
        str(key): str(value)
        for key, value in payload.items()
        if isinstance(key, str) and isinstance(value, str)
    }


def write_attachments(attachments: dict) -> None:
    write_json(ATTACHMENTS, attachments)


def list_templates() -> list[dict]:
    WORKOUTS.mkdir(parents=True, exist_ok=True)
    templates = []
    for path in sorted(WORKOUTS.glob("*.json")):
        if path.name == ATTACHMENTS.name:
            continue
        payload = read_json(path, None)
        if not isinstance(payload, dict):
            continue
        try:
            normalized = normalize_template(payload)
        except ValueError:
            continue
        templates.append({"slug": path.stem, **normalized})
    return sorted(templates, key=lambda item: item["name"].casefold())


def template_path(slug: str) -> Path:
    normalized = slugify(slug)
    if normalized != slug:
        raise ValueError("Invalid template slug")
    return WORKOUTS / f"{normalized}.json"


def normalize_comparison(payload: object) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("Comparison must be an object")
    name = str(payload.get("name", "")).strip()
    if not name:
        raise ValueError("Comparison name is required")
    if len(name) > 80:
        raise ValueError("Comparison name must be 80 characters or fewer")
    state = payload.get("state")
    if not isinstance(state, dict):
        raise ValueError("Comparison state must be an object")

    raw_activities = state.get("activities")
    if not isinstance(raw_activities, list) or not raw_activities:
        raise ValueError("Comparison needs at least one activity")
    if len(raw_activities) > MAX_COMPARISON_ACTIVITIES:
        raise ValueError(
            f"A comparison can have at most {MAX_COMPARISON_ACTIVITIES} activities"
        )
    activities = []
    for raw in raw_activities:
        summary = None
        if isinstance(raw, str):
            key = raw
            label = ""
            cache = ""
        elif isinstance(raw, dict):
            key = str(raw.get("key", "")).strip()
            label = str(raw.get("name", ""))[:200]
            cache = str(raw.get("cache", "")).strip()
            summary = raw.get("summary")
            if summary is not None and not isinstance(summary, dict):
                raise ValueError("Comparison activity summary must be an object")
        else:
            raise ValueError("Each comparison activity needs a key")
        if not key:
            raise ValueError("Each comparison activity needs a key")
        entry = {"key": key, "name": label}
        if cache:
            if not CACHE_ID_RE.fullmatch(cache):
                raise ValueError("Comparison activity cache id is invalid")
            entry["cache"] = cache
        if summary:
            entry["summary"] = summary
        activities.append(entry)

    def string_list(value: object, label: str) -> list[str]:
        if value is None:
            return []
        if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
            raise ValueError(f"Comparison {label} must be a list of strings")
        return value

    visible = string_list(state.get("visible"), "visible")
    compare = string_list(state.get("compare"), "compare")[:4]
    baseline = state.get("baseline")
    if baseline is not None and not isinstance(baseline, str):
        raise ValueError("Comparison baseline must be a string or null")
    options = state.get("options") or {}
    if not isinstance(options, dict):
        raise ValueError("Comparison options must be an object")
    metrics = string_list(options.get("metrics"), "metrics")
    smoothing = options.get("smoothing", 0)
    if isinstance(smoothing, bool) or not isinstance(smoothing, (int, float)):
        smoothing = 0
    smoothing = max(0, min(3600, int(smoothing)))
    x_mode = options.get("xMode", "distance")
    if x_mode not in ("time", "distance"):
        x_mode = "distance"

    return {
        "name": name,
        "state": {
            "version": 1,
            "activities": activities,
            "visible": visible,
            "compare": compare,
            "baseline": baseline,
            "options": {
                "xMode": x_mode,
                "smoothing": smoothing,
                "metrics": metrics,
            },
        },
    }


def comparison_path(slug: str) -> Path:
    return COMPARISONS / f"{slugify(slug)}.json"


def list_comparisons() -> list[dict]:
    COMPARISONS.mkdir(parents=True, exist_ok=True)
    items = []
    for path in COMPARISONS.glob("*.json"):
        payload = read_json(path, None)
        if not isinstance(payload, dict):
            continue
        try:
            normalized = normalize_comparison(payload)
        except ValueError:
            continue
        items.append({
            "slug": path.stem,
            "name": normalized["name"],
            "savedAt": str(payload.get("savedAt", "")),
        })
    return sorted(items, key=lambda item: (item["savedAt"], item["name"]), reverse=True)


class UnsupportedMediaType(ValueError):
    """Raised when a write endpoint receives a non-JSON content type."""


class WorkoutHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def parse_request(self) -> bool:
        if not super().parse_request():
            return False
        if not self.host_allowed():
            self.send_error(403, "Forbidden host")
            return False
        return True

    def host_allowed(self) -> bool:
        host = self.headers.get("Host", "").strip().lower()
        if not host:
            return True
        port = self.server.server_address[1]
        return host in {
            "127.0.0.1",
            "localhost",
            f"127.0.0.1:{port}",
            f"localhost:{port}",
        }

    def origin_allowed(self) -> bool:
        origin = self.headers.get("Origin")
        if not origin:
            return True
        port = self.server.server_address[1]
        return origin.rstrip("/") in {
            f"http://127.0.0.1:{port}",
            f"http://localhost:{port}",
        }

    def static_path_blocked(self, path: str) -> bool:
        request_path = unquote(urlparse(path).path)
        segments = [segment for segment in request_path.split("/") if segment]
        return (
            "env" in segments
            or any(segment.startswith(".") for segment in segments)
            or bool(segments and segments[-1] == "garmin_tokens.json")
        )

    def send_head(self):
        if self.static_path_blocked(self.path):
            self.send_error(404)
            return None
        return super().send_head()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, status: int, payload: object) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def api_path(self) -> str:
        return urlparse(self.path).path.rstrip("/") or "/"

    def read_body(self) -> object:
        content_type = self.headers.get("Content-Type", "")
        if content_type.split(";", 1)[0].strip().lower() != "application/json":
            raise UnsupportedMediaType("Content-Type must be application/json")
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > MAX_BODY:
            raise ValueError("Request body is missing or too large")
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError("Request body is not valid JSON") from exc

    def do_GET(self):
        path = self.api_path()
        if path == "/api/workouts":
            self.send_json(200, {"templates": list_templates()})
            return
        if path == "/api/attachments":
            self.send_json(200, {"attachments": read_attachments()})
            return
        if path == "/api/profile":
            self.send_json(200, {"profile": read_profile()})
            return
        if path == "/api/settings":
            self.send_json(200, {"settings": read_settings()})
            return
        if path == "/api/activity-overrides":
            self.send_json(200, read_activity_overrides())
            return
        cache_prefix = "/api/activity-cache/"
        if path.startswith(cache_prefix):
            file_id = unquote(path[len(cache_prefix):])
            if not CACHE_ID_RE.fullmatch(file_id):
                self.send_json(404, {"error": "Activity file not found"})
                return
            target = ACTIVITY_CACHE / file_id
            if not target.is_file():
                self.send_json(404, {"error": "Activity file not found"})
                return
            data = target.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if path == "/api/comparisons":
            self.send_json(200, {"comparisons": list_comparisons()})
            return
        comparison_prefix = "/api/comparisons/"
        if path.startswith(comparison_prefix):
            slug = slugify(unquote(path[len(comparison_prefix):]))
            payload = read_json(comparison_path(slug), None)
            if not isinstance(payload, dict):
                self.send_json(404, {"error": "Comparison not found"})
                return
            try:
                normalized = normalize_comparison(payload)
            except ValueError:
                self.send_json(404, {"error": "Comparison not found"})
                return
            self.send_json(200, {"comparison": {
                "slug": slug,
                **normalized,
                "savedAt": str(payload.get("savedAt", "")),
            }})
            return
        if path.startswith("/api/"):
            self.send_json(404, {"error": "Unknown API endpoint"})
            return
        super().do_GET()

    def do_POST(self):
        if not self.origin_allowed():
            self.send_json(403, {"error": "Cross-origin request rejected"})
            return
        path = self.api_path()
        try:
            if path == "/api/activity-cache/lookup":
                payload = self.read_body()
                if not isinstance(payload, dict) or not isinstance(payload.get("files"), list):
                    raise ValueError("Activity lookup needs a files list")
                files = payload["files"]
                if len(files) > MAX_COMPARISON_ACTIVITIES:
                    raise ValueError("Too many files to look up")
                results = []
                for item in files:
                    if not isinstance(item, dict):
                        raise ValueError("Each lookup entry must be an object")
                    name = str(item.get("name", "")).strip()
                    size = item.get("size")
                    digest = str(item.get("sha256", "")).strip()
                    if (
                        not name
                        or isinstance(size, bool)
                        or not isinstance(size, int)
                        or size < 0
                    ):
                        raise ValueError("Each lookup entry needs a name and size")
                    if not re.fullmatch(r"[0-9a-f]{64}", digest):
                        raise ValueError("Each lookup entry needs a sha256 digest")
                    results.append({
                        "reused": activity_file_matches(name, size, digest),
                    })
                self.send_json(200, {"files": results})
                return
            if path == "/api/activity-cache":
                content_type = self.headers.get("Content-Type", "")
                if content_type.split(";", 1)[0].strip().lower() != "application/octet-stream":
                    raise UnsupportedMediaType("Content-Type must be application/octet-stream")
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0 or length > MAX_ACTIVITY_FILE:
                    raise ValueError("Activity file is missing or too large")
                raw_name = unquote(self.headers.get("X-File-Name", ""))
                if not raw_name:
                    raise ValueError("X-File-Name is required")
                file_id = cache_activity_file(raw_name, self.rfile.read(length))
                self.send_json(200, {"file": {
                    "id": file_id,
                    "name": Path(raw_name).name,
                    "size": length,
                }})
                return
            if path == "/api/workouts":
                payload = self.read_body()
                normalized = normalize_template(payload)
                slug = str(payload.get("slug", "")).strip() if isinstance(payload, dict) else ""
                slug = slugify(slug or normalized["name"])
                write_json(WORKOUTS / f"{slug}.json", normalized)
                self.send_json(200, {"template": {"slug": slug, **normalized}})
                return
            if path == "/api/attachments":
                payload = self.read_body()
                if not isinstance(payload, dict):
                    raise ValueError("Attachment request must be an object")
                activity_key = str(payload.get("activityKey", "")).strip()
                if not activity_key:
                    raise ValueError("activityKey is required")
                slug = str(payload.get("slug", "")).strip()
                attachments = read_attachments()
                if slug:
                    if not template_path(slug).exists():
                        self.send_json(404, {"error": "Template not found"})
                        return
                    attachments[activity_key] = slug
                else:
                    attachments.pop(activity_key, None)
                write_attachments(attachments)
                self.send_json(200, {"attachments": attachments})
                return
            if path == "/api/profile":
                payload = self.read_body()
                raw = payload.get("profile") if isinstance(payload, dict) and "profile" in payload else payload
                normalized = normalize_profile(raw)
                write_json(PROFILE_FILE, normalized)
                self.send_json(200, {"profile": normalized})
                return
            if path == "/api/settings":
                payload = self.read_body()
                raw = payload.get("settings") if isinstance(payload, dict) and "settings" in payload else payload
                normalized = normalize_settings(raw)
                write_json(SETTINGS_FILE, normalized)
                self.send_json(200, {"settings": normalized})
                return
            if path == "/api/activity-overrides":
                payload = self.read_body()
                normalized = normalize_activity_overrides(payload)
                document = read_activity_overrides()
                document.setdefault("version", 1)
                document["generatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%d")
                document["activities"] = normalized["activities"]
                write_json(OVERRIDES_FILE, document)
                self.send_json(200, document)
                return
            if path == "/api/comparisons":
                payload = self.read_body()
                normalized = normalize_comparison(payload)
                slug = str(payload.get("slug", "")).strip() if isinstance(payload, dict) else ""
                slug = slugify(slug or normalized["name"])
                saved = {
                    "name": normalized["name"],
                    "savedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "state": normalized["state"],
                }
                write_json(comparison_path(slug), saved)
                self.send_json(200, {"comparison": {
                    "slug": slug,
                    "name": saved["name"],
                    "savedAt": saved["savedAt"],
                }})
                return
            self.send_json(404, {"error": "Unknown API endpoint"})
        except UnsupportedMediaType as exc:
            self.send_json(415, {"error": str(exc)})
        except ValueError as exc:
            self.send_json(400, {"error": str(exc)})
        except OSError as exc:
            self.send_json(500, {"error": f"Could not save local data: {exc}"})

    def do_DELETE(self):
        if not self.origin_allowed():
            self.send_json(403, {"error": "Cross-origin request rejected"})
            return
        path = self.api_path()
        if path.startswith("/api/workouts/"):
            prefix = "/api/workouts/"
            try:
                slug = slugify(unquote(path[len(prefix):]))
                target = WORKOUTS / f"{slug}.json"
                if target.exists():
                    target.unlink()
                attachments = read_attachments()
                changed = False
                for key in list(attachments):
                    if attachments[key] == slug:
                        del attachments[key]
                        changed = True
                if changed:
                    write_attachments(attachments)
                self.send_json(200, {"ok": True})
            except OSError as exc:
                self.send_json(500, {"error": f"Could not delete template: {exc}"})
            return
        if path.startswith("/api/comparisons/"):
            prefix = "/api/comparisons/"
            try:
                slug = slugify(unquote(path[len(prefix):]))
                target = comparison_path(slug)
                if target.exists():
                    target.unlink()
                self.send_json(200, {"ok": True})
            except OSError as exc:
                self.send_json(500, {"error": f"Could not delete comparison: {exc}"})
            return
        self.send_json(404, {"error": "Unknown API endpoint"})


def main() -> None:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    WORKOUTS.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", port), WorkoutHandler)
    print(f"Overlay: http://127.0.0.1:{port}/")
    print(f"Workout templates: {WORKOUTS}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
