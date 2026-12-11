import { useState, useEffect, useRef } from "react";
import { LIMIT, FOLDER_ICONS, WORD_PAGE_SERVER } from "../../lib/constants";
import { clip, validImageUrl, cldImg } from "../../lib/format";
import { withTrans } from "../../lib/word";
import { loadVisibleFolders, loadUserFolders, loadDeletedUserFolders } from "../../data/loaders";
import { isParentFolder } from "../../lib/folders";
import { newPageState, loadNextPage, countWords, ensureWindow, windowRows, canGoNext, pageCount } from "../../data/pagination";
import { dbSet, dbDelete } from "../../data/db";
import { cachePush, cacheRemove, cacheUpdate } from "../../data/cache";
import { WordCardModal } from "../WordCardModal";

const FOLDERS_PER_PAGE = 7;

export function FoldersTab({ session }) {
  const [name, setName] = useState(""); const [icon, setIcon] = useState("📁");
  const [selected, setSelected] = useState(null);
  const [folderSearch, setFolderSearch] = useState(""); const [folderPage, setFolderPage] = useState(0);
  const [folders, setFolders] = useState([]);
  const [page, setPage] = useState(null);
  const [counts, setCounts] = useState({});
  const [busy, setBusy] = useState(false);
  const [wordPageIdx, setWordPageIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState(null);
  const [trans, setTrans] = useState({});
  const [undo, setUndo] = useState(null);
  const [showTrash, setShowTrash] = useState(false);
  const [trash, setTrash] = useState(null);
  const undoTimer = useRef(null);

  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  useEffect(() => {
    (async () => {
      const [gf, uf] = await Promise.all([loadVisibleFolders(session), loadUserFolders(session.uid)]);
      setFolders([...gf.map((f) => ({ ...f, source: "global" })), ...uf.map((f) => ({ ...f, source: "personal" }))]);
      setLoading(false);
    })();
  }, []);

  async function openFolder(fid) {
    setSelected(fid);
    setPage(null); setWordPageIdx(0);
    if (!fid) return;
    setBusy(true);
    const folder = folders.find((f) => f.id === fid);
    const sources = folder?.source === "personal" ? ["personal"] : ["global"];
    const next = await loadNextPage(newPageState({
      uid: session.uid, teacher: !!session.isTeacher, folderId: fid, sources,
    }));
    setPage(next);
    setBusy(false);
    if (counts[fid] === undefined) {
      const n = await countWords({
        source: sources[0], uid: session.uid, teacher: !!session.isTeacher, folderId: fid,
      });
      setCounts((prev) => ({ ...prev, [fid]: n }));
    }
  }

  async function goto(i) {
    if (!page || busy || i < 0) return;
    setBusy(true);
    const next = await ensureWindow(page, i, WORD_PAGE_SERVER);
    setPage(next);
    if (i === 0 || next.rows.length > i * WORD_PAGE_SERVER) setWordPageIdx(i);
    setBusy(false);
  }

  async function addFolder() {
    if (!name.trim()) return;
    const id = `pf_${Date.now()}`;
    const f = { name: clip(name.trim(), LIMIT.folder), icon, source: "personal" };
    try { await dbSet(`users/${session.uid}/folders/${id}`, f); cachePush(`users/${session.uid}/folders`, { ...f, id }); setFolders((prev) => [...prev, { ...f, id }]); setName(""); setIcon("📁"); }
    catch { alert("Speichern fehlgeschlagen."); }
  }
  const foldersCol = `users/${session.uid}/folders`;

  function showUndo(folder, mode) {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndo({ folder, mode });
    undoTimer.current = setTimeout(() => setUndo(null), 8000);
  }

  async function deleteFolder(fid) {
    const folder = folders.find((f) => f.id === fid);
    if (!folder) return;
    const mode = session.isTeacher ? "soft" : "hard";
    try {
      if (mode === "soft") {
        const patch = { deletedAt: Date.now(), deletedBy: session.uid };
        await dbSet(`${foldersCol}/${fid}`, patch);
        cacheUpdate(foldersCol, fid, patch);
        const trashed = { ...folder, ...patch };
        setTrash((prev) => (prev ? [...prev.filter((f) => f.id !== fid), trashed] : prev));
      } else {
        await dbDelete(`${foldersCol}/${fid}`);
        cacheRemove(foldersCol, fid);
      }
      setFolders((prev) => prev.filter((f) => f.id !== fid));
      if (selected === fid) { setSelected(null); setPage(null); }
      showUndo(folder, mode);
    } catch { alert("Löschen fehlgeschlagen."); }
  }

  async function restoreFolder(folder, mode) {
    const { id } = folder;
    try {
      if (mode === "soft") {
        const patch = { deletedAt: null, deletedBy: null };
        await dbSet(`${foldersCol}/${id}`, patch);
        cacheUpdate(foldersCol, id, patch);
        setTrash((prev) => (prev ? prev.filter((f) => f.id !== id) : prev));
      } else {
        const data = { ...folder };
        delete data.id;
        await dbSet(`${foldersCol}/${id}`, data);
        cachePush(foldersCol, folder);
      }
      const clean = { ...folder, deletedAt: null, deletedBy: null };
      setFolders((prev) => (prev.some((f) => f.id === id) ? prev : [...prev, clean]));
    } catch { alert("Wiederherstellen fehlgeschlagen."); }
  }

  function undoDelete() {
    if (!undo) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    const u = undo;
    setUndo(null);
    restoreFolder(u.folder, u.mode);
  }

  async function toggleTrash() {
    const next = !showTrash;
    setShowTrash(next);
    if (next && trash === null) {
      const d = await loadDeletedUserFolders(session.uid);
      setTrash(d);
    }
  }

  async function purgeFolder(folder) {
    if (!window.confirm(`„${folder.name}" endgültig löschen? Das kann nicht rückgängig gemacht werden.`)) return;
    try {
      await dbDelete(`${foldersCol}/${folder.id}`);
      cacheRemove(foldersCol, folder.id);
      setTrash((prev) => (prev ? prev.filter((f) => f.id !== folder.id) : prev));
      if (undo && undo.folder.id === folder.id) setUndo(null);
    } catch { alert("Löschen fehlgeschlagen."); }
  }
  const fq = folderSearch.trim().toLowerCase();
  const browsableFolders = folders.filter((f) => !isParentFolder(f));
  const filteredFolders = fq ? browsableFolders.filter((f) => (f.name || "").toLowerCase().includes(fq)) : browsableFolders;
  const folderPages = Math.max(1, Math.ceil(filteredFolders.length / FOLDERS_PER_PAGE));
  const fPage = Math.min(folderPage, folderPages - 1);
  const pagedFolders = filteredFolders.slice(fPage * FOLDERS_PER_PAGE, fPage * FOLDERS_PER_PAGE + FOLDERS_PER_PAGE);
  if (loading) return <div className="loading"><div className="spinner" /><br />Lädt…</div>;

  return (<>
    <div className="add-form">
      <h3>+ Eigenen Ordner erstellen</h3>
      <div className="form-row">
        <select value={icon} onChange={(e) => setIcon(e.target.value)} style={{ flex: "none", width: 80 }}>
          {FOLDER_ICONS.map((ic) => <option key={ic} value={ic}>{ic}</option>)}
        </select>
        <input placeholder="Ordnername, z. B. Lektion 3" value={name} maxLength={LIMIT.folder} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addFolder()} />
        <button className="btn-add" onClick={addFolder} disabled={!name.trim()}>Erstellen</button>
      </div>
    </div>
    <div className="sec-label">Ordner</div>
    {folders.length > FOLDERS_PER_PAGE && (
      <input placeholder="🔍 Ordner suchen…" value={folderSearch} onChange={(e) => { setFolderSearch(e.target.value); setFolderPage(0); }}
        style={{ width: "100%", padding: "9px 12px", border: "1.5px solid var(--ivory-dark)", borderRadius: 8, fontSize: 13, background: "white", outline: "none", fontFamily: "inherit", marginBottom: 10 }} />
    )}
    <div className="folder-grid">
      {pagedFolders.map((f) => (
        <div key={f.id} className={`folder-card${selected === f.id ? " active" : ""}`} onClick={() => openFolder(selected === f.id ? null : f.id)}>
          <div className="folder-icon">{f.icon}</div>
          <div className="folder-name">{f.name}</div>
          <div className="folder-count">{counts[f.id] != null ? `${counts[f.id]} Wörter · ` : ""}{f.source === "global" ? "Kurs" : "Mein"}</div>
        </div>
      ))}
    </div>
    {fq && filteredFolders.length === 0 && <div className="transfer-empty">Keine Treffer.</div>}
    {filteredFolders.length > FOLDERS_PER_PAGE && (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginTop: 12 }}>
        <button className="btn-sm" onClick={() => setFolderPage((p) => Math.max(0, p - 1))} disabled={fPage <= 0} aria-label="Vorherige Ordner">‹</button>
        <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>Seite {fPage + 1} / {folderPages}</span>
        <button className="btn-sm" onClick={() => setFolderPage((p) => Math.min(folderPages - 1, p + 1))} disabled={fPage >= folderPages - 1} aria-label="Weitere Ordner">›</button>
      </div>
    )}
    {session.isTeacher && (
      <div style={{ marginTop: 18 }}>
        <button className="btn-sm" onClick={toggleTrash} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          🗑 Papierkorb {trash && trash.length > 0 ? `(${trash.length})` : ""} {showTrash ? "▲" : "▼"}
        </button>
        {showTrash && (
          <div style={{ marginTop: 10 }}>
            {trash === null ? (
              <div className="loading" style={{ padding: 16 }}><div className="spinner" /></div>
            ) : trash.length === 0 ? (
              <div className="transfer-empty">Der Papierkorb ist leer.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {trash.map((f) => (
                  <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", background: "var(--ivory)", border: "1.5px solid var(--ivory-dark)", borderRadius: 8 }}>
                    <span style={{ fontSize: 20 }}>{f.icon}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</div>
                      <div style={{ fontSize: 11, color: "var(--ink-soft)" }}>
                        gelöscht {f.deletedAt ? new Date(f.deletedAt).toLocaleDateString("de-DE") : ""}
                      </div>
                    </div>
                    <button className="btn-sm" onClick={() => restoreFolder(f, "soft")}>Wiederherstellen</button>
                    <button className="btn-sm danger" onClick={() => purgeFolder(f)}>Endgültig</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    )}
    {selected && (() => {
      const folder = folders.find((f) => f.id === selected);
      const words = windowRows(page, wordPageIdx, WORD_PAGE_SERVER).map((w) => (w.source === "global" ? withTrans(w, session.lang) : w));
      const nWords = counts[selected];
      const wordPages = nWords != null ? pageCount(nWords, WORD_PAGE_SERVER) : null;
      const atLast = wordPages != null ? wordPageIdx >= wordPages - 1 : !canGoNext(page, wordPageIdx, WORD_PAGE_SERVER);
      const isOwn = folder?.source === "personal";
      return (<>
        <div className="folder-actions">
          <span style={{ fontWeight: 600, fontSize: 15 }}>{folder?.icon} {folder?.name}</span>
          {isOwn && <button className="btn-sm danger" onClick={() => deleteFolder(selected)}>Löschen</button>}
        </div>
        <div className="word-list" style={{ marginTop: 10 }}>
          {!page && <div className="loading" style={{ padding: 20 }}><div className="spinner" /></div>}
          {page && words.length === 0 && <div className="empty" style={{ padding: 20 }}><p>Noch keine Wörter in diesem Ordner.</p></div>}
          {words.map((w) => (
            <div className="word-item" key={w.id} style={{ cursor: "pointer" }} onClick={() => setPreview(w.id)}>
              {w.imageUrl && validImageUrl(w.imageUrl) ? <img src={cldImg(w.imageUrl, 200)} className="wi-img" alt="" loading="lazy" decoding="async" /> : <div className="wi-img-placeholder">🔤</div>}
              <div className="wi-text">
                <div className="wi-de">{w.article && <span className="wi-article">{w.article}</span>}{w.de}</div>
                <div className="wi-ru">{w.ru}</div>
              </div>
              <span className={`wi-badge ${w.source === "global" ? "badge-g" : "badge-p"}`}>{w.source === "global" ? "Kurs" : "Ich"}</span>
            </div>
          ))}
        </div>
        {page && (wordPageIdx > 0 || !atLast) && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 12, marginTop: 12 }}>
            <button className="btn-sm" onClick={() => goto(wordPageIdx - 1)} disabled={busy || wordPageIdx <= 0}>‹ Zurück</button>
            <span style={{ fontSize: 12, color: "var(--ink-soft)" }}>
              {busy ? "⏳ Lädt…" : `Seite ${wordPageIdx + 1}${wordPages != null ? ` / ${wordPages}` : ""}`}
            </span>
            <button className="btn-sm" onClick={() => goto(wordPageIdx + 1)} disabled={busy || atLast}>Weiter ›</button>
          </div>
        )}
      </>);
    })()}
    {preview && (() => {
      const pw = (page ? page.rows : []).find((w) => w.id === preview);
      if (!pw) return null;
      return (
        <WordCardModal word={pw} folders={folders} session={session} trans={trans}
          onTranslated={(id, t) => setTrans((prev) => ({ ...prev, [id]: t }))}
          onClose={() => setPreview(null)} />
      );
    })()}
    {undo && (
      <div style={{
        position: "fixed", left: "50%", bottom: 24, transform: "translateX(-50%)", zIndex: 1000,
        display: "flex", alignItems: "center", gap: 14, padding: "11px 16px", maxWidth: "calc(100vw - 32px)",
        background: "var(--ink)", color: "white", borderRadius: 10, boxShadow: "0 6px 24px rgba(0,0,0,.25)", fontSize: 14,
      }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          „{undo.folder.name}" gelöscht
        </span>
        <button onClick={undoDelete} style={{
          background: "none", border: "none", color: "var(--sage-pale)", fontWeight: 700,
          fontSize: 14, fontFamily: "inherit", cursor: "pointer", flex: "none",
        }}>Rückgängig</button>
      </div>
    )}
  </>);
}
