import { guideSections } from '../content/guide.js';

export default function Guide() {
  return (
    <div className="stack">
      <div>
        <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Committee Guide</h2>
        <p className="text-muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
          Exact reference for what requires a code redeploy versus what can be updated live in this
          panel. Rows marked <strong>★ Super Admin</strong> require a Super Admin account.
        </p>
      </div>

      {guideSections.map((section) => (
        <section key={section.id} className="card stack-sm">
          <div>
            <h3 style={{ fontWeight: 700, color: 'var(--color-primary)', fontSize: '1rem' }}>
              {section.title}
            </h3>
            <p className="text-muted" style={{ fontSize: '0.84rem' }}>
              {section.subtitle}
            </p>
          </div>

          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>What</th>
                  <th>Where</th>
                  <th>Who</th>
                  <th>Redeploy?</th>
                </tr>
              </thead>
              <tbody>
                {section.rows.map((row) => (
                  <tr key={row.what}>
                    <td style={{ minWidth: 200 }}>{row.what}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: '0.8rem', minWidth: 200 }}>
                      {row.where}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {row.superOnly ? (
                        <span
                          className="status-badge status-waiting"
                          style={{ fontSize: '0.75rem' }}
                        >
                          ★ {row.who}
                        </span>
                      ) : (
                        row.who
                      )}
                    </td>
                    <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{row.redeploy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
