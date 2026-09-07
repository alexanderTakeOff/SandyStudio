#!/bin/bash
# Сборка ролика №1 S22-E03 v04 — ПЕРЕХОДЫ вместо прямых резов.
# Директор 03.09: «нужно добавить переходы между кадрами. И убрать ступени фона/амбиента.
# Можно сделать сначала только переходы — посмотрим, вдруг уже не будет резать слух.»
#
# Переход = xfade по видео И acrossfade по звуку одновременно: одно и то же движение
# лечит обе ступени — картинку и фон. Длительность 0,4 с.
# Хвост финала (0,33 с, где губы микродвижутся после речи) уходит внутрь затухания.
#
# ВНИМАНИЕ: xfade КРАДЁТ хронометраж — каждый переход съедает свою длительность.
# Итог: 18,94 − 4×0,4 = 17,34 с. Смещения считаются нарастающим итогом, не от нуля.
set -e
cd "$(dirname "$0")"

S='scale=-2:1920,crop=1080:1920,setsar=1,fps=25,format=yuv420p'
D=0.4

ffmpeg -y -loglevel error \
  -i dub_sh12.mp4 -i dub_sh13.mp4 -i dub_sh14.mp4 -i fin_sh15.mp4 -i titr.mp4 \
  -filter_complex "\
[0:v]$S[v0];[1:v]$S[v1];[2:v]$S[v2];[3:v]$S[v3];[4:v]setsar=1,fps=25,format=yuv420p[v4];\
[v0][v1]xfade=transition=fade:duration=$D:offset=3.07[x1];\
[x1][v2]xfade=transition=fade:duration=$D:offset=6.14[x2];\
[x2][v3]xfade=transition=fade:duration=$D:offset=8.67[x3];\
[x3][v4]xfade=transition=fade:duration=$D:offset=13.34[v];\
[0:a][1:a]acrossfade=d=$D:c1=tri:c2=tri[a1];\
[a1][2:a]acrossfade=d=$D:c1=tri:c2=tri[a2];\
[a2][3:a]acrossfade=d=$D:c1=tri:c2=tri[a3];\
[a3][4:a]acrossfade=d=$D:c1=tri:c2=tri[a]" \
  -map "[v]" -map "[a]" \
  -c:v libx264 -crf 18 -preset medium -pix_fmt yuv420p \
  -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart \
  cut_raw_v04.mp4

# Кривая по O31: пауза −48→−34, голос −16→−15 (не тронут).
ffmpeg -y -loglevel error -i cut_raw_v04.mp4 \
  -af "compand=attacks=0.05:decays=0.3:points=-70/-60|-48/-34|-30/-26|-16/-15|0/-2" \
  -c:v copy -c:a aac -b:a 192k cut_r1_v04.mp4

echo "собрано: cut_r1_v04.mp4"
