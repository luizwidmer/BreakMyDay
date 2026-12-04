"""Search the pinned external API tooling index without running the tools."""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

from build_inventory import build, key_for


ROOT = Path(__file__).resolve().parent
INVENTORY = ROOT / "inventory.json"
DISPOSITION = ROOT / "disposition.json"
RECEIPTS = (
    ROOT / "install-receipt.json",
    ROOT / "desktop-receipt.json",
    ROOT / "secondary-receipt.json",
)
VALID_INSTALL = {"yes", "no", "conditional"}
VALID_STATUS = {"installed", "already-installed", "failed", "skipped"}
VALID_KIND = {"cli", "desktop", "documentation", "extension", "invalid-link",
              "lab", "server-platform", "web-app", "web-service"}


def read_json(path: Path, default: object = None):
    if not path.is_file():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def installed_by_key() -> dict[str, list[dict]]:
    installed: dict[str, list[dict]] = {}
    for path in RECEIPTS:
        receipt = read_json(path, {"tools": []})
        for item in receipt.get("tools", []):
            if item.get("url"):
                installed.setdefault(key_for(item["url"]), []).append(item)
    return installed


def state(key: str, disposition: dict, receipts: dict) -> str:
    matches = receipts.get(key, [])
    if any(item.get("status") in ("installed", "already-installed") for item in matches):
        return "installed"
    if any(item.get("status") == "failed" for item in matches):
        return "failed"
    if any(item.get("status") == "skipped" for item in matches):
        return "skipped"
    entry = disposition.get(key, {})
    return {"yes": "eligible", "conditional": "conditional", "no": "reference"}.get(
        entry.get("local_install"), "unreviewed"
    )


def matches(tool: dict, terms: list[str], kind: str | None, category: str | None,
            disposition: dict, receipts: dict, installed_only: bool) -> bool:
    info = disposition.get(tool["key"], {})
    if kind and info.get("kind") != kind:
        return False
    if category and not any(category.casefold() in c.casefold() for c in tool["categories"]):
        return False
    if installed_only and state(tool["key"], disposition, receipts) != "installed":
        return False
    haystack = " ".join([tool["name"], *tool["aliases"], tool["url"],
                         *tool["categories"], *tool["descriptions"],
                         info.get("note", "")]).casefold()
    return all(term.casefold() in haystack for term in terms)


def print_tools(tools: list[dict], disposition: dict, receipts: dict) -> None:
    for tool in tools:
        info = disposition.get(tool["key"], {})
        print(f"{tool['name']}\t{state(tool['key'], disposition, receipts)}\t"
              f"{info.get('kind', 'unreviewed')}\t{tool['url']}")
    print(f"{len(tools)} distinct URLs")


def verify(inventory: dict, disposition: dict) -> int:
    errors = []
    if build(ROOT / "UPSTREAM_README.md") != inventory:
        errors.append("inventory differs from the pinned upstream README snapshot")
    keys = {tool["key"] for tool in inventory["tools"]}
    if set(disposition) != keys:
        missing = keys - set(disposition)
        extra = set(disposition) - keys
        errors.append(f"disposition coverage differs: {len(missing)} missing, {len(extra)} extra")
    for key, info in disposition.items():
        if info.get("local_install") not in VALID_INSTALL:
            errors.append(f"invalid local_install for {key}")
        if info.get("kind") not in VALID_KIND:
            errors.append(f"invalid kind for {key}")
        if not info.get("use_mode") or not info.get("note"):
            errors.append(f"missing use_mode or note for {key}")
    for path in RECEIPTS:
        if not path.is_file():
            continue
        receipt = read_json(path)
        if not isinstance(receipt.get("tools"), list):
            errors.append(f"missing tools list in {path.name}")
            continue
        for item in receipt["tools"]:
            if item.get("status") not in VALID_STATUS:
                errors.append(f"invalid receipt status in {path.name}: {item.get('name')}")
            if item.get("url") and key_for(item["url"]) not in keys:
                errors.append(f"receipt URL absent from upstream list: {item['url']}")
    if errors:
        for error in errors:
            print(error, file=sys.stderr)
        return 1
    print(f"verified {len(inventory['entries'])} rows, {len(keys)} URLs, "
          f"{len(disposition)} classifications")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    listing = commands.add_parser("list", help="show distinct URLs")
    listing.add_argument("--kind")
    listing.add_argument("--category")
    listing.add_argument("--installed", action="store_true")
    search = commands.add_parser("search", help="find a tool by words")
    search.add_argument("terms", nargs="+")
    show = commands.add_parser("show", help="show source, classification, and install receipt")
    show.add_argument("term")
    commands.add_parser("summary", help="count entries and install states")
    commands.add_parser("verify", help="check offline snapshot and receipt structure")
    args = parser.parse_args()

    inventory = read_json(INVENTORY)
    disposition = read_json(DISPOSITION, {"classifications": {}})["classifications"]
    receipts = installed_by_key()
    if args.command == "verify":
        return verify(inventory, disposition)
    if args.command == "summary":
        kinds = Counter(disposition.get(item["key"], {}).get("kind", "unreviewed")
                        for item in inventory["tools"])
        states = Counter(state(item["key"], disposition, receipts)
                         for item in inventory["tools"])
        print(f"{len(inventory['entries'])} upstream numbered rows; "
              f"{len(inventory['tools'])} distinct URLs")
        print("Kinds: " + ", ".join(f"{k}={v}" for k, v in sorted(kinds.items())))
        print("States: " + ", ".join(f"{k}={v}" for k, v in sorted(states.items())))
        return 0
    if args.command == "show":
        selected = [item for item in inventory["tools"] if matches(
            item, [args.term], None, None, disposition, receipts, False
        )]
        for tool in selected:
            print(json.dumps({
                **tool,
                "disposition": disposition.get(tool["key"]),
                "installations": receipts.get(tool["key"], []),
            }, ensure_ascii=False, indent=2))
        return 0 if selected else 1
    selected = [item for item in inventory["tools"] if matches(
        item,
        args.terms if args.command == "search" else [],
        args.kind if args.command == "list" else None,
        args.category if args.command == "list" else None,
        disposition,
        receipts,
        args.installed if args.command == "list" else False,
    )]
    print_tools(selected, disposition, receipts)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
