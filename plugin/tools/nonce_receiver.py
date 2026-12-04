"""Verify one synthetic HTTP callback without retaining its raw body.

Run from the workspace root, for an authorized local test::

    python <plugin>/tools/nonce_receiver.py --workspace . --nonce TEST_NONCE --expected-marker TEST_MARKER \
      --out evidence/callback-test/receipt.json --timeout 60

Send ``POST /callback`` to the printed loopback port, with ``X-Proof-Nonce``
set to the nonce and a raw body equal to the expected marker. Only an exact
nonce and body match ends the listener. The receipt stores hashes and metadata,
never the nonce or body. Use a fresh, nonsecret synthetic nonce and marker.
Non-loopback binding requires ``--allow-non-loopback`` explicitly.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import hmac
import ipaddress
import json
import re
import subprocess
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


WORKSPACE = Path(__file__).resolve().parents[1]
MAX_BODY_LIMIT = 4096


def configure_workspace(path: Path) -> None:
    """Select a real git workspace before opening a listener or writing a receipt."""
    root = path.expanduser().resolve()
    if not root.is_dir() or not (root / ".git").exists():
        raise ValueError("--workspace must name an existing git workspace root")
    global WORKSPACE
    WORKSPACE = root


def _is_loopback_host(host: str) -> bool:
    if host.lower() == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def validate_output_path(path: Path) -> Path:
    """Require a new JSON path in this workspace that Git ignores."""
    resolved = path.resolve()
    try:
        relative = resolved.relative_to(WORKSPACE)
    except ValueError as exc:
        raise ValueError("output must stay inside the research workspace") from exc
    if resolved.suffix.lower() != ".json":
        raise ValueError("output must be a JSON file")
    ignored = subprocess.run(
        ["git", "check-ignore", "--quiet", "--no-index", "--", str(relative)],
        cwd=WORKSPACE,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    if ignored.returncode != 0:
        raise ValueError("output must be in a gitignored path")
    if resolved.exists():
        raise ValueError("output already exists; choose a new path")
    return resolved


def write_result(path: Path, result: dict) -> Path:
    """Write one metadata-only receipt without replacing an existing file."""
    resolved = validate_output_path(path)
    resolved.parent.mkdir(parents=True, exist_ok=True)
    with resolved.open("x", encoding="utf-8") as handle:
        json.dump(result, handle, indent=2, sort_keys=True)
        handle.write("\n")
    return resolved


class OneShotReceiver:
    """Local, one-match HTTP listener. Rejected requests do not end the run."""

    def __init__(
        self,
        *,
        nonce: str,
        expected_marker: bytes,
        bind: str = "127.0.0.1",
        port: int = 0,
        timeout: float = 60,
        max_body: int = MAX_BODY_LIMIT,
        allow_non_loopback: bool = False,
    ) -> None:
        if not re.fullmatch(r"[A-Za-z0-9._-]{8,128}", nonce):
            raise ValueError("nonce must be 8-128 ASCII letters, digits, dot, dash, or underscore")
        if not 0 < len(expected_marker) <= max_body:
            raise ValueError("expected marker must be nonempty and fit max_body")
        if not 0 < max_body <= MAX_BODY_LIMIT:
            raise ValueError("max_body must be between 1 and 4096")
        if not 0 < timeout <= 300:
            raise ValueError("timeout must be between 0 and 300 seconds")
        if not _is_loopback_host(bind) and not allow_non_loopback:
            raise ValueError("non-loopback bind requires allow_non_loopback=True")

        self.nonce = nonce
        self.expected_marker = expected_marker
        self.bind = bind
        self.timeout = timeout
        self.max_body = max_body
        self.result: dict | None = None
        self.last_observation: dict | None = None
        receiver = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args: object) -> None:
                # The default logger can print URL or header material.
                pass

            def setup(self) -> None:
                super().setup()
                self.connection.settimeout(2)

            def do_POST(self) -> None:
                if self.path != "/callback":
                    self.send_error(404)
                    return
                supplied = self.headers.get("X-Proof-Nonce", "")
                if not hmac.compare_digest(supplied, receiver.nonce):
                    self.send_error(403)
                    return
                lengths = self.headers.get_all("Content-Length", [])
                if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdigit():
                    self.send_error(411)
                    return
                length = int(lengths[0])
                if not 0 < length <= receiver.max_body:
                    self.send_error(413)
                    return
                try:
                    body = self.rfile.read(length)
                except TimeoutError:
                    self.send_error(408)
                    return
                if len(body) != length:
                    self.send_error(400)
                    return
                matched = hmac.compare_digest(body, receiver.expected_marker)
                observation = {
                    "schema": "nonce-callback-receipt/v1",
                    "captured_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
                    "source_ip": self.client_address[0],
                    "body_length": len(body),
                    "body_sha256": hashlib.sha256(body).hexdigest(),
                    "nonce_sha256": hashlib.sha256(receiver.nonce.encode("utf-8")).hexdigest(),
                    "expected_marker_sha256": hashlib.sha256(receiver.expected_marker).hexdigest(),
                    "marker_match": matched,
                    "received": True,
                }
                receiver.last_observation = observation
                if not matched:
                    self.send_error(422)
                    return
                receiver.result = observation
                self.send_response(204)
                self.end_headers()

        self.server = HTTPServer((bind, port), Handler)
        self.port = self.server.server_port

    def serve(self) -> dict:
        """Handle requests until one exact match or the bounded timeout."""
        deadline = time.monotonic() + self.timeout
        try:
            while self.result is None and time.monotonic() < deadline:
                self.server.timeout = min(0.25, max(0.01, deadline - time.monotonic()))
                self.server.handle_request()
        finally:
            self.server.server_close()
        if self.result is None:
            self.result = self.last_observation or {
                "schema": "nonce-callback-receipt/v1",
                "captured_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
                "source_ip": None,
                "body_length": None,
                "body_sha256": None,
                "nonce_sha256": hashlib.sha256(self.nonce.encode("utf-8")).hexdigest(),
                "expected_marker_sha256": hashlib.sha256(self.expected_marker).hexdigest(),
                "marker_match": False,
                "received": False,
            }
        self.result["completed"] = self.result["marker_match"]
        self.result["timed_out"] = not self.result["completed"]
        return self.result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, required=True,
                        help="explicit git research workspace root")
    parser.add_argument("--nonce", required=True, help="fresh synthetic nonce; omitted from receipt")
    parser.add_argument("--expected-marker", required=True, help="synthetic callback body; omitted from receipt")
    parser.add_argument("--bind", default="127.0.0.1")
    parser.add_argument("--allow-non-loopback", action="store_true")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--timeout", type=float, default=60)
    parser.add_argument("--max-body", type=int, default=MAX_BODY_LIMIT)
    parser.add_argument("--out", type=Path, required=True, help="new gitignored JSON path inside workspace")
    args = parser.parse_args()
    try:
        configure_workspace(args.workspace)
        output = validate_output_path(args.out)
        receiver = OneShotReceiver(
            nonce=args.nonce,
            expected_marker=args.expected_marker.encode("utf-8"),
            bind=args.bind,
            port=args.port,
            timeout=args.timeout,
            max_body=args.max_body,
            allow_non_loopback=args.allow_non_loopback,
        )
        print(f"READY bind={receiver.bind} port={receiver.port}", flush=True)
        result = receiver.serve()
        write_result(output, result)
        print("MATCHED" if result["completed"] else "TIMED_OUT", flush=True)
        return 0 if result["completed"] else 1
    except (OSError, ValueError) as exc:
        parser.exit(2, f"receiver failed: {exc}\n")


if __name__ == "__main__":
    raise SystemExit(main())
