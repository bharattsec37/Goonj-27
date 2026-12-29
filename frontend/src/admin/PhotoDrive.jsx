import { useEffect, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { getPhotoDriveAdmin, updatePhotoDriveAdmin } from '../lib/api.js';

const ALLOWED_HOSTS = ['drive.google.com', 'docs.google.com'];

function validateClientDriveUrl(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  let u;
  try {
    u = new URL(trimmed);
  } catch {
    return 'Must be a valid https:// URL.';
  }
  if (u.protocol !== 'https:') return 'Only https:// links are allowed.';
  if (!ALLOWED_HOSTS.includes(u.hostname.toLowerCase())) {
    return 'Only drive.google.com or docs.google.com links are allowed.';
  }
  return null;
}

export default function PhotoDrive() {
  const [uploadUrl, setUploadUrl] = useState('');
  const [mainUrl, setMainUrl] = useState('');
  const [deprecatedLinks, setDeprecatedLinks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);

  async function load() {
    setLoading(true);
    setError(null);
    const res = await getPhotoDriveAdmin();
    setLoading(false);
    if (res.ok) {
      setUploadUrl(res.upload_drive_url || '');
      setMainUrl(res.main_drive_url || '');
      setDeprecatedLinks(res.deprecated_links || []);
    } else {
      setError(res);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleSave(e) {
    e.preventDefault();
    setBanner(null);
    const err1 = validateClientDriveUrl(uploadUrl);
    if (err1) {
      setBanner({ type: 'error', msg: `Upload folder link: ${err1}` });
      return;
    }
    const err2 = validateClientDriveUrl(mainUrl);
    if (err2) {
      setBanner({ type: 'error', msg: `Official photos link: ${err2}` });
      return;
    }

    setSaving(true);
    const res = await updatePhotoDriveAdmin({
      upload_drive_url: uploadUrl.trim() || null,
      main_drive_url: mainUrl.trim() || null,
    });
    setSaving(false);

    if (res.ok) {
      setUploadUrl(res.upload_drive_url || '');
      setMainUrl(res.main_drive_url || '');
      setBanner({ type: 'success', msg: 'Event Photo Drive links updated.' });
    } else {
      setBanner({ type: 'error', err: res, msg: res.message || 'Could not update Drive links.' });
    }
  }

  if (loading) return <p className="loading-text">Loading Photo Drive settings…</p>;
  if (error) return <ErrorBanner error={error} onRetry={load} />;

  const uploadValid = uploadUrl.trim() && !validateClientDriveUrl(uploadUrl);
  const mainValid = mainUrl.trim() && !validateClientDriveUrl(mainUrl);

  return (
    <div className="stack">
      <div>
        <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Event Photo Drive</h2>
        <p className="text-muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
          Configure the two Google Drive folders shown on the student Gallery tab. Leave either
          field blank to display a disabled “Coming Soon” card to students.
        </p>
      </div>

      {banner &&
        (banner.type === 'error' ? (
          <ErrorBanner error={banner.err || banner.msg} />
        ) : (
          <div className={`banner banner-${banner.type}`} role="status">
            {banner.msg}
            <button
              type="button"
              className="btn-link"
              style={{ marginLeft: 8, fontSize: '0.8rem' }}
              onClick={() => setBanner(null)}
            >
              ✕
            </button>
          </div>
        ))}

      <form className="card stack" onSubmit={handleSave} noValidate>
        <div className="form-group">
          <label className="form-label" htmlFor="upload-drive-url">
            1. Upload your event photos (Student Upload Folder)
          </label>
          <input
            id="upload-drive-url"
            type="url"
            className="form-input"
            value={uploadUrl}
            onChange={(e) => setUploadUrl(e.target.value)}
            maxLength={500}
            placeholder="https://drive.google.com/drive/folders/…"
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {uploadValid ? (
              <a
                href={uploadUrl.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
              >
                Test link ↗
              </a>
            ) : (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
                disabled
              >
                Test link ↗
              </button>
            )}
            {uploadUrl && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
                onClick={() => setUploadUrl('')}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="main-drive-url">
            2. Official event photos (Download-Only Folder)
          </label>
          <input
            id="main-drive-url"
            type="url"
            className="form-input"
            value={mainUrl}
            onChange={(e) => setMainUrl(e.target.value)}
            maxLength={500}
            placeholder="https://drive.google.com/drive/folders/…"
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {mainValid ? (
              <a
                href={mainUrl.trim()}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
              >
                Test link ↗
              </a>
            ) : (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
                disabled
              >
                Test link ↗
              </button>
            )}
            {mainUrl && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
                onClick={() => setMainUrl('')}
              >
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="banner banner-info" style={{ fontSize: '0.82rem', lineHeight: 1.5 }}>
          <strong>Google Drive sharing checklist:</strong>
          <ul style={{ paddingLeft: 18, marginTop: 4 }}>
            <li>
              <strong>Official event photos:</strong> share as{' '}
              <em>Anyone with the link → Viewer</em> so students can view and download without
              altering files.
            </li>
            <li>
              <strong>Student upload folder:</strong> in personal Google Accounts (<em>My Drive</em>
              ), Google offers <em>Viewer / Commenter / Editor</em> only — granting{' '}
              <em>Editor</em> lets anyone with the link delete or move others’ uploads. Prefer a
              Google Workspace <em>Shared Drive</em> folder with the <strong>Contributor</strong>{' '}
              role (adds files, blocks deletion), or periodically move uploaded photos into the
              Viewer-only Official folder as a backup.
            </li>
          </ul>
        </div>

        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save Photo Drive links'}
        </button>
      </form>

      {/* Legacy deprecated gallery links preserved non-destructively for one-click copying */}
      {deprecatedLinks.length > 0 && (
        <div className="card stack-sm" aria-label="Deprecated Drive links">
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700 }}>
            Legacy Gallery Drive Links (Deprecated)
          </h3>
          <p className="text-muted" style={{ fontSize: '0.82rem' }}>
            These older Drive links were preserved from the previous Gallery list and are hidden
            from students. Copy any URL you still need into the two fields above.
          </p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>URL</th>
                </tr>
              </thead>
              <tbody>
                {deprecatedLinks.map((item) => (
                  <tr key={item.id}>
                    <td>{item.title}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: '0.78rem', overflowWrap: 'anywhere' }}>
                      {item.url}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
