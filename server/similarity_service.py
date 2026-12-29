"""One-shot similarity entry that reuses the ONNX worker handle()."""
import json
import sys

from similarity_worker import check_deps, handle

if __name__ == '__main__':
    req = json.load(sys.stdin)
    miss = check_deps()
    if miss:
        print(json.dumps({"status": "missing", "modules": miss}))
        sys.exit(0)
    try:
        print(json.dumps(handle(req), default=str))
    except Exception as error:
        print(json.dumps({"status": "error", "message": str(error)}))
