#!/usr/bin/env bash
# gh auth login   (פעם אחת)  ואז:  ./publish.sh
set -e
gh repo create kore-ocr --private --source=. --remote=origin --push
