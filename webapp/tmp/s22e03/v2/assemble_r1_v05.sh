#!/bin/bash
# Сборка ролика №1 S22-E03 v05 — ДВИЖЕНИЕ КАМЕРЫ + переходы.
# Директор 03.09: «моё любимое — движение камеры. Сейчас его нет совсем… лёгкий свайп
# вправо или влево, орбит, наезды и откаты… Без фанатизма, но это всё должно быть».
#
# Kling avatar камеру НЕ двигает (предел модели, O7/O14), Seedance отказывает этому лицу.
# Значит слой 1 — движение ПОСТОМ (zoompan), штатная практика жанра (Ken Burns в док-интервью).
# Амплитуда 2,5–3,5 % за реплику: читается, но не бросается (docs/doctrine/camera-movement.md).
#
# Ход НАЗНАЧЕН ПО РЕПЛИКЕ, а не по вкусу — движение обязано быть мотивировано:
#   sh12 «это наш город»  — ОТКАТ: важнее окружение, город раскрывается
#   sh13 «это наши люди»  — ПАН ВПРАВО: взгляд ведёт по площади, где идут люди
#   sh14 «это наш дом»    — ПАН ВЛЕВО: вдоль набережной (соседние шоты не повторяют ход)
#   sh15 финал            — НАЕЗД: единственный в ролике, на приговор фразы
set -e
cd "$(dirname "$0")"

S='scale=-2:1920,crop=1080:1920,setsar=1,fps=25,format=yuv420p'
Z='d=1:s=1080x1920:fps=25'
D=0.4

ffmpeg -y -loglevel error \
  -i dub_sh12.mp4 -i dub_sh13.mp4 -i dub_sh14.mp4 -i fin_sh15.mp4 -i titr.mp4 \
  -filter_complex "\
[0:v]$S,zoompan=z='1.03-0.03*on/87':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':$Z[v0];\
[1:v]$S,zoompan=z='1.03':x='(iw-iw/zoom)*(0.15+0.70*on/87)':y='ih/2-(ih/zoom/2)':$Z[v1];\
[2:v]$S,zoompan=z='1.025':x='(iw-iw/zoom)*(0.85-0.70*on/73)':y='ih/2-(ih/zoom/2)':$Z[v2];\
[3:v]$S,zoompan=z='1.0+0.035*on/127':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':$Z[v3];\
[4:v]setsar=1,fps=25,format=yuv420p[v4];\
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
  cut_raw_v05.mp4

ffmpeg -y -loglevel error -i cut_raw_v05.mp4 \
  -af "compand=attacks=0.05:decays=0.3:points=-70/-60|-48/-34|-30/-26|-16/-15|0/-2" \
  -c:v copy -c:a aac -b:a 192k cut_r1_v05.mp4

echo "собрано: cut_r1_v05.mp4"
