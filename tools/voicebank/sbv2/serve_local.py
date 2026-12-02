"""Run a Style-Bert-VITS2 server script bound to 127.0.0.1 only (upstream hard-codes 0.0.0.0).
Usage (cwd = ~/sbv2):  python /path/serve_local.py server_fastapi.py [args...]"""
import runpy, sys, uvicorn

_orig = uvicorn.run
def _run(app, *a, **kw):
    kw["host"] = "127.0.0.1"
    print(f"[serve_local] binding 127.0.0.1:{kw.get('port')}", flush=True)
    return _orig(app, *a, **kw)
uvicorn.run = _run

script = sys.argv[1]
sys.argv = sys.argv[1:]
sys.path.insert(0, ".")
runpy.run_path(script, run_name="__main__")
