#!/bin/bash
# Install the deep-reading skill.
#
#   ./install.sh                # global:  ~/.agents/skills + ~/.claude/skills
#   ./install.sh <target-dir>   # project: <target-dir>/.agents/skills + .claude/skills
#
# The real directory lives at .agents/skills/deep-reading/ — that is Codex's
# discovery root. .claude/skills/deep-reading is a *relative* symlink to it,
# which is Claude Code's discovery root. Both tools follow symlinks, so a single
# copy of the files serves both.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SRC="$SCRIPT_DIR/skills/deep-reading"

if [ ! -f "$SRC/SKILL.md" ]; then
    echo "error: $SRC/SKILL.md not found — run this from the repo root" >&2
    exit 1
fi

if [ $# -ge 1 ]; then
    ROOT="$(cd "$1" && pwd)"
else
    ROOT="$HOME"
fi

AGENTS_DIR="$ROOT/.agents/skills"
CLAUDE_DIR="$ROOT/.claude/skills"
REL="../../.agents/skills/deep-reading"

mkdir -p "$AGENTS_DIR" "$CLAUDE_DIR"

# Real directory. rm -rf on a symlink removes the link, never the target, so
# re-running this can never reach back and delete the .agents/ copy.
rm -rf "$AGENTS_DIR/deep-reading"
cp -R "$SRC" "$AGENTS_DIR/deep-reading"
find "$AGENTS_DIR/deep-reading" -name __pycache__ -type d -prune -exec rm -rf {} + 2>/dev/null || true

# Relative symlink; -n so an existing link is replaced rather than descended into
rm -rf "$CLAUDE_DIR/deep-reading"
ln -sn "$REL" "$CLAUDE_DIR/deep-reading"

echo "installed:"
echo "  $AGENTS_DIR/deep-reading          (real    — Codex)"
echo "  $CLAUDE_DIR/deep-reading -> $REL  (symlink — Claude Code)"
echo
echo "In a book project, say 「开始读 <文件名>」「继续读」「整理笔记」or「考我」."
echo "Or invoke directly:  /deep-reading (Claude Code)  ·  \$deep-reading (Codex)"
