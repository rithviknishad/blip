"""
A push service for the checks. It takes every message, and GET answers with what it can see
of them, one line for each. It logs nothing.
"""

from http.server import BaseHTTPRequestHandler, HTTPServer

seen = []


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        scheme = self.headers["Authorization"].split(" ")[0]
        seen.append(f"{scheme} {self.headers['Content-Encoding']} {len(body)}")
        self.answer(201, b"")

    def do_GET(self):
        self.answer(200, "".join(f"{line}\n" for line in seen).encode())

    def answer(self, status, body):
        self.send_response(status)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


HTTPServer(("", 8090), Handler).serve_forever()
