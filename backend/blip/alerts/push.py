"""
Web push: encrypts a message for one browser, and hands it to the push service of that
browser (RFC 8030, 8188, 8291 and 8292).

No line of the log, and no error, holds the message or the address of a subscription.
"""

import json
import os
import re
import time
from base64 import urlsafe_b64decode, urlsafe_b64encode
from enum import StrEnum
from urllib.parse import urlsplit

import jwt
import requests
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from django.conf import settings
from urllib3.exceptions import ConnectTimeoutError, NewConnectionError, SSLError

CURVE = ec.SECP256R1()
RECORD_SIZE = 4096
# Every message is filled up to this size, so its length says nothing about the title.
PADDED = 1024
PASS_SECONDS = 12 * 60 * 60  # a push service refuses one that is good for over a day
TIMEOUT = (5, 10)  # seconds to connect, and to answer


class Outcome(StrEnum):
    sent = "sent"
    gone = "gone"  # the browser has ended this subscription
    not_yet = "not yet"  # it surely did not arrive, and may a moment later
    refused = "refused"
    unknown = "unknown"  # no answer: it may have arrived, so it is not sent again


def encode(data):
    return urlsafe_b64encode(data).rstrip(b"=").decode()


def decode(text):
    return urlsafe_b64decode(text + "=" * (-len(text) % 4))


def new_key():
    """A private key, as text."""
    number = ec.generate_private_key(CURVE).private_numbers().private_value
    return encode(number.to_bytes(32))


def private_key(text):
    return ec.derive_private_key(int.from_bytes(decode(text)), CURVE)


def point_of(key):
    return key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)


def public_key(text):
    """The half that a browser needs to subscribe."""
    return encode(point_of(private_key(text)))


def read_point(text):
    """The public key of a browser. A ValueError when it is none."""
    return ec.EllipticCurvePublicKey.from_encoded_point(CURVE, decode(text))


def is_push_service(endpoint):
    """
    Whether an address belongs to a push service that we know. Without this, a
    subscription could make the server send requests anywhere.
    """
    parts = urlsplit(endpoint)
    origin = f"{parts.scheme}://{parts.netloc}"
    return any(
        re.fullmatch(re.escape(known).replace(r"\*", "[a-z0-9.-]+"), origin)
        for known in settings.BLIP_PUSH_SERVICES
    )


def encrypt(plain, p256dh, auth, *, size=PADDED, salt=None, key=None):
    """`salt` and `key` are random. Only the test with the numbers of the RFC sets them."""
    salt = salt or os.urandom(16)
    key = key or ec.generate_private_key(CURVE)
    ours, browser = point_of(key), read_point(p256dh)

    def derive(length, salt, secret, info):
        return HKDF(SHA256(), length, salt, info).derive(secret)

    secret = derive(
        32,
        decode(auth),
        key.exchange(ec.ECDH(), browser),
        b"WebPush: info\0" + decode(p256dh) + ours,
    )
    content_key = derive(16, salt, secret, b"Content-Encoding: aes128gcm\0")
    nonce = derive(12, salt, secret, b"Content-Encoding: nonce\0")
    header = salt + RECORD_SIZE.to_bytes(4) + bytes([len(ours)]) + ours
    # The byte 2 ends the text. What follows is filling.
    filled = (plain + b"\2").ljust(size, b"\0")
    return header + AESGCM(content_key).encrypt(nonce, filled, None)


def authorization(endpoint, key):
    """A pass for one push service. It says who sends, and whom to ask about it."""
    parts = urlsplit(endpoint)
    claims = {
        "aud": f"{parts.scheme}://{parts.netloc}",
        "exp": int(time.time()) + PASS_SECONDS,
        "sub": settings.BLIP_PUSH_CONTACT,
    }
    token = jwt.encode(claims, private_key(key), algorithm="ES256")
    return f"vapid t={token}, k={public_key(key)}"


def send(subscription, message, key, seconds):
    """The push service keeps it for so many seconds while the device is out of reach."""
    text = json.dumps(message, ensure_ascii=False).encode()
    try:
        response = requests.post(
            subscription.endpoint,
            data=encrypt(text, subscription.p256dh, subscription.auth),
            headers={
                "Authorization": authorization(subscription.endpoint, key),
                "Content-Encoding": "aes128gcm",
                "Content-Type": "application/octet-stream",
                "TTL": str(seconds),
                "Urgency": "high",
            },
            timeout=TIMEOUT,
            allow_redirects=False,
        )
    except requests.RequestException as error:
        return outcome_of_error(error)
    return outcome_of(response.status_code)


def outcome_of(status):
    if status in (requests.codes.not_found, requests.codes.gone):
        return Outcome.gone
    if status == requests.codes.too_many_requests or status >= 500:  # noqa: PLR2004
        return Outcome.not_yet
    return Outcome.sent if status // 100 == 2 else Outcome.refused  # noqa: PLR2004


def outcome_of_error(error):
    """Only a connection that was never made is sure to have delivered nothing."""
    cause = error.args[0] if error.args else None
    reason = getattr(cause, "reason", None)
    never = (NewConnectionError, ConnectTimeoutError, SSLError)
    return Outcome.not_yet if isinstance(reason, never) else Outcome.unknown
