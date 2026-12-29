"""S4J sidecar.v1 — single-process multi-service HTTP runtime."""
from __future__ import annotations

import json
import os
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

SERVER_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PYTHON_DIR = os.path.abspath(os.path.dirname(__file__))
for candidate in (SERVER_DIR, PYTHON_DIR, os.path.join(PYTHON_DIR, "special_gas")):
    if candidate not in sys.path:
        sys.path.insert(0, candidate)

PROTOCOL = "sidecar.v1"
TOKEN = os.environ.get("S4J_SIDECAR_TOKEN", "")
PARENT_PID = int(os.environ.get("S4J_SIDECAR_PARENT_PID") or os.getppid())
HOST = "127.0.0.1"

_lock = threading.Lock()
_cancelled = set()


def _log(message):
    sys.stderr.write(str(message) + "\n")
    sys.stderr.flush()


def _rss_mb():
    try:
        if os.name == "nt":
            import ctypes
            from ctypes import wintypes

            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ("cb", wintypes.DWORD),
                    ("PageFaultCount", wintypes.DWORD),
                    ("PeakWorkingSetSize", ctypes.c_size_t),
                    ("WorkingSetSize", ctypes.c_size_t),
                    ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                    ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                    ("PagefileUsage", ctypes.c_size_t),
                    ("PeakPagefileUsage", ctypes.c_size_t),
                ]

            counters = PROCESS_MEMORY_COUNTERS()
            counters.cb = ctypes.sizeof(PROCESS_MEMORY_COUNTERS)
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            psapi = ctypes.WinDLL("psapi", use_last_error=True)
            psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESS_MEMORY_COUNTERS), wintypes.DWORD]
            psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
            if psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                rss = counters.WorkingSetSize / (1024 * 1024)
                return round(rss, 2) if rss > 0 else None
            return None
        with open("/proc/self/statm", "r", encoding="utf-8") as handle:
            pages = int(handle.read().split()[1])
        return round(pages * os.sysconf("SC_PAGE_SIZE") / (1024 * 1024), 2)
    except Exception:
        return None


def _parent_alive():
    if PARENT_PID <= 0:
        return True
    if os.name == "nt":
        try:
            import ctypes
            from ctypes import wintypes

            kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
            kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
            kernel32.OpenProcess.restype = wintypes.HANDLE
            kernel32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
            kernel32.GetExitCodeProcess.restype = wintypes.BOOL
            kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
            kernel32.CloseHandle.restype = wintypes.BOOL
            process_query_limited_information = 0x1000
            still_active = 259
            handle = kernel32.OpenProcess(process_query_limited_information, False, PARENT_PID)
            if not handle:
                # Access denied still means the parent exists; invalid PID does not.
                return ctypes.get_last_error() == 5
            try:
                exit_code = wintypes.DWORD()
                if kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code)):
                    return int(exit_code.value) == still_active
                return True
            finally:
                kernel32.CloseHandle(handle)
        except Exception:
            return True
    try:
        os.kill(PARENT_PID, 0)
        return True
    except OSError:
        return False
    except Exception:
        return True


def _watch_parent():
    while True:
        threading.Event().wait(5.0)
        if not _parent_alive():
            _log("parent process exited; sidecar shutting down")
            os._exit(0)


def _read_json(handler):
    length = int(handler.headers.get("Content-Length") or 0)
    if length > 8 * 1024 * 1024:
        raise ValueError("payload too large")
    raw = handler.rfile.read(length) if length else b"{}"
    if not raw:
        return {}
    return json.loads(raw.decode("utf-8"))


def _dispatch(path, payload):
    request_id = str(payload.get("requestId") or "")
    if request_id and request_id in _cancelled:
        return 499, {"status": "cancelled", "code": "PYTHON_SERVICE_CANCELLED", "message": "请求已取消。"}

    if path == "/v1/special-gas":
        from special_gas_worker import handle
        return 200, {"status": "ok", "result": handle(payload)}
    if path == "/v1/similarity":
        from similarity_worker import handle, check_deps
        missing = check_deps()
        if missing:
            return 503, {"status": "missing", "code": "PYTHON_SERVICE_UNAVAILABLE", "modules": missing, "message": "语义模型依赖不可用。"}
        return 200, handle(payload)
    if path == "/v1/bn":
        from bn_service import handle
        from bn_common import check_deps
        missing = check_deps()
        if missing:
            return 503, {"status": "missing", "code": "PYTHON_SERVICE_UNAVAILABLE", "modules": missing, "message": "BN 依赖不可用。"}
        cmd = payload.get("cmd")
        if cmd in ("inference", "intervention", "mpe") and not payload.get("model"):
            return 400, {"status": "error", "code": "PYTHON_SERVICE_BUSINESS_ERROR", "message": "BN 请求缺少有效 model。"}
        return 200, handle(payload)
    if path == "/v1/causal":
        from causal_service import handle_payload
        return 200, handle_payload(payload)
    if path == "/v1/causal-structural":
        from causal_structural_learning import handle_payload
        return 200, handle_payload(payload)
    if path == "/v1/trend":
        from trend_service import forecast_request
        return 200, forecast_request(payload)
    if path == "/v1/report/extract":
        from report_extract_service import _extract_with_pypdf, _extract_with_pdfplumber
        import base64
        file_base64 = payload.get("fileBase64") or ""
        if not file_base64:
            return 400, {"status": "failed", "code": "PYTHON_SERVICE_BUSINESS_ERROR", "message": "Missing fileBase64"}
        pdf_bytes = base64.b64decode(file_base64)
        errors = []
        text = ""
        page_count = 0
        try:
            text, page_count = _extract_with_pypdf(pdf_bytes)
        except Exception as error:
            errors.append(str(error))
        if not text:
            try:
                text, page_count = _extract_with_pdfplumber(pdf_bytes)
            except Exception as error:
                errors.append(str(error))
        if not text:
            return 400, {"status": "failed", "code": "PYTHON_SERVICE_BUSINESS_ERROR", "message": "Unable to extract readable text from PDF", "details": errors}
        return 200, {"status": "ok", "text": text, "pageCount": page_count, "details": errors}
    if path == "/v1/cancel":
        request_id = str(payload.get("requestId") or "")
        if request_id:
            _cancelled.add(request_id)
        return 200, {"status": "ok", "cancelled": request_id}
    raise KeyError(path)


class SidecarHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        _log("%s - %s" % (self.address_string(), format % args))

    def _authorized(self):
        if not TOKEN:
            return True
        return self.headers.get("X-S4J-Sidecar-Token") == TOKEN

    def _write_chunk(self, data):
        if not data:
            return
        self.wfile.write(f"{len(data):X}\r\n".encode("ascii") + data + b"\r\n")

    def _send_chunked_embeddings(self, status, payload):
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Transfer-Encoding", "chunked")
        self.end_headers()
        meta = {key: value for key, value in payload.items() if key != "embeddings"}
        prefix = json.dumps(meta, ensure_ascii=False, default=str, separators=(",", ":"))
        self._write_chunk((prefix[:-1] + ',"embeddings":[').encode("utf-8"))
        embeddings = payload.get("embeddings") or []
        for index, vector in enumerate(embeddings):
            piece = json.dumps(vector, ensure_ascii=False, default=str, separators=(",", ":"))
            if index:
                piece = "," + piece
            self._write_chunk(piece.encode("utf-8"))
        self._write_chunk(b"]}")
        self.wfile.write(b"0\r\n\r\n")

    def _send(self, status, payload):
        embeddings = payload.get("embeddings") if isinstance(payload, dict) else None
        if isinstance(embeddings, list) and len(embeddings) > 8:
            self._send_chunked_embeddings(status, payload)
            return
        body = json.dumps(payload, ensure_ascii=False, default=str, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self._authorized():
            self._send(401, {"status": "error", "code": "SIDECAR_UNAUTHORIZED", "message": "sidecar token 无效。"})
            return
        path = urlparse(self.path).path
        if path == "/health":
            self._send(200, {"ok": True, "ready": True, "protocol": PROTOCOL, "pid": os.getpid(), "rssMb": _rss_mb()})
            return
        self._send(404, {"status": "error", "message": "unknown path"})

    def do_POST(self):
        if not self._authorized():
            self._send(401, {"status": "error", "code": "SIDECAR_UNAUTHORIZED", "message": "sidecar token 无效。"})
            return
        path = urlparse(self.path).path
        if path == "/v1/shutdown":
            self._send(200, {"status": "ok", "shutdown": True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        try:
            payload = _read_json(self)
        except Exception as error:
            self._send(400, {"status": "error", "code": "PYTHON_SERVICE_BUSINESS_ERROR", "message": str(error)})
            return
        try:
            with _lock:
                status, result = _dispatch(path, payload if isinstance(payload, dict) else {})
            payload = None
            self._send(status, result)
        except ValueError as error:
            self._send(400, {"status": "error", "code": "PYTHON_SERVICE_BUSINESS_ERROR", "message": str(error)})
        except KeyError:
            self._send(404, {"status": "error", "message": "unknown path"})
        except ImportError as error:
            self._send(503, {"status": "missing", "code": "PYTHON_SERVICE_UNAVAILABLE", "message": str(error)})
        except Exception as error:
            _log(traceback.format_exc())
            self._send(400, {"status": "error", "code": "PYTHON_SERVICE_BUSINESS_ERROR", "message": str(error)})


def main():
    server = ThreadingHTTPServer((HOST, 0), SidecarHandler)
    port = server.server_address[1]
    ready = {"ready": True, "port": port, "pid": os.getpid(), "protocol": PROTOCOL}
    sys.stdout.write(json.dumps(ready, separators=(",", ":")) + "\n")
    sys.stdout.flush()
    threading.Thread(target=_watch_parent, daemon=True).start()
    server.serve_forever()


if __name__ == "__main__":
    main()
