#!/usr/bin/env python3
"""scripts/outline.py — Extractor estructural de símbolos sin leer cuerpos completos.

Uso:
  python3 scripts/outline.py <archivo_o_directorio> [...]

Soporta:
  - Python (.py) vía AST nativo exacto (clases, métodos, funciones, async, rangos de líneas).
  - TypeScript/JavaScript (.ts, .tsx, .js, .jsx), C/C++ (.c, .cc, .cpp, .h, .hpp),
    Rust (.rs), Go (.go), Java/Kotlin/C#/Swift (.java, .kt, .cs, .swift), GDScript (.gd).
"""

from __future__ import annotations

import ast
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path

SUPPORTED_EXTS = {
    ".py", ".ts", ".tsx", ".js", ".jsx",
    ".c", ".cc", ".cpp", ".cxx", ".h", ".hpp",
    ".rs", ".go", ".java", ".kt", ".cs", ".swift", ".gd",
}

IGNORE_DIRS = {
    ".git", "node_modules", ".venv", "venv", "__pycache__",
    "dist", "build", ".next", ".tmp", "target", ".vite",
}


@dataclass
class SymbolEntry:
    kind: str
    signature: str
    start_line: int
    end_line: int


def outline_python(source: str) -> list[SymbolEntry]:
    tree = ast.parse(source)
    entries: list[SymbolEntry] = []

    def format_args(args: ast.arguments) -> str:
        parts: list[str] = []
        for a in args.posonlyargs + args.args:
            ann = f": {ast.unparse(a.annotation)}" if a.annotation else ""
            parts.append(f"{a.arg}{ann}")
        if args.vararg:
            parts.append(f"*{args.vararg.arg}")
        for a in args.kwonlyargs:
            ann = f": {ast.unparse(a.annotation)}" if a.annotation else ""
            parts.append(f"{a.arg}{ann}")
        if args.kwarg:
            parts.append(f"**{args.kwarg.arg}")
        return ", ".join(parts)

    for node in tree.body:
        if isinstance(node, ast.ClassDef):
            bases = f"({', '.join(ast.unparse(b) for b in node.bases)})" if node.bases else ""
            entries.append(
                SymbolEntry("class", f"class {node.name}{bases}", node.lineno, getattr(node, "end_lineno", node.lineno))
            )
            for item in node.body:
                if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    prefix = "async def" if isinstance(item, ast.AsyncFunctionDef) else "def"
                    ret = f" -> {ast.unparse(item.returns)}" if item.returns else ""
                    sig = f"  {prefix} {item.name}({format_args(item.args)}){ret}"
                    entries.append(
                        SymbolEntry("method", sig, item.lineno, getattr(item, "end_lineno", item.lineno))
                    )
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            prefix = "async def" if isinstance(node, ast.AsyncFunctionDef) else "def"
            ret = f" -> {ast.unparse(node.returns)}" if node.returns else ""
            sig = f"{prefix} {node.name}({format_args(node.args)}){ret}"
            entries.append(
                SymbolEntry("fn", sig, node.lineno, getattr(node, "end_lineno", node.lineno))
            )
    return entries


BRACE_LANG_PATTERNS = [
    # TS / JS exports, classes, interfaces, types, functions
    re.compile(r"^\s*(?:export\s+(?:default\s+)?)?(?:declare\s+)?(?:abstract\s+)?(class|interface|type|enum)\s+([A-Za-z0-9_<>]+)"),
    re.compile(r"^\s*(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*(\([^)]*\))"),
    re.compile(r"^\s*(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*(?::[^=]+)?=\s*(?:async\s*)?\([^)]*\)\s*=>"),
    # Rust / Go / Swift / Kotlin / C# / Java
    re.compile(r"^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(fn|struct|enum|trait|impl|func|protocol|actor)\s+([A-Za-z0-9_<>\[\]\*]+)"),
    re.compile(r"^\s*(?:public|private|protected|internal|open|final|static|override|\s)*(?:class|struct|interface|enum|record)\s+([A-Za-z0-9_<>]+)"),
    # C / C++ function definitions (top-level or namespaced)
    re.compile(r"^(?:template\s*<[^>]+>\s*)?(?:inline\s+|static\s+|virtual\s+|constexpr\s+)*[A-Za-z_][A-Za-z0-9_:<>\*&\s]+\s+([A-Za-z_][A-Za-z0-9_:~]*)\s*\([^;]*\)\s*(?:const\s*)?(?:noexcept\s*)?\{"),
]


