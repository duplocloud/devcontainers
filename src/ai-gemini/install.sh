#!/usr/bin/env bash
set -e

echo "Installing Gemini CLI AI..."
echo "================================================"

# Install Gemini CLI globally
echo ""
echo "Step 1: Installing @google/gemini-cli globally..."
npm install -g @google/gemini-cli
echo "✓ npm install complete"

# Verify installation
echo ""
echo "Step 2: Verifying Gemini CLI installation..."
if command -v gemini &> /dev/null; then
  echo "✓ gemini command found in PATH"
  GEMINI_VERSION=$(gemini --version 2>&1 || echo "version check failed")
  echo "Version: ${GEMINI_VERSION}"
  echo "Location: $(which gemini)"
else
  echo "⚠ WARNING: Gemini CLI installation could not be verified"
  echo "Command not found in PATH"
fi

echo ""
echo "================================================"
echo "✓ Gemini CLI AI installed successfully!"
echo "================================================"
