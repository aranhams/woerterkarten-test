import { cldImg, validImageUrl } from "./format";
import { LANG_NAMES } from "../../shared/languages.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const COLS = 2;
const ROWS = 4;
const PER_PAGE = COLS * ROWS;

const CSS = `
*{box-sizing:border-box;margin:0;padding:0;}
body{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#1a1a2e;-webkit-print-color-adjust:exact;print-color-adjust:exact;}
@page{size:A4;margin:12mm 10mm;}
.sheet{break-after:page;page-break-after:always;}
.sheet:last-child{break-after:auto;page-break-after:auto;}
.band{height:11mm;display:flex;align-items:baseline;justify-content:space-between;gap:10px;border-bottom:1.5px solid #ede9e0;margin-bottom:4mm;}
.band .t{font-size:14px;font-weight:700;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.band .t .lang{color:#5a7a6a;font-weight:600;font-size:12px;}
.band .side{font-size:11px;color:#8a8aa0;font-weight:700;text-transform:uppercase;letter-spacing:.05em;white-space:nowrap;}
.grid{display:grid;grid-template-columns:repeat(${COLS},1fr);grid-auto-rows:60mm;gap:4mm;}
.cell{min-width:0;}
.card{height:100%;border:1.5px solid #1a1a2e;border-radius:10px;padding:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px;overflow:hidden;}
.card.rot{transform:rotate(180deg);}
.cell.empty .card{border:1px dashed #d8d2c6;}
.f-img{max-height:70px;max-width:92%;object-fit:contain;border-radius:6px;}
.f-ph{font-size:30px;color:#c9c2b4;}
.de{font-family:Georgia,'Times New Roman',serif;font-size:21px;font-weight:600;line-height:1.2;overflow-wrap:break-word;}
.de .art{color:#c8773a;font-style:italic;font-weight:500;}
.tr{font-size:20px;color:#1a1a2e;font-weight:600;line-height:1.2;overflow-wrap:break-word;}
.ex{font-size:12px;color:#6b6b85;font-style:italic;overflow-wrap:break-word;}
.empty-note{font-size:13px;color:#8a8aa0;padding:20px 0;}
.tip{display:none;}
@media screen{
  body{background:#f8f5ef;padding:24px;}
  .tip{display:block;max-width:720px;margin:0 auto 18px;background:#fff6e8;border:1px solid #f0d9b0;color:#7a5a20;border-radius:10px;padding:12px 16px;font-size:13px;line-height:1.5;}
  .tip b{color:#5a4210;}
  .sheet{background:white;max-width:720px;margin:0 auto 20px;padding:14mm 12mm;border-radius:8px;box-shadow:0 4px 24px rgba(26,26,46,.1);}
}
`;

function frontCardHtml(w, fields) {
  const img = fields.image && w.imageUrl && validImageUrl(w.imageUrl) ? cldImg(w.imageUrl, 320) : null;
  const article = String(w.article || "").trim();
  return `<div class="card">${
    img ? `<img class="f-img" src="${esc(img)}" alt="">` : `<div class="f-ph">🔤</div>`
  }<div class="de">${article ? `<span class="art">${esc(article)}</span> ` : ""}${esc(w.de || "")}</div></div>`;
}

function backCardHtml(w, langCode, fields, rot) {
  const t = w.t && langCode ? w.t[langCode] : null;
  const translation = t && t.ru ? t.ru : "";
  const example = w.example || "";
  const exTrans = t && t.example ? t.example : "";
  const bits = [];
  if (langCode && translation) bits.push(`<div class="tr">${esc(translation)}</div>`);
  if (fields.example && (exTrans || example)) {
    const ex = exTrans && langCode ? exTrans : example;
    bits.push(`<div class="ex">${esc(ex)}</div>`);
  }
  return `<div class="card${rot ? " rot" : ""}">${bits.join("") || "&nbsp;"}</div>`;
}

function chunkPages(arr) {
  const out = [];
  for (let i = 0; i < arr.length; i += PER_PAGE) out.push(arr.slice(i, i + PER_PAGE));
  return out;
}

function padChunk(ch) {
  const c = ch.slice();
  while (c.length < PER_PAGE) c.push(null);
  return c;
}

function backOrder(padded, flip) {
  const out = [];
  if (flip === "short") {
    for (let r = ROWS - 1; r >= 0; r--) for (let c = 0; c < COLS; c++) out.push(padded[r * COLS + c]);
  } else {
    for (let r = 0; r < ROWS; r++) for (let c = COLS - 1; c >= 0; c--) out.push(padded[r * COLS + c]);
  }
  return out;
}

function gridHtml(cells, renderCard) {
  return `<div class="grid">${cells
    .map((w) => (w ? `<div class="cell">${renderCard(w)}</div>` : `<div class="cell empty"><div class="card">&nbsp;</div></div>`))
    .join("")}</div>`;
}

function sheetHtml(header, sideLabel, pageInfo, grid) {
  const side = `${sideLabel}${pageInfo ? ` · ${pageInfo}` : ""}`;
  return `<section class="sheet"><div class="band"><div class="t">${header}</div><div class="side">${side}</div></div>${grid}</section>`;
}

export function buildFolderPrintHtml({ title, langs, words, fields, flip = "long" }) {
  const effLangs = (fields.translation && langs && langs.length) ? langs : [null];
  const rot = flip === "short";

  let body;
  if (!words.length) {
    body = `<section class="sheet"><div class="band"><div class="t">${esc(title)}</div></div><div class="empty-note">Keine Wörter in diesem Ordner.</div></section>`;
  } else {
    body = effLangs.map((code) => {
      const header = code ? `${esc(title)} <span class="lang">· ${esc(LANG_NAMES[code] || code)}</span>` : esc(title);
      const pages = chunkPages(words).map(padChunk);
      const multi = pages.length > 1;
      return pages.map((padded, idx) => {
        const info = multi ? `${idx + 1}/${pages.length}` : "";
        const front = sheetHtml(header, "Vorderseite", info, gridHtml(padded, (w) => frontCardHtml(w, fields)));
        if (!code) return front;
        const back = sheetHtml(header, "Rückseite", info, gridHtml(backOrder(padded, flip), (w) => backCardHtml(w, code, fields, rot)));
        return front + back;
      }).join("");
    }).join("");
  }

  const edgeText = flip === "short" ? "kurzen Kante" : "langen Kante";
  const tip = `<div class="tip">🖨️ <b>Beidseitig (Duplex) drucken</b> und im Druckdialog „Wenden an der <b>${edgeText}</b>“ wählen. Jede Vorderseite wird von ihrer Rückseite gefolgt. Nach dem Druck an den Linien schneiden — jede Karte hat vorne Bild &amp; Deutsch, hinten die Übersetzung. Diese Hinweiszeile wird nicht mitgedruckt.</div>`;

  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body>${tip}${body}<script>window.addEventListener('load',function(){setTimeout(function(){try{window.focus();window.print();}catch(e){}},400);});</script></body></html>`;
}

export function openFolderPrint(args) {
  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.open();
  win.document.write(buildFolderPrintHtml(args));
  win.document.close();
  return true;
}
