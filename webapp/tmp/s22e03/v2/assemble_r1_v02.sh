#!/bin/bash
# Сборка ролика №1 S22-E03 v02 — рецепт живёт рядом с изделием.
# Вход: dub_sh12/13/14/15.mp4 (720x1264, звук сведён) + titr.mp4 (1080x1920).
# Шаг 1 — склейка: каждый клип к 1080x1920 масштабом по высоте и подрезкой
#          (НЕ доливом: полоса краевого цвета уезжает в кадр — O23).
#          В конце sh15 уход в чёрный 0,5 с перед титром.
# Шаг 2 — лечение дыр: compand поднимает floor паузы, голос не трогает (O31).
set -e
cd "$(dirname "$0")"

S='scale=-2:1920,crop=1080:1920,setsar=1'

ffmpeg -y -loglevel error \
  -i dub_sh12.mp4 -i dub_sh13.mp4 -i dub_sh14.mp4 -i fix_sh15_trim.mp4 -i titr.mp4 \
  -filter_complex "\
[0:v]$S[v0];[1:v]$S[v1];[2:v]$S[v2];\
[3:v]$S,fade=t=out:st=6.21:d=0.5[v3];[4:v]setsar=1[v4];\
[v0][0:a][v1][1:a][v2][2:a][v3][3:a][v4][4:a]concat=n=5:v=1:a=1[v][a]" \
  -map "[v]" -map "[a]" \
  -c:v libx264 -crf 18 -preset medium -pix_fmt yuv420p \
  -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart \
  cut_raw.mp4

# Кривая читается по точкам in/out: пауза −48→−34 (+14 dB), голос −16→−15 (не тронут).
ffmpeg -y -loglevel error -i cut_raw.mp4 \
  -af "compand=attacks=0.05:decays=0.3:points=-70/-60|-48/-34|-30/-26|-16/-15|0/-2" \
  -c:v copy -c:a aac -b:a 192k cut_r1_v03.mp4

echo "собрано: cut_r1_v03.mp4"
