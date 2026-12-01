#!/usr/bin/env bash
# 웹 버전을 만들어 AWS(S3 + CloudFront)에 올립니다. 2026-11-24부터 운영 웹은 여기입니다.
#   주소: https://d3vlln9kgzuns9.cloudfront.net  (배포 E2NTYXJ7GBG1S5, 버킷 skynet-web-219028344147 — 비공개, CloudFront 만 읽음)
#
# 사용 (AWS 자격 증명이 있는 터미널에서):
#   bash scripts/deploy-web-cloudfront.sh
#
# 하는 일: .env 를 읽어 웹 빌드(도메인 맨 위 경로) → S3 에 올림 → CloudFront 캐시 비움.
#   · 이름에 해시가 붙는 파일(_expo, assets)은 1년 캐시, 첫 화면·서비스 워커·설치 정보는 캐시 안 함 → 새로고침하면 바로 새 버전.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
BUCKET=${SKYNET_WEB_BUCKET:-skynet-web-219028344147}
DIST=${SKYNET_WEB_DISTRIBUTION:-E2NTYXJ7GBG1S5}
OUT=$(mktemp -d)/web
export AWS_PAGER=""
cd "$ROOT"
[ -f .env ] && { set -a; . ./.env; set +a; }
: "${EXPO_PUBLIC_SUPABASE_URL:?EXPO_PUBLIC_SUPABASE_URL 이 없습니다 (.env) — 서버 주소 없이 올리면 목업 화면이 나갑니다}"
echo "· 빌드 (서버: $EXPO_PUBLIC_SUPABASE_URL)"
EXPO_BASE_URL=/ WEB_OUT="$OUT" bash scripts/build-web.sh >/dev/null
rm -f "$OUT/.nojekyll"
echo "· 올리기 → s3://$BUCKET"
LONG="public,max-age=31536000,immutable"
aws s3 sync "$OUT/_expo" "s3://$BUCKET/_expo" --delete --cache-control "$LONG" --only-show-errors
aws s3 sync "$OUT/assets" "s3://$BUCKET/assets" --delete --cache-control "$LONG" --only-show-errors
aws s3 sync "$OUT" "s3://$BUCKET" --delete --exclude "_expo/*" --exclude "assets/*" --exclude "index.html" --exclude "404.html" --exclude "sw.js" --exclude "manifest.webmanifest" --exclude "metadata.json" --cache-control "public,max-age=300" --only-show-errors
for f in index.html 404.html; do aws s3 cp "$OUT/$f" "s3://$BUCKET/$f" --cache-control "no-cache" --content-type "text/html; charset=utf-8" --only-show-errors; done
aws s3 cp "$OUT/sw.js" "s3://$BUCKET/sw.js" --cache-control "no-cache" --content-type "text/javascript; charset=utf-8" --only-show-errors
aws s3 cp "$OUT/manifest.webmanifest" "s3://$BUCKET/manifest.webmanifest" --cache-control "no-cache" --content-type "application/manifest+json" --only-show-errors
aws s3 cp "$OUT/metadata.json" "s3://$BUCKET/metadata.json" --cache-control "no-cache" --content-type "application/json" --only-show-errors
echo "· CloudFront 캐시 비우기"
aws cloudfront create-invalidation --distribution-id "$DIST" --paths "/index.html" "/404.html" "/sw.js" "/manifest.webmanifest" "/" --query Invalidation.Id --output text
echo "배포 완료: https://$(aws cloudfront get-distribution --id "$DIST" --query Distribution.DomainName --output text)  ($(git rev-parse --short HEAD))"
