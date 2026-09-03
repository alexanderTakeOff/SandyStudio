#!/bin/bash
# Прибор орбита: параллакс = ближний план смещается БЫСТРЕЕ дальнего.
# Плоское вращение фона («карусель», брак O20) даёт равные скорости — картинка едет целиком.
# Три области кадра 720x1264: дальний план (башни, верх) · ближний (мостовая, низ) · лицо.
F="$1"
band () { ffmpeg -v error -i "$F" -vf "crop=$2,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-" -f null - 2>/dev/null \
  | awk '/YAVG/{sub(/.*YAVG=/,""); s+=$1; n++} END{if(n)printf "%.2f", s/n; else print "?"}'; }
FAR=$(band "$F" "720:180:0:60")
NEAR=$(band "$F" "720:200:0:1050")
FACE=$(band "$F" "200:200:260:400")
echo "дальний план (башни):  $FAR"
echo "ближний план (камень): $NEAR"
echo "лицо:                  $FACE"
awk -v f="$FAR" -v n="$NEAR" 'BEGIN{if(f>0) printf "ПАРАЛЛАКС ближний/дальний = %.2f  (>1,5 — обход; ~1 — плоский сдвиг)\n", n/f}'
