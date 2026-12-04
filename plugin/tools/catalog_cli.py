"""Find and verify the portable tools in this plugin's ``tools/catalog.json``.

Usage from the plugin root::

    python tools/catalog_cli.py list
    python tools/catalog_cli.py search evidence
    python tools/catalog_cli.py show evidence-manifest
    python tools/catalog_cli.py verify

The catalog holds metadata and paths, never credentials. ``verify`` checks
workspace containment, file existence, and an optional pinned SHA-256; it
does not execute any catalogued tool or make network requests.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any


WORKSPACE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CATALOG = Path(__file__).with_name("catalog.json")
REQUIRED_FIELDS = (
    "id", "path", "category", "status", "summary", "dependencies",
    "scope_notes", "side_effects", "reviewed_on",
)
ID_RE = re.compile(r"[a-z0-9][a-z0-9._-]*\Z")
SHA256_RE = re.compile(r"[0-9a-fA-F]{64}\Z")


class CatalogError(ValueError):
    """The catalog metadata is invalid or points outside the workspace."""


def resolve_tool_path(raw_path: str, workspace_root: Path) -> Path:
    """Resolve one catalog path while rejecting absolute paths and escapes."""
    candidate = Path(raw_path)
    if candidate.is_absolute() or candidate.drive or not raw_path or raw_path.startswith(("\\", "/")):
        raise CatalogError(f"path must be workspace-relative: {raw_path!r}")
    root = workspace_root.resolve()
    resolved = (root / candidate).resolve()
    try:
        resolved.relative_to(root)
    except ValueError as exc:
        raise CatalogError(f"path escapes workspace: {raw_path!r}") from exc
    return resolved


def load_catalog(catalog_path: Path, workspace_root: Path = WORKSPACE_ROOT) -> list[dict[str, Any]]:
    """Load v1 metadata, validating shape and containment but not file hashes."""
    try:
        data = json.loads(catalog_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise CatalogError(f"cannot read catalog: {exc}") from exc
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("tools"), list):
        raise CatalogError("expected a version 1 catalog with a tools list")

    seen: set[str] = set()
    for index, entry in enumerate(data["tools"]):
        if not isinstance(entry, dict):
            raise CatalogError(f"tools[{index}] must be an object")
        missing = [field for field in REQUIRED_FIELDS if field not in entry]
        if missing:
            raise CatalogError(f"tools[{index}] missing: {', '.join(missing)}")
        tool_id = entry["id"]
        if not isinstance(tool_id, str) or not ID_RE.fullmatch(tool_id):
            raise CatalogError(f"tools[{index}] has invalid id")
        if tool_id in seen:
            raise CatalogError(f"duplicate id: {tool_id}")
        seen.add(tool_id)
        for field in ("path", "category", "status", "summary", "scope_notes", "side_effects"):
            if not isinstance(entry[field], str) or not entry[field].strip():
                raise CatalogError(f"{tool_id}: {field} must be a nonempty string")
        if not isinstance(entry["dependencies"], list) or any(
            not isinstance(item, str) or not item.strip() for item in entry["dependencies"]
        ):
            raise CatalogError(f"{tool_id}: dependencies must be a list of strings")
        try:
            dt.date.fromisoformat(entry["reviewed_on"])
        except (ValueError, TypeError) as exc:
            raise CatalogError(f"{tool_id}: reviewed_on must be YYYY-MM-DD") from exc
        digest = entry.get("sha256")
        if digest is not None and (not isinstance(digest, str) or not SHA256_RE.fullmatch(digest)):
            raise CatalogError(f"{tool_id}: sha256 must be a 64-character hex digest or null")
        resolve_tool_path(entry["path"], workspace_root)
    return data["tools"]


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_entries(entries: list[dict[str, Any]], workspace_root: Path = WORKSPACE_ROOT) -> list[dict[str, str]]:
    """Return one safe metadata-only verification result per entry."""
    results = []
    for entry in entries:
        path = resolve_tool_path(entry["path"], workspace_root)
        if not path.is_file():
            status = "missing"
        elif entry.get("sha256"):
            try:
                status = "ok" if file_sha256(path) == entry["sha256"].lower() else "drift"
            except OSError:
                status = "unreadable"
        else:
            status = "ok"
        results.append({"id": entry["id"], "status": status, "path": entry["path"]})
    return results


def search_entries(entries: list[dict[str, Any]], query: str) -> list[dict[str, Any]]:
    needle = query.casefold()
    return [entry for entry in entries if needle in " ".join(
        [entry[field] for field in ("id", "category", "status", "summary", "scope_notes")]
        + entry["dependencies"]
    ).casefold()]


def print_table(entries: list[dict[str, Any]]) -> None:
    if not entries:
        print("No matching tools.")
        return
    width = max(2, *(len(entry["id"]) for entry in entries))
    for entry in entries:
        print(f"{entry['id']:<{width}}  {entry['status']:<9}  {entry['category']:<14}  {entry['path']}")


def main(argv: list[str] | None = None, workspace_root: Path = WORKSPACE_ROOT) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("list", "search", "show", "verify"))
    parser.add_argument("query", nargs="?", help="search text or tool ID")
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG)
    parser.add_argument("--category", help="filter list by category")
    parser.add_argument("--status", help="filter list by status")
    parser.add_argument("--json", action="store_true", help="emit machine-readable JSON")
    args = parser.parse_args(argv)
    if args.command in ("search", "show") and not args.query:
        parser.error(f"{args.command} requires a query or tool ID")
    if args.command in ("list", "verify") and args.query:
        parser.error(f"{args.command} does not accept a query")
    try:
        entries = load_catalog(args.catalog, workspace_root)
    except CatalogError as exc:
        print(f"catalog error: {exc}", file=sys.stderr)
        return 2
    if args.command == "verify":
        results = verify_entries(entries, workspace_root)
        if args.json:
            print(json.dumps(results, indent=2))
        else:
            for item in results:
                print(f"{item['status']:<7} {item['id']}: {item['path']}")
        return 0 if all(item["status"] == "ok" for item in results) else 1
    if args.command == "show":
        match = next((entry for entry in entries if entry["id"] == args.query), None)
        if match is None:
            print(f"unknown tool: {args.query}", file=sys.stderr)
            return 1
        print(json.dumps(match, indent=2))
        return 0
    if args.command == "search":
        entries = search_entries(entries, args.query)
    if args.category:
        entries = [entry for entry in entries if entry["category"] == args.category]
    if args.status:
        entries = [entry for entry in entries if entry["status"] == args.status]
    if args.json:
        print(json.dumps(entries, indent=2))
    else:
        print_table(entries)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
