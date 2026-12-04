"""Build an offline, lossless index of the pinned YogSec README list.

This script reads a local Markdown snapshot. It never installs a tool or contacts a
target. The generated index keeps every numbered entry and every linked URL so
duplicates, broken links, and misleading descriptions remain visible.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent
PINNED_COMMIT = "703a037c7ee3240acb3bd3ae9e0d20a4d3f888cf"
PINNED_README_SHA256 = "f3195a80e28554f734ee8e83b73d60e880b5c75df60788960ef0d78f5c490123"
PACKAGED_README_SHA256 = "ec620d442cc54699aba94f8bd418aafa92e33bdb7b5f1bebe38222c141619eb5"
REPOSITORY = "https://github.com/yogsec/API-Pentesting-Tools"
SECTION_RE = re.compile(r"^## (.+)$")
ENTRY_RE = re.compile(r"^(\d+)\.\s+(.+)$")
LINK_RE = re.compile(r"\[([^]]+)\]\(([^)]+)\)")


def key_for(url: str) -> str:
    """Use the URL for identity; two projects with one label stay separate."""
    parsed = urlsplit(url)
    path = parsed.path.rstrip("/").lower()
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}{path}"


def build(source: Path) -> dict:
    raw = source.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if digest != PACKAGED_README_SHA256:
        raise ValueError("packaged README snapshot hash differs from the reviewed copy")
    lines = raw.splitlines(keepends=True)
    if len(lines) < 4 or lines[3].strip() or hashlib.sha256(
        b"".join([*lines[:3], b"      " + lines[3], *lines[4:]])
    ).hexdigest() != PINNED_README_SHA256:
        raise ValueError("packaged README differs from the pinned upstream beyond line 4 whitespace")
    markdown = raw.decode("utf-8")
    category = None
    entries = []
    by_url = {}

    for line in markdown.splitlines():
        heading = SECTION_RE.match(line)
        if heading:
            title = heading.group(1).strip()
            category = title if "Tools for API Testing" in title or title == "API Pentesting Labs" else None
            continue
        entry = ENTRY_RE.match(line)
        if category is None or not entry:
            continue

        links = []
        for name, url in LINK_RE.findall(entry.group(2)):
            identity = key_for(url)
            links.append({"name": name, "url": url, "key": identity})
            tool = by_url.setdefault(identity, {
                "key": identity,
                "name": name,
                "url": url,
                "aliases": [],
                "categories": [],
                "descriptions": [],
            })
            if name != tool["name"] and name not in tool["aliases"]:
                tool["aliases"].append(name)
            if category not in tool["categories"]:
                tool["categories"].append(category)
            if entry.group(2) not in tool["descriptions"]:
                tool["descriptions"].append(entry.group(2))

        entries.append({
            "category": category,
            "number": int(entry.group(1)),
            "description": entry.group(2),
            "links": links,
        })

    tools = sorted(by_url.values(), key=lambda item: (item["name"].casefold(), item["key"]))
    return {
        "schema_version": 1,
        "source": {
            "repository": REPOSITORY,
            "commit": PINNED_COMMIT,
            "readme_sha256": digest,
            "upstream_readme_sha256": PINNED_README_SHA256,
            "normalization": "Removed six trailing spaces on line 4.",
            "license": "MIT for the upstream list only; linked tools have separate licenses",
        },
        "entries": entries,
        "tools": tools,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / "UPSTREAM_README.md")
    parser.add_argument("--out", type=Path, default=ROOT / "inventory.json")
    parser.add_argument("--check", action="store_true", help="compare output without writing")
    args = parser.parse_args()

    inventory = build(args.source)
    encoded = (json.dumps(inventory, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if args.check:
        if not args.out.is_file() or args.out.read_bytes() != encoded:
            print("inventory differs from the pinned README snapshot")
            return 1
    else:
        args.out.write_bytes(encoded)
    tools = [item for item in inventory["tools"] if "API Pentesting Labs" not in item["categories"]]
    print(f"{len(inventory['entries'])} numbered rows, {len(tools)} distinct tool URLs, "
          f"{len(inventory['tools']) - len(tools)} lab URLs")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
