"""Local PayLink biller simulator. Never expose on public interfaces."""
import hashlib
import hmac
import json
import os
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET
from decimal import Decimal, InvalidOperation
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

BILLER = os.environ.get("MOCK_BILLER", "electro")
SECRET = os.environ.get("ELECTRO_MOCK_SECRET", "local-demo-only").encode()
CALLBACK = os.environ.get("TOPUP_CALLBACK_URL", "")
CALLBACK_TOKEN = os.environ.get("TOPUP_CALLBACK_TOKEN", "local-demo-callback")
LOCK = threading.Lock()
RECORDS = {}

def signature(method, path, body):
    data = method.encode() + b"\n" + path.encode() + b"\n" + body
    return hmac.new(SECRET, data, hashlib.sha256).hexdigest()

def callback(reference, status, duplicate):
    time.sleep(float(os.environ.get("TOPUP_CALLBACK_DELAY", "2")))
    with LOCK:
        RECORDS[reference] = status
    if not CALLBACK:
        return
    data = json.dumps({"reference": reference, "status": status}).encode()
    for _ in range(2 if duplicate else 1):
        try:
            req = urllib.request.Request(CALLBACK, data=data,
                                          headers={"Content-Type": "application/json",
                                                   "X-Callback-Token": CALLBACK_TOKEN})
            with urllib.request.urlopen(req, timeout=3):
                pass
        except OSError as exc:
            print(f"Callback delivery failed: {exc}", flush=True)

