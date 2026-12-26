"""Local preview server that mimics the production URL rewrites in .htaccess.

Plain static servers (python -m http.server, live-server, ...) ignore .htaccess,
so clean URLs such as /spellcasters/some-slug return 404 locally even though they
work on Hostinger. Run this instead:

    python scripts/dev_server.py          # http://localhost:9000
    python scripts/dev_server.py 8080     # custom port
"""
import http.server
import os
import sys
import urllib.parse

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def _exists(self, rel):
        return os.path.isfile(os.path.join(ROOT, rel.lstrip("/")))

    def translate_path(self, path):
        parsed = urllib.parse.urlsplit(path)
        p = urllib.parse.unquote(parsed.path)

        if p.startswith("/spellcasters/") and not p.endswith(".html") and len(p) > len("/spellcasters/"):
            rest = p[len("/spellcasters/"):].strip("/")
            parts = rest.split("/")
            slug = parts[0]
            if len(parts) == 2 and parts[1].lower() == "review":
                p = "/review.html"  # JS reads the slug from the pretty URL
            elif self._exists("spellcasters/%s.html" % slug):
                p = "/spellcasters/%s.html" % slug
            else:
                p = "/profile.html"  # JS resolves the slug from the URL
        elif p.endswith("/"):
            if self._exists(p + "index.html"):
                p = p + "index.html"
        elif "." not in os.path.basename(p) and self._exists(p + ".html"):
            p = p + ".html"

        return super().translate_path(p)

    def send_error(self, code, message=None, explain=None):
        if code == 404 and self._exists("404.html"):
            body = open(os.path.join(ROOT, "404.html"), "rb").read()
            self.send_response(404)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
            return
        super().send_error(code, message, explain)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 9000
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler) as httpd:
        print("Serving %s at http://localhost:%d  (Ctrl+C to stop)" % (ROOT, port))
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass
