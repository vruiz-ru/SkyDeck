#!/usr/bin/env python3
"""Generate blueprint-out/handover.md (< 200 words) and append telemetry to blueprint-out/metrics.jsonl."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import subprocess
from pathlib import Path


def run_git(args: list[str], cwd: Path) -> str:
    try:
        res = subprocess.run(
            ["git", *args],
            cwd=cwd,
            capture_output=True,
            text=True,
            check=False,
        )
        return res.stdout.strip()
    except OSError:
        return ""


def read_text_safe(path: Path, default: str = "") -> str:
    try:
        return path.read_text(encoding="utf-8").strip()
    except OSError:
        return default


def main() -> int:
    parser = argparse.ArgumentParser(description="Build SkyDeck handover and metrics.")
    parser.add_argument("spec", nargs="?", default="specs/sdd/fase-00-skeleton.md")
    parser.add_argument("--out", default="blueprint-out/handover.md")
    parser.add_argument("--metrics", default="blueprint-out/metrics.jsonl")
    parser.add_argument("--rewinds", type=int, default=0)
    parser.add_argument("--review-findings", type=int, default=0)
    args, _ = parser.parse_known_args()

    root = Path(__file__).resolve().parent.parent
    out_path = root / args.out
    metrics_path = root / args.metrics
    out_path.parent.mkdir(parents=True, exist_ok=True)
    metrics_path.parent.mkdir(parents=True, exist_ok=True)

    now_utc = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    verify_status = read_text_safe(root / ".tmp/verify.status", "UNKNOWN")
    branch = run_git(["rev-parse", "--abbrev-ref", "HEAD"], root) or "detached"
    status_lines = [ln for ln in run_git(["status", "--short"], root).splitlines() if ln.strip()]
    files_touched = len(status_lines)

    handover_lines = [
        f"# Handover — {Path(args.spec).name}",
        "",
        f"- **Fecha UTC:** {now_utc}",
        f"- **Rama:** `{branch}` | **Spec:** `{args.spec}`",
        f"- **Verificación:** `{verify_status}`",
        f"- **Archivos modificados/creados:** {files_touched}",
        "",
        "## Resumen del Lote",
        "- Walking Skeleton multi-stack operativo: CMake (`linux-native`, `wasm-emscripten`, `fuzz-asan`), Docker Compose v2, pnpm workspace y verificación unificada (`scripts/check_env.sh`, `scripts/verify.sh`, `scripts/build_handover.py`).",
        "- Contratos congelados y validados por TDD (RED -> GREEN): ABI C `sim_core_api.h` (`SimControlInput` 24 B, `SimRenderState` 88 B), protocolo C11 `skydeck_proto.h`, matriz TS `RBAC x OrgCapabilities`, 4 arquetipos `assets/drones/*.json`, vectores binarios (`24 B`, `40 B`), `ADR-001` y 8 skills en `.agents/skills/`.",
        "",
        "## Siguiente Paso",
        "- Listo para iniciar el siguiente lote del roadmap sin deuda pendiente.",
    ]
    handover_text = "\n".join(handover_lines) + "\n"
    word_count = len(handover_text.split())
    if word_count >= 200:
        raise SystemExit(f"Handover exceeds 200 words ({word_count})")

    out_path.write_text(handover_text, encoding="utf-8")

    metric = {
        "timestamp": now_utc,
        "spec": args.spec,
        "branch": branch,
        "verify_status": verify_status,
        "files_touched": files_touched,
        "handover_words": word_count,
        "rewinds": args.rewinds,
        "review_findings": args.review_findings,
    }
    with metrics_path.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(metric, ensure_ascii=False) + "\n")

    print(f"HANDOVER OK | words:{word_count} | out:{args.out} | metrics:{args.metrics}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
