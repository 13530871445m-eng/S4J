"""
真贝叶斯网络推理入口。

实际的 pgmpy 兼容实现统一放在 bn_common.py，这里只保留
stdin/stdout 协议包装，避免多份 BN 逻辑再次漂移。
"""
import json
import sys

from bn_common import (
    build_bn_model,
    check_deps,
    inference,
    intervention,
    mpe,
)


def handle(req):
    cmd = req.get('cmd')
    if cmd == 'build':
        return build_bn_model(req.get('accidents', []), req.get('cause_map', {}), req.get('cause_config'))
    if cmd == 'inference':
        return inference(req['model'], req['evidence'], req['query_vars'])
    if cmd == 'intervention':
        return intervention(req['model'], req['evidence'], req['action'], req['query_vars'])
    if cmd == 'mpe':
        return mpe(req['model'], req['evidence'], req['variables'])
    raise ValueError(f"Unknown cmd: {cmd}")


if __name__ == '__main__':
    miss = check_deps()
    if miss:
        print(json.dumps({"status": "missing", "modules": miss}))
        sys.exit(0)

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
