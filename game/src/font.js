// Tiny 5x7 bitmap font so the game needs no font files and renders
// identically everywhere. Glyphs are rows of 5 bits, top to bottom.
const GLYPHS = {
  A:[14,17,17,31,17,17,17],B:[30,17,17,30,17,17,30],C:[14,17,16,16,16,17,14],
  D:[30,17,17,17,17,17,30],E:[31,16,16,30,16,16,31],F:[31,16,16,30,16,16,16],
  G:[14,17,16,23,17,17,15],H:[17,17,17,31,17,17,17],I:[14,4,4,4,4,4,14],
  J:[7,2,2,2,2,18,12],K:[17,18,20,24,20,18,17],L:[16,16,16,16,16,16,31],
  M:[17,27,21,21,17,17,17],N:[17,25,21,19,17,17,17],O:[14,17,17,17,17,17,14],
  P:[30,17,17,30,16,16,16],Q:[14,17,17,17,21,18,13],R:[30,17,17,30,20,18,17],
  S:[15,16,16,14,1,1,30],T:[31,4,4,4,4,4,4],U:[17,17,17,17,17,17,14],
  V:[17,17,17,17,17,10,4],W:[17,17,17,21,21,27,17],X:[17,10,4,4,4,10,17],
  Y:[17,17,10,4,4,4,4],Z:[31,1,2,4,8,16,31],
  '0':[14,17,19,21,25,17,14],'1':[4,12,4,4,4,4,14],'2':[14,17,1,6,8,16,31],
  '3':[31,2,4,14,1,17,14],'4':[2,6,10,18,31,2,2],'5':[31,16,30,1,1,17,14],
  '6':[6,8,16,30,17,17,14],'7':[31,1,2,4,8,8,8],'8':[14,17,17,14,17,17,14],
  '9':[14,17,17,15,1,2,12],
  ' ':[0,0,0,0,0,0,0],'.':[0,0,0,0,0,12,12],',':[0,0,0,0,12,4,8],
  '!':[4,4,4,4,4,0,4],'?':[14,17,1,6,4,0,4],':':[0,12,12,0,12,12,0],
  '-':[0,0,0,31,0,0,0],'+':[0,4,4,31,4,4,0],'/':[1,1,2,4,8,16,16],
  "'":[4,4,8,0,0,0,0],'(':[2,4,8,8,8,4,2],')':[8,4,2,2,2,4,8],
  '>':[8,4,2,1,2,4,8],'<':[2,4,8,16,8,4,2],'=':[0,0,31,0,31,0,0],
  '%':[24,25,2,4,8,19,3],'&':[12,18,20,8,21,18,13],'*':[0,21,14,31,14,21,0],
};
export function textWidth(text, scale = 2) {
  return String(text).length * 6 * scale - scale;
}
export function drawText(ctx, text, x, y, scale = 2, color = '#ffffff', align = 'left') {
  const s = String(text).toUpperCase();
  let cx = align === 'center' ? x - textWidth(s, scale) / 2
    : align === 'right' ? x - textWidth(s, scale) : x;
  ctx.fillStyle = color;
  for (const ch of s) {
    const glyph = GLYPHS[ch] || GLYPHS['?'];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row] & (16 >> col)) {
          ctx.fillRect(cx + col * scale, y + row * scale, scale, scale);
        }
      }
    }
    cx += 6 * scale;
  }
}
export function drawTextShadow(ctx, text, x, y, scale, color, align) {
  drawText(ctx, text, x + scale, y + scale, scale, 'rgba(0,0,0,0.55)', align);
  drawText(ctx, text, x, y, scale, color, align);
}
