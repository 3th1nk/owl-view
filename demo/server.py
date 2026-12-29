#!/usr/bin/env python3
"""Demo server for owl-view.

Serves the repository root for demo/index.html with two conveniences the
plain `python3 -m http.server` lacks: no-cache headers (safe to iterate on
owl-view.js and the IR samples) and transparent gzip negotiation — IR JSON
is dominated by repetitive cell grids and compresses 60-95%, so the demo
also illustrates the transport size a production server (nginx, Caddy, ...)
achieves with gzip or brotli enabled.

Usage: python3 demo/server.py [port]   (default 8080, binds 127.0.0.1)
"""
import gzip
import io
import os
import sys
from http.server import SimpleHTTPRequestHandler, test
from http import HTTPStatus


REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIN_GZIP_BYTES = 512  # below this, compression is not worth the round trip


class DemoHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            path = os.path.join(path, 'index.html')
        if not os.path.isfile(path):
            self.send_error(HTTPStatus.NOT_FOUND, 'File not found')
            return
        with open(path, 'rb') as f:
            data = f.read()
        ctype = self.guess_type(path)
        if ctype.startswith('text/') or ctype in ('application/javascript', 'application/json'):
            ctype += '; charset=utf-8'
        encoding = ''
        accepts = self.headers.get('Accept-Encoding', '')
        if 'gzip' in accepts.lower() and len(data) >= MIN_GZIP_BYTES and self.compressible(ctype):
            buf = io.BytesIO()
            with gzip.GzipFile(fileobj=buf, mode='wb', compresslevel=6) as gz:
                gz.write(data)
            if len(buf.getvalue()) < len(data):
                data = buf.getvalue()
                encoding = 'gzip'
        self.send_response(HTTPStatus.OK)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        if encoding:
            self.send_header('Content-Encoding', encoding)
            self.send_header('Vary', 'Accept-Encoding')
        self.end_headers()
        self.wfile.write(data)

    @staticmethod
    def compressible(ctype):
        base = ctype.split(';')[0].strip()
        return base in (
            'application/javascript', 'application/json', 'image/svg+xml',
            'text/html', 'text/css', 'text/javascript', 'text/plain',
        )

    def log_message(self, fmt, *args):
        sys.stderr.write('[demo] %s\n' % (fmt % args))


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    DemoHandler.directory = REPO_ROOT
    print(f'serving {REPO_ROOT} at http://127.0.0.1:{port}/ (no-cache, gzip)')
    test(HandlerClass=DemoHandler, port=port)
