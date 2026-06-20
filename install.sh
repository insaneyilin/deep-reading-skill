#!/bin/bash
# Install deep-reading skill into the current Claude Code project.
# Run from the repo root or any directory you want to install into.

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
TARGET="${1:-.}"

echo "Installing deep-reading skill to $TARGET/.claude/..."

mkdir -p "$TARGET/.claude/skills" "$TARGET/.claude/commands"

# Copy skills
for skill in deep-reading deep-reading-init-book deep-reading-warmup deep-reading-ask deep-reading-check deep-reading-feynman; do
    if [ -d "$SCRIPT_DIR/skills/$skill" ]; then
        cp -r "$SCRIPT_DIR/skills/$skill" "$TARGET/.claude/skills/"
        echo "  skills/$skill"
    fi
done

# Copy commands
if [ -d "$SCRIPT_DIR/commands/deep-reading" ]; then
    cp -r "$SCRIPT_DIR/commands/deep-reading" "$TARGET/.claude/commands/"
    echo "  commands/deep-reading/"
fi

echo ""
echo "Done. Restart Claude Code in $TARGET to use:"
echo "  /deep-reading:init-book <book.epub>"
echo "  /deep-reading:warmup <file>"
echo "  /deep-reading:ask"
echo "  /deep-reading:check <file>"
echo "  /deep-reading:deep-feynman <file>"
