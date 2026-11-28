"""
Seed the ShopNest e-commerce knowledge pack into ChromaDB + knowledge_docs.

Run from backend/ with the venv active:
    python -m scripts.seed_ecommerce_kb                 # add/refresh files
    python -m scripts.seed_ecommerce_kb --reset         # clear Chroma collection + knowledge_docs first
    python -m scripts.seed_ecommerce_kb --reset --yes   # skip the confirmation prompt

--reset clears ONLY the Chroma collection and the knowledge_docs collection.
Stop the backend before running this (it holds the Chroma files open).
"""

from __future__ import annotations

import argparse
import sys

try:  # the profile uses the rupee sign; make Windows consoles cope
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

from app.services.kb_seed import KB_DIR, kb_files, safety_banner, seed


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reset", action="store_true", help="clear the Chroma collection and knowledge_docs first")
    ap.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    args = ap.parse_args(argv)

    info = safety_banner()
    print(f"Database        : {info['database']}")
    print(f"Chroma folder   : {info['chroma_dir']}")
    print(f"Collection      : {info['collection']}")
    print(f"Knowledge pack  : {KB_DIR} ({len(kb_files())} files)")
    if args.reset:
        print("Reset           : will clear the Chroma collection and knowledge_docs ONLY")
    if not args.yes:
        if input("Proceed? [y/N] ").strip().lower() not in ("y", "yes"):
            print("Aborted.")
            return 1

    counts = seed(reset=args.reset)
    for name, n in counts.items():
        print(f"  {n:>3} chunks  {name}")
    print(f"Total: {sum(counts.values())} chunks from {len(counts)} files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