def find_block_end(lines: list[str], start_idx: int) -> int:
    depth = 0
    opened = False
    for idx in range(start_idx, len(lines)):
        line = lines[idx]
        # Ignorar comentarios de línea simples
        code_part = line.split("//", 1)[0]
        for ch in code_part:
            if ch == "{":
                depth += 1
                opened = True
            elif ch == "}":
                depth -= 1
        if opened and depth <= 0:
            return idx + 1
        if not opened and ";" in code_part:
            return idx + 1
    return len(lines)


def outline_brace_lang(source: str) -> list[SymbolEntry]:
    lines = source.splitlines()
    entries: list[SymbolEntry] = []
    in_block_comment = False

    for i, raw_line in enumerate(lines):
        stripped = raw_line.strip()
        if in_block_comment:
            if "*/" in stripped:
                in_block_comment = False
            continue
        if stripped.startswith("/*"):
            if "*/" not in stripped:
                in_block_comment = True
            continue
        if not stripped or stripped.startswith("//"):
            continue

        for pat in BRACE_LANG_PATTERNS:
            if pat.match(raw_line):
                clean_sig = re.sub(r"\s+", " ", stripped).rstrip("{").strip()
                if len(clean_sig) > 110:
                    clean_sig = clean_sig[:107] + "..."
                end_line = find_block_end(lines, i)
                entries.append(SymbolEntry("sym", clean_sig, i + 1, end_line))
                break
    return entries


def outline_gdscript(source: str) -> list[SymbolEntry]:
    lines = source.splitlines()
    entries: list[SymbolEntry] = []
    for i, raw in enumerate(lines):
        s = raw.strip()
        if s.startswith(("class_name ", "class ", "func ", "static func ", "signal ")):
            sig = s.rstrip(":")
            entries.append(SymbolEntry("gd", sig, i + 1, i + 1))
    return entries


def process_file(path: Path) -> str:
    try:
        text = path.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        return f"{path}: [error de lectura: {exc}]"

    total_lines = len(text.splitlines())
    ext = path.suffix.lower()
    entries: list[SymbolEntry] = []

    if ext == ".py":
        try:
            entries = outline_python(text)
        except SyntaxError:
            entries = []
    elif ext == ".gd":
        entries = outline_gdscript(text)
    else:
        entries = outline_brace_lang(text)

    header = f"=== {path} ({total_lines} L) ==="
    if not entries:
        return f"{header}\n  (sin símbolos de nivel superior detectados)"

    body = [f"  L{e.start_line}-L{e.end_line}: {e.signature}" for e in entries]
    return "\n".join([header, *body])


def iter_targets(raw_targets: list[str]) -> list[Path]:
    files: list[Path] = []
    for raw in raw_targets:
        p = Path(raw)
        if p.is_file():
            files.append(p)
        elif p.is_dir():
            for root, dirs, filenames in os.walk(p):
                dirs[:] = sorted(d for d in dirs if d not in IGNORE_DIRS)
                for fn in sorted(filenames):
                    fp = Path(root) / fn
                    if fp.suffix.lower() in SUPPORTED_EXTS:
                        files.append(fp)
    return files


def main() -> int:
    targets = sys.argv[1:] if len(sys.argv) > 1 else ["."]
    files = iter_targets(targets)
    if not files:
        print("No se encontraron archivos soportados.")
        return 0
    outputs = [process_file(f) for f in files]
    print("\n".join(outputs))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
