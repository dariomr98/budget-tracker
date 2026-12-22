// Invented tickets with the layout of the real ones. Never commit a real ticket: this repository is public.
export const SORIANA_1 = `                         TIENDA (000)
       Tiendas Soriana, S.A. de C.V.
             18/11/2026 10:00:00 001 02 03 04
                         AUTOCOBRO
                                 PRECIO    PRECIO
 CANT SKU ARTICULO               NORMAL    PROMOCION TOTAL
1.000 340 AGUACATE XT. KG          40.00             40.00
2.000 548 JITOMATE GUAJE/SALA      30.00   25.00     50.00
    1 002 MIEL DE ABEJA VALLE      54.00             54.00
                      IMPUESTO: 1.00
                   TOTAL                            144.00
                   TARJETA CREDITO                  144.00
                        Articulos 3`;

export const SORIANA_2 = `                         TIENDA (000)
       Tiendas Soriana, S.A. de C.V.
             15/12/2026 19:00:00 001 02 03 05
                         AUTOCOBRO
                                 PRECIO    PRECIO
 CANT SKU ARTICULO               NORMAL    PROMOCION TOTAL
1.545 340 AGUACATE XT. KG          49.50   37.80     58.40
    4 693 ATUN MARINA AZUL EN      19.70             78.80
0.990 548 JITOMATE GUAJE/SALA      79.90   59.90     59.30
1.445 002 PAPAS RUSSET 1.36 K      29.90             43.21
    1 777 LATA GRANDE 1.50         29.90             29.90
    1 981 ARTICULO CARO         1,250.00          1,250.00
           DONATIVO REDONDEO                          0.39
                      IMPUESTO: 1.00
                   TOTAL                          1,520.00
                   TARJETA CREDITO                1,520.00
                        Articulos 9
        Cuenta No.: *0000     Total M.N.:$1,520.00`;

export const CARNEMART = `                carneMart
                CMT TULUM
           CAJERO: PERSONA DE PRUEBA
                              P.UNIT   P.TOTAL
Res
PG    0.868 MOLIDA DE SIRLOIN   149.90    130.11
Aves
PG    2.866 PECHUGA PREMIUM S    83.90    240.46
Quesos
PG    1.392 QUESO ASADERO CON   159.90    222.58
SUBTOTAL DE VENTA ------->               $593.15
IVA ------------------------->              0.00
TOTAL ----------------------->           $593.15
O/CREDITO ENTRE $  593.15 SU CAMBIO $       0.00
          AHORRO $99.52
Folio Nota:#A0000001          ID Tienda:M000
#0000001 19/12/26 16:21 POS #01 TDA #000`;

const bytes = s => Buffer.from(s, 'latin1');
function pdf(stream, resources, box, extra = []) {
  const objs = [bytes('<</Type/Catalog/Pages 2 0 R>>'), bytes('<</Type/Pages/Kids[3 0 R]/Count 1>>'),
    bytes(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${box}]/Contents 4 0 R/Resources<<${resources}>>>>`),
    bytes(`<</Length ${stream.length}>>stream\n${stream}\nendstream`), ...extra];
  let out = bytes('%PDF-1.4\n');
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out = Buffer.concat([out, bytes(`${i + 1} 0 obj\n`), o, bytes('\nendobj\n')]); });
  return Buffer.concat([out, bytes(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(a => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${out.length}\n%%EOF`)]);
}
// A PDF with text, like the ones Soriana sends.
export function textPdf(text) {
  const rows = text.split('\n'), h = rows.length * 6 + 40, esc = s => s.replace(/[\\()]/g, '\\$&');
  return pdf(rows.map((r, i) => `BT /F1 4 Tf 10 ${h - 20 - i * 6} Td (${esc(r)}) Tj ET`).join('\n'), '/Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Courier>>>>', `175 ${h}`);
}
// A scanned PDF: a picture and no text.
export const scanPdf = (jpeg, w, h) => pdf(`q ${w / 4} 0 0 ${h / 4} 0 0 cm /I Do Q`, '/XObject<</I 5 0 R>>', `${w / 4} ${h / 4}`,
  [Buffer.concat([bytes(`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>stream\n`), jpeg, bytes('\nendstream')])]);
