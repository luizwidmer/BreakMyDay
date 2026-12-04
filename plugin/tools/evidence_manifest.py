"""Create a key-safe manifest for existing, authorized evidence files.

This tool does not fetch, copy, redact, replace, or delete proof. It writes only
metadata to a gitignored path in an explicitly selected research workspace. Production proofs still need
the user-inspection gate in AGENTS.md before a shareable copy is prepared.

Example, from the workspace root::

    python <plugin>/tools/evidence_manifest.py --workspace . \
      --environment local-lab --actor "restricted lab user" \
      --target "owned loopback appliance" \
      --file evidence/case/request.json --file evidence/case/response.json \
      --secret-env-file evidence/example/lab.env \
      --out evidence/case/MANIFEST.json

Exit 0 means no configured secret values or generic secret indicators were
detected. Exit 2 means a review flag was detected; the manifest is preserved.
The scan is a heuristic, not a guarantee that evidence is safe to share.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path


WORKSPACE = Path(__file__).resolve().parents[1]
CHUNK_SIZE = 1024 * 1024
INDICATORS = {
    "pem_private_key": re.compile(rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----"),
    "jwt_like": re.compile(rb"\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b"),
    "bearer_header": re.compile(rb"(?i)\bauthorization\s*:\s*bearer\s+\S+"),
    # GitLab Runner and other colorized CLIs can split `token=value` with an
    # ANSI SGR sequence. A short visible prefix can still be sensitive, so
    # flag assignments even when they are too short to match the JWT shape.
    "credential_assignment": re.compile(
        rb"(?i)\b(?:token|api[_-]?key|password)"
        rb"(?:\x1b\[[0-9;]*m)?\s*[:=]\s*"
        rb"(?:\x1b\[[0-9;]*m)?[A-Za-z0-9._~+/-]{4,}"
    ),
}


def configure_workspace(path: Path) -> None:
    """Select a real git workspace before touching evidence paths."""
    root = path.expanduser().resolve()
    if not root.is_dir() or not (root / ".git").exists():
        raise ValueError("--workspace must name an existing git workspace root")
    global WORKSPACE
    WORKSPACE = root


def _inside_workspace(path: Path) -> Path:
    resolved = path.resolve()
    try:
        resolved.relative_to(WORKSPACE)
    except ValueError as exc:
        raise ValueError("path must stay inside the research workspace") from exc
    return resolved


def _gitignored(path: Path) -> bool:
    relative = path.relative_to(WORKSPACE)
    completed = subprocess.run(
        ["git", "check-ignore", "--quiet", "--no-index", "--", str(relative)],
        cwd=WORKSPACE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        check=False,
    )
    return completed.returncode == 0


def validate_output_path(path: Path) -> Path:
    """Refuse manifests that could be committed or escape the workspace."""
    resolved = _inside_workspace(path)
    if not _gitignored(resolved):
        raise ValueError("output must be in a gitignored path")
    if resolved.exists():
        raise ValueError("output manifest already exists; choose a new path")
    return resolved


def _known_secrets(env_file: Path | None) -> tuple[bytes, ...]:
    if env_file is None:
        return ()
    # Some lab credential stores intentionally live outside the repository.
    # The caller names this file explicitly; its path and values are omitted
    # from the manifest and CLI output.
    source = env_file.expanduser().resolve()
    if not source.is_file():
        raise ValueError("secret environment file must be an existing file")
    values: set[bytes] = set()
    for raw_line in source.read_bytes().splitlines():
        line = raw_line.strip()
        if not line or line.startswith(b"#") or b"=" not in line:
            continue
        value = line.split(b"=", 1)[1].strip()
        if len(value) >= 2 and value[:1] == value[-1:] and value[:1] in (b"'", b'"'):
            value = value[1:-1]
        if len(value) >= 8:
            values.add(value)
    return tuple(values)


def inspect_file(path: Path, secrets: tuple[bytes, ...] = ()) -> dict[str, object]:
    """Stream a file and return hashes and *names* of possible secret indicators."""
    source = _inside_workspace(path)
    if not source.is_file():
        raise ValueError("each input must be an existing regular file")
    digest = hashlib.sha256()
    names: set[str] = set()
    known_hits: set[int] = set()
    overlap_size = max((512, *(len(value) for value in secrets))) - 1
    previous = b""
    total = 0
    with source.open("rb") as stream:
        while chunk := stream.read(CHUNK_SIZE):
            total += len(chunk)
            digest.update(chunk)
            window = previous + chunk
            for name, pattern in INDICATORS.items():
                if pattern.search(window):
                    names.add(name)
            for index, value in enumerate(secrets):
                if value in window:
                    known_hits.add(index)
            previous = window[-overlap_size:]
    return {
        "path_relative": source.relative_to(WORKSPACE).as_posix(),
        "path_absolute": str(source),
        "size_bytes": total,
        "sha256": digest.hexdigest(),
        "known_secret_values_present": bool(known_hits),
        "known_secret_value_count": len(known_hits),
        "indicators": sorted(names),
    }


def build_manifest(
    *, files: list[Path], actor: str, target: str, environment: str,
    output: Path, secret_env_file: Path | None = None,
) -> dict[str, object]:
    destination = validate_output_path(output)
    if environment not in ("local-lab", "production"):
        raise ValueError("environment must be local-lab or production")
    if not actor.strip() or not target.strip():
        raise ValueError("actor and target are required")
    secrets = _known_secrets(secret_env_file)
    metadata = (actor + "\n" + target).encode("utf-8")
    if any(value in metadata for value in secrets):
        raise ValueError("actor or target contains a configured secret value")
    selected = []
    seen: set[Path] = set()
    for file in files:
        source = _inside_workspace(file)
        if source == destination or source in seen:
            continue
        selected.append(source)
        seen.add(source)
    if not selected:
        raise ValueError("no input files remain after excluding the output manifest")
    records = [inspect_file(file, secrets) for file in selected]
    review_flags = sum(
        bool(record["known_secret_values_present"] or record["indicators"])
        for record in records
    )
    return {
        "schema": "research-evidence-manifest/v1",
        "captured_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "actor": actor.strip(),
        "target": target.strip(),
        "environment": environment,
        "production_user_inspection_required": environment == "production",
        "production_user_inspection_status": (
            "pending" if environment == "production" else "not_applicable_local_lab"
        ),
        "file_count": len(records),
        "files_with_secret_review_flags": review_flags,
        "files": records,
    }


def write_manifest(output: Path, manifest: dict[str, object]) -> Path:
    destination = validate_output_path(output)
    destination.parent.mkdir(parents=True, exist_ok=True)
    data = (json.dumps(manifest, indent=2, sort_keys=True) + "\n").encode("utf-8")
    handle, temporary_name = tempfile.mkstemp(
        prefix=".manifest-", suffix=".tmp", dir=destination.parent
    )
    try:
        with os.fdopen(handle, "wb") as stream:
            stream.write(data)
        os.replace(temporary_name, destination)
    finally:
        if os.path.exists(temporary_name):
            os.unlink(temporary_name)
    return destination


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("--file", action="append", type=Path, required=True)
    parser.add_argument("--workspace", type=Path, required=True,
                        help="explicit git research workspace root")
    parser.add_argument("--actor", required=True)
    parser.add_argument("--target", required=True)
    parser.add_argument("--environment", choices=("local-lab", "production"), required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--secret-env-file", type=Path)
    args = parser.parse_args(argv)
    try:
        configure_workspace(args.workspace)
        manifest = build_manifest(
            files=args.file, actor=args.actor, target=args.target,
            environment=args.environment, output=args.out,
            secret_env_file=args.secret_env_file,
        )
        destination = write_manifest(args.out, manifest)
    except (OSError, ValueError) as exc:
        parser.exit(1, "evidence manifest failed: " + str(exc) + "\n")
    flagged = manifest["files_with_secret_review_flags"]
    print(
        f"manifest={destination} files={manifest['file_count']} "
        f"review_flags={flagged} "
        f"production_user_inspection_required={manifest['production_user_inspection_required']}"
    )
    return 2 if flagged else 0


if __name__ == "__main__":
    sys.exit(main())
