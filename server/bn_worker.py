"""
BN 推理常驻 worker —— 循环读取 stdin JSON，输出 JSON 行
委托 bn_common.py 实现
"""
import json
import sys
from bn_common import check_deps, handle

if __name__ == '__main__':
    miss = check_deps()
    if miss:
        print(json.dumps({"status": "missing", "modules": miss}))
        sys.exit(0)
    import pandas as pd  # noqa
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            result = handle(req)
            print(json.dumps(result, default=str))
            sys.stdout.flush()
        except Exception as e:
            print(json.dumps({"status": "error", "message": str(e)}))
            sys.stdout.flush()
