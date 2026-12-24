import json, sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
sys.path.insert(0, os.path.dirname(__file__))
from bn_common import build_bn_model, mpe as mpe_fn
from config.accimapLevels import SECONDARY_CAUSES
with open(os.path.join(os.path.dirname(__file__), "workspace", "accidents.json"), "r", encoding="utf-8") as f:
    data = json.load(f)
cause_map = {c.num: {"num": c.num, "levelId": c.levelId, "label": c.label} for c in SECONDARY_CAUSES}
for n in [20, 50, 100, 200]:
    accidents = data["items"][:n]
    print(f"Building BN with {len(accidents)} accidents...", flush=True)
    try:
        result = build_bn_model(accidents, cause_map)
        print(f"  Result: {result.get('status')}, nodes: {len(result.get('nodes', []))}", flush=True)
        if result.get("status") == "ok":
            mpe_vars = [f"C{c.num}" for c in SECONDARY_CAUSES]
            m = mpe_fn(result, {"accident": 1}, mpe_vars)
            print(f"  MPE: {len(m.get('mpe', {}))} vars", flush=True)
    except Exception as e:
        print(f"  FAIL: {type(e).__name__}: {e}", flush=True)
        import traceback; traceback.print_exc()
        break
print("DONE", flush=True)
