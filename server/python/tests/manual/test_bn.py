import json
import sys
from pathlib import Path

CAUSES = [
    (1,6), (2,6), (3,6), (4,6), (5,6), (6,6),
    (7,5), (8,5), (9,5), (10,5),
    (11,4), (12,4), (13,4), (14,4), (15,4), (16,4), (17,4),
    (18,3), (19,3), (20,3), (21,3), (22,3),
    (23,2), (24,2), (25,2), (26,2),
    (27,1), (28,1), (29,1), (30,1),
]
cause_map = {num: {"num": num, "levelId": lid, "label": f"C{num}"} for num, lid in CAUSES}

SERVER_DIR = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(SERVER_DIR))
from bn_common import build_bn_model, mpe as mpe_fn

with open(SERVER_DIR / "workspace" / "accidents.json", "r", encoding="utf-8") as f:
    data = json.load(f)

for n in [20, 50, 100]:
    accidents = data["items"][:n]
    print(f"N={n} build...", flush=True)
    try:
        result = build_bn_model(accidents, cause_map)
        st = result.get("status")
        nd = len(result.get("nodes", []))
        print(f"  build: {st}, nodes={nd}", flush=True)
        if st == "ok":
            m = mpe_fn(result, {"accident": 1}, ["accident"])
            mp = m.get("status")
            nv = len(m.get("mpe", {}))
            print(f"  mpe: {mp}, vars={nv}", flush=True)
    except Exception as e:
        print(f"  FAIL: {type(e).__name__}: {e}", flush=True)
        import traceback; traceback.print_exc()
        break
print("DONE", flush=True)
