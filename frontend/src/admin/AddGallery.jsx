import { useEffect, useState } from 'react';
import { listGalleryAdmin, addGalleryLink, requestPhotoUpload, deleteGalleryItem } from '../lib/api.js';

// Client-side WebP compression (canvas)
async function compressToWebP(file, maxDim, maxKb) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let w = img.width, h = img.height;
      if (w > maxDim || h > maxDim) {
        const ratio = maxDim / Math.max(w, h);
        w = Math.round(w * ratio); h = Math.round(h * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);

      // Try quality from 0.85 down until size is under maxKb
      let q = 0.85;
      function tryQ() {
        canvas.toBlob(blob => {
          if (!blob) { reject(new Error('Canvas toBlob failed')); return; }
          if (blob.size <= maxKb * 1024 || q <= 0.3) resolve(blob);
          else { q -= 0.1; tryQ(); }
        }, 'image/webp', q);
      }
      tryQ();
    };
    img.onerror = reject;
    img.src = url;
  });
}

async function uploadBlob(signedUrl, blob) {
  const res = await fetch(signedUrl, {
    method: 'PUT',
    body: blob,
    headers: { 'Content-Type': 'image/webp' },
  });
  if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
}

export default function AddGallery() {
  const [items,   setItems]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [banner,  setBanner]  = useState(null);
  const [tab,     setTab]     = useState('photos');

  // Drive link form
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl,   setLinkUrl]   = useState('');
  const [addingLink, setAddingLink] = useState(false);

  // Photo upload state
  const [uploadFile, setUploadFile] = useState(null);
  const [photoTitle, setPhotoTitle] = useState('');
  const [uploading,  setUploading]  = useState(false);
  const [progress,   setProgress]   = useState(0);
  const [dragging,   setDragging]   = useState(false);

  async function load() {
    const res = await listGalleryAdmin();
    if (res.ok) setItems(res.items);
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function handleAddLink(e) {
    e.preventDefault();
    if (!linkTitle.trim() || !linkUrl.trim()) return;
    setAddingLink(true);
    const res = await addGalleryLink({ title: linkTitle.trim(), url: linkUrl.trim(), sort: 0 });
    setAddingLink(false);
    if (res.ok) { setBanner({ type:'success', msg: 'Link added.' }); setLinkTitle(''); setLinkUrl(''); load(); }
    else setBanner({ type:'error', msg: res.message });
  }

  async function handlePhotoUpload(e) {
    e.preventDefault();
    if (!uploadFile || !photoTitle.trim()) return;
    setUploading(true);
    setProgress(10);

    try {
      // Compress to two sizes
      const [thumbBlob, fullBlob] = await Promise.all([
        compressToWebP(uploadFile, 400, 200),
        compressToWebP(uploadFile, 1280, 200),
      ]);
      setProgress(30);

      const baseName = uploadFile.name.replace(/\.[^.]+$/, '') + '.webp';
      const res = await requestPhotoUpload({
        thumb_name: `thumb_${baseName}`,
        full_name:  `full_${baseName}`,
        title:      photoTitle.trim(),
        sort:       0,
      });
      setProgress(50);

      if (!res.ok) throw new Error(res.message || 'Upload URL request failed');

      await Promise.all([
        uploadBlob(res.thumb_upload_url, thumbBlob),
        uploadBlob(res.full_upload_url,  fullBlob),
      ]);
      setProgress(100);

      setBanner({ type:'success', msg: `"${photoTitle}" uploaded.` });
      setUploadFile(null); setPhotoTitle(''); setProgress(0);
      load();
    } catch (err) {
      setBanner({ type:'error', msg: err.message });
    } finally {
      setUploading(false);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this gallery item?')) return;
    const res = await deleteGalleryItem(id);
    if (res.ok) { setBanner({ type:'success', msg: 'Deleted.' }); load(); }
    else setBanner({ type:'error', msg: res.message });
  }

  function handleDrop(e) {
    e.preventDefault(); setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f && f.type.startsWith('image/')) setUploadFile(f);
  }

  const photos = items.filter(i => i.kind === 'photo');
  const links  = items.filter(i => i.kind === 'link');

  if (loading) return <p className="loading-text">Loading…</p>;

  return (
    <div className="stack">
      <h2 style={{ fontWeight:700, color:'var(--color-primary)' }}>Add (Gallery Manager)</h2>

      {banner && (
        <div className={`banner banner-${banner.type}`} role="alert">
          {banner.msg}
          <button className="btn-link" style={{ marginLeft:8, fontSize:'0.8rem' }} onClick={() => setBanner(null)}>✕</button>
        </div>
      )}

      <div className="sub-tabs">
        {[{id:'photos',label:'Photos'},{id:'links',label:'Drive Links'}].map(t => (
          <button key={t.id} className={`sub-tab-btn${tab===t.id?' active':''}`} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>

      {/* ── Photos tab ── */}
      {tab === 'photos' && (
        <div className="stack">
          {/* Upload form */}
          <div className="card stack-sm">
            <h3 style={{ fontWeight:700 }}>Upload photo</h3>
            <p className="text-muted" style={{ fontSize:'0.85rem' }}>
              Compressed client-side to WebP: thumb 400 px · full 1280 px · target ≤ 200 KB each.
            </p>
            <form onSubmit={handlePhotoUpload} className="stack-sm" noValidate>
              <div
                className={`drop-zone${dragging ? ' dragging' : ''}`}
                onDragOver={e => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                onClick={() => document.getElementById('photo-file-input').click()}
                role="button"
                tabIndex={0}
                aria-label="Drop or tap to select a photo"
                onKeyDown={e => e.key === 'Enter' && document.getElementById('photo-file-input').click()}
              >
                {uploadFile ? `✓ ${uploadFile.name}` : '📷 Tap or drop an image here'}
              </div>
              <input id="photo-file-input" type="file" accept="image/*" style={{ display:'none' }}
                onChange={e => setUploadFile(e.target.files[0] ?? null)} />
              <div className="form-group">
                <label className="form-label" htmlFor="photo-title">Title</label>
                <input id="photo-title" type="text" className="form-input" value={photoTitle}
                  onChange={e => setPhotoTitle(e.target.value)} maxLength={200} placeholder="Caption for this photo" />
              </div>
              {progress > 0 && progress < 100 && (
                <div className="upload-progress">
                  <div className="upload-progress-bar" style={{ width: progress + '%' }} />
                </div>
              )}
              <button type="submit" className="btn btn-primary"
                disabled={uploading || !uploadFile || !photoTitle.trim()}>
                {uploading ? `Uploading… ${progress}%` : 'Upload'}
              </button>
            </form>
          </div>

          {/* Photo grid */}
          {photos.length === 0 ? (
            <p className="text-muted">No photos yet.</p>
          ) : (
            <div className="gallery-admin-grid">
              {photos.map(p => (
                <div key={p.id} className="gallery-admin-item">
                  <img src={p.thumb_path} alt={p.title} loading="lazy" />
                  <div className="gallery-admin-caption">
                    <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{p.title}</span>
                    <button className="btn-icon" onClick={() => handleDelete(p.id)} aria-label={`Delete ${p.title}`}>🗑</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Drive links tab ── */}
      {tab === 'links' && (
        <div className="stack">
          <div className="card stack-sm">
            <h3 style={{ fontWeight:700 }}>Add Drive link</h3>
            <p className="text-muted" style={{ fontSize:'0.85rem' }}>Only https://drive.google.com and https://docs.google.com links are allowed.</p>
            <form onSubmit={handleAddLink} className="stack-sm" noValidate>
              <div className="form-group">
                <label className="form-label" htmlFor="link-title">Title</label>
                <input id="link-title" type="text" className="form-input" value={linkTitle}
                  onChange={e => setLinkTitle(e.target.value)} maxLength={200} />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="link-url">Drive URL</label>
                <input id="link-url" type="url" className="form-input" value={linkUrl}
                  onChange={e => setLinkUrl(e.target.value)} maxLength={500}
                  placeholder="https://drive.google.com/…" />
              </div>
              <button type="submit" className="btn btn-primary" disabled={addingLink}>
                {addingLink ? 'Adding…' : 'Add link'}
              </button>
            </form>
          </div>

          {links.length === 0 ? (
            <p className="text-muted">No Drive links yet.</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Title</th><th>URL</th><th></th></tr></thead>
                <tbody>
                  {links.map(l => (
                    <tr key={l.id}>
                      <td>{l.title}</td>
                      <td><a href={l.url} target="_blank" rel="noopener noreferrer" style={{ fontSize:'0.82rem' }}>
                        {l.url.slice(0, 50)}…
                      </a></td>
                      <td><button className="btn-icon" onClick={() => handleDelete(l.id)} aria-label="Delete link">🗑</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
