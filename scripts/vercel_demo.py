"""Build a minimal Vercel static upload with same-origin API and evidence routes."""
import argparse
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def build(origin, out):
    if not re.fullmatch(r"https://[a-z0-9-]+\.onrender\.com", origin):
        raise ValueError("Provide the HTTPS origin of your own Render service")
    out.mkdir(parents=True, exist_ok=False)
    files = subprocess.check_output(["git", "ls-files", "static"], cwd=ROOT, text=True)
    for name in files.splitlines():
        source = ROOT / name
        if source.is_symlink() or source.suffix not in {".html", ".js", ".css", ".png", ".ico"}:
            raise ValueError("Unexpected static file")
        dest = out / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        data = source.read_bytes()
        if source.suffix == ".html":
            data = data.replace(b"<body>", b"<body data-demo>")
        if name == "static/index.html":
            data = data.replace(b"<body data-demo>", b"<body data-demo data-sample>")
        dest.write_bytes(data)
    sample = ROOT / "sample_images" / "sample_compliant.png"
    (out / "static" / sample.name).write_bytes(sample.read_bytes())
    views = {"/": "landing", "/login": "landing", "/inspect": "index", "/supervise": "supervise/index"}
    rewrites = [dict(source=url, destination=f"/static/{page}.html") for url, page in views.items()]
    for route in ("/api/:path*", "/files/:path*"):
        rewrites.append(dict(source=route, destination=origin + route))
    headers = [dict(key="Cache-Control", value="private, no-store"),
               dict(key="Permissions-Policy", value="geolocation=(), camera=(self)"),
               dict(key="X-Content-Type-Options", value="nosniff"),
               dict(key="X-Frame-Options", value="DENY")]
    config = dict(rewrites=rewrites, headers=[dict(source="/(.*)", headers=headers)])
    (out / "vercel.json").write_text(json.dumps(config, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin")
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    build(args.origin, args.out)
