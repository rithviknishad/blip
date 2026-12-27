"""What the tests have in place of a phone: a browser, and the push service of its maker."""

import json
import os
from contextlib import contextmanager
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from unittest.mock import patch

from cryptography.hazmat.primitives import hashes, hmac
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.test import override_settings

from blip.alerts.push import CURVE, decode, encode, point_of, private_key


def digest(key, *parts):
    code = hmac.HMAC(key, hashes.SHA256())
    code.update(b"".join(parts))
    return code.finalize()


class Browser:
    """
    Subscribes and reads messages. Written from RFC 8188 and 8291 step by step, and not
    with the functions of `push.py`, so that a mistake there does not hide itself here.
    """

    def __init__(self, endpoint, key=None, auth=None):
        self.endpoint = endpoint
        self.key = private_key(key) if key else ec.generate_private_key(CURVE)
        self.auth = decode(auth) if auth else os.urandom(16)

    def subscription(self):
        """What `PushSubscription.toJSON()` gives."""
        return {
            "endpoint": self.endpoint,
            "expirationTime": None,
            "keys": {"p256dh": encode(point_of(self.key)), "auth": encode(self.auth)},
        }

    def read(self, body):
        salt, size, server = body[:16], int.from_bytes(body[16:20]), body[21:86]
        if body[20] != len(server) or len(body) - 86 > size:
            raise ValueError("This is not one record of RFC 8188.")
        point = ec.EllipticCurvePublicKey.from_encoded_point(CURVE, server)
        first = digest(self.auth, self.key.exchange(ec.ECDH(), point))
        names = b"WebPush: info\0" + point_of(self.key) + server
        second = digest(salt, digest(first, names, b"\1"))
        key = digest(second, b"Content-Encoding: aes128gcm\0\1")[:16]
        nonce = digest(second, b"Content-Encoding: nonce\0\1")[:12]
        filled = AESGCM(key).decrypt(nonce, body[86:], None)
        text, end, rest = filled.rstrip(b"\0").rpartition(b"\2")
        if not end or rest:
            raise ValueError("The text has no end.")
        return text


class PushService:
    """
    Listens on this machine, keeps what comes, and answers with `status`, or closes the
    connection without a word when that is None.
    """

    def __init__(self, test):
        self.received = []
        self.status = {}
        service = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                service.received.append((self.path, self.headers, body))
                status = service.status.get(self.path, 201)
                if status is None:
                    self.connection.close()
                    return
                self.send_response(status)
                if status == 307:  # noqa: PLR2004
                    self.send_header("Location", f"{service.origin}/elsewhere")
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.origin = f"http://127.0.0.1:{self.server.server_port}"
        Thread(target=self.server.serve_forever, args=[0.01], daemon=True).start()
        test.addCleanup(self.close)
        settings = override_settings(BLIP_PUSH_SERVICES=[self.origin])
        settings.enable()
        test.addCleanup(settings.disable)

    def close(self):
        self.server.shutdown()
        self.server.server_close()

    def messages(self, browser):
        """What this browser got, as it shows it."""
        return [
            json.loads(browser.read(body))
            for path, _, body in self.received
            if browser.endpoint == self.origin + path
        ]


@contextmanager
def clock(text):
    """Stops the clock of the server, such as at "2026-12-28T06:25:00+05:30"."""
    now = datetime.fromisoformat(text)
    with patch("django.utils.timezone.now", return_value=now):
        yield