class Handler(BaseHTTPRequestHandler):
    def write_body(self, code, content_type, data):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def js(self, code, data):
        self.write_body(code, "application/json", json.dumps(data).encode())

    def xml(self, code, fields):
        root = ET.Element("PaymentResult")
        for key, value in fields.items():
            ET.SubElement(root, key).text = value
        self.write_body(code, "application/xml", ET.tostring(root))

    def do_GET(self):
        self.handle_request(b"")

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 <= size <= 64_000:
                return self.js(413, {"error": "request too large"})
            self.handle_request(self.rfile.read(size))
        except (ValueError, KeyError, InvalidOperation, ET.ParseError, TypeError,
                AttributeError) as exc:
            self.js(400, {"error": str(exc)})

    def handle_request(self, body):
        url = urlsplit(self.path)
        path = url.path
        query = parse_qs(url.query)
        if self.command == "GET" and path == "/health":
            return self.js(200, {"status": "ok", "biller": BILLER})
        if BILLER == "electro" and path.startswith("/v2/"):
            expected = signature(self.command, self.path, body)
            if not hmac.compare_digest(expected, self.headers.get("X-Signature", "")):
                return self.js(401, {"error": "invalid signature"})
        if BILLER == "electro":
            v2 = path.startswith("/v2/")
            prefix = "/v2" if v2 else "/v1"
            ref_key = "transactionId" if v2 else "reference"
            status_key = "result" if v2 else "status"
            if self.command == "GET" and path == prefix + "/inquiry":
                meter_key = "meterId" if v2 else "meterNumber"
                if not query.get(meter_key):
                    return self.js(400, {"error": f"{meter_key} required"})
                return self.js(200, {"duePiasters": 35000} if v2 else {"amount": "350.00"})
            if self.command == "GET" and path.startswith(prefix + "/payments/"):
                ref = unquote(path.rsplit("/", 1)[-1])
                with LOCK:
                    state = RECORDS.get(ref, "missing")
                return self.js(200, {ref_key: ref, status_key: state})
            if self.command == "POST" and path == prefix + "/payments":
                payload = json.loads(body)
                ref = payload[ref_key]
                meter_key = "meterId" if v2 else "meterNumber"
                if not isinstance(ref, str) or not ref or not payload.get(meter_key):
                    return self.js(400, {"error": "meter and reference required"})
                if v2 and (type(payload["amountPiasters"]) is not int
                           or payload["amountPiasters"] <= 0):
                    return self.js(400, {"error": "positive integer piasters required"})
                if not v2:
                    parse_amount(payload["amount"])
                mode = self.headers.get("X-Mock-Mode", "success")
                with LOCK:
                    state = RECORDS.setdefault(ref, "failed" if mode == "fail" else "paid")
                if mode == "slow":
                    time.sleep(float(os.environ.get("ELECTRO_SLOW_SECONDS", "12")))
                return self.js(200, {ref_key: ref, status_key: state})
        if BILLER == "aqua" and self.command == "POST" and path == "/soap":
            time.sleep(float(os.environ.get("AQUA_LATENCY_SECONDS", "2")))
            root = ET.fromstring(body)
            if root.tag == "Inquiry" and root.findtext("CustomerNo", "").strip():
                return self.xml(200, {"Code": "00", "DueAmount": "125.00"})
            if root.tag == "Status":
                ref = root.findtext("PaymentRef", "").strip()
                if not ref:
                    return self.xml(400, {"Code": "02", "Message": "Payment reference required"})
                with LOCK:
                    state = RECORDS.get(ref, "missing")
                return self.xml(200, {"Code": {"paid": "00", "failed": "41"}.get(state, "99"),
                                      "PaymentRef": ref})
            if root.tag == "Payment" and root.findtext("CustomerNo", "").strip():
                number = parse_amount(root.findtext("PayAmount", "0"))
                ref = root.findtext("PaymentRef", "").strip()
                if not ref:
                    return self.xml(400, {"Code": "02", "Message": "Payment reference required"})
                fail = number > Decimal("125.00") or self.headers.get("X-Mock-Mode") == "fail"
                with LOCK:
                    state = RECORDS.setdefault(ref, "failed" if fail else "paid")
                if self.headers.get("X-Mock-Mode") == "slow":
                    time.sleep(float(os.environ.get("AQUA_SLOW_SECONDS", "12")))
                return self.xml(200, {"Code": "41" if state == "failed" else "00",
                                      "Message": "Payment refused" if state == "failed" else "Paid",
                                      "PaymentRef": ref})
            return self.xml(400, {"Code": "02", "Message": "Invalid request"})
        if BILLER == "topup":
            if self.command == "GET" and path == "/inquiry":
                if not query.get("phone"):
                    return self.js(400, {"error": "phone required"})
                return self.js(200, {"kind": "customer_entered_amount"})
            if self.command == "GET" and path.startswith("/payments/"):
                ref = unquote(path.rsplit("/", 1)[-1])
                with LOCK:
                    state = RECORDS.get(ref, "missing")
                return self.js(200, {"reference": ref, "status": state})
            if self.command == "POST" and path == "/payments":
                payload = json.loads(body)
                ref = payload["reference"]
                if not isinstance(ref, str) or not ref or not payload.get("phone"):
                    return self.js(400, {"error": "phone and reference required"})
                parse_amount(payload["amount"])
                mode = self.headers.get("X-Mock-Mode", "success")
                with LOCK:
                    fresh = ref not in RECORDS
                    state = RECORDS.setdefault(ref, "accepted")
                self.js(202, {"reference": ref, "status": state})
                if fresh:
                    threading.Thread(target=callback,
                                     args=(ref, "failed" if mode == "fail" else "success",
                                           mode == "duplicate"), daemon=True).start()
                return
        self.js(404, {"error": "unknown route"})

def parse_amount(value):
    if not isinstance(value, str):
        raise ValueError("send an exact decimal string")
    amount = Decimal(value)
    if not amount.is_finite() or amount <= 0 or amount != amount.quantize(Decimal(".01")):
        raise ValueError("send a positive amount with at most two decimal places")
    return amount

if __name__ == "__main__":
    with ThreadingHTTPServer(("0.0.0.0", int(os.environ.get("MOCK_PORT", "8080"))),
                             Handler) as server:
        print(f"mock listening on {server.server_port}", flush=True)
        server.serve_forever()
