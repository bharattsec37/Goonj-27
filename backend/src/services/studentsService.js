import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { toCsv } from '../lib/csv.js';
import { notFound } from '../lib/errors.js';

function formatIst(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

function tableCell(text, bold = false) {
  return new TableCell({
    children: [
      new Paragraph({
        children: [new TextRun({ text: String(text ?? ''), bold, size: 20 })],
      }),
    ],
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
  });
}

async function buildDocxBuffer(headers, dataRows, title) {
  const headerRow = new TableRow({
    children: headers.map((h) => tableCell(h, true)),
    tableHeader: true,
  });
  const bodyRows = dataRows.map(
    (cells) => new TableRow({ children: cells.map((c) => tableCell(c)) }),
  );
  const table = new Table({
    rows: [headerRow, ...bodyRows],
    width: { size: 100, type: WidthType.PERCENTAGE },
  });
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph({ text: title, heading: HeadingLevel.HEADING_1 }),
          new Paragraph({
            text: `Exported: ${formatIst(new Date().toISOString())}  |  Total: ${dataRows.length}`,
          }),
          new Paragraph({ text: '' }),
          table,
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

export function createStudentsService({ repositories }) {
  const { events, registrations, admins } = repositories;

  async function resolveEvent(eventId) {
    const ev = eventId ? await events.getById(eventId) : await events.getActive();
    if (!ev) throw notFound('NO_ACTIVE_EVENT', 'No active event.');
    return ev;
  }

  async function adminNameMap() {
    const list = await admins.list();
    return new Map(list.map((a) => [a.id, a.name]));
  }

  function enrichAttendedBy(rows, names) {
    return rows.map((row) => ({
      ...row,
      attended_by_name: row.attended_by ? (names.get(row.attended_by) ?? row.attended_by) : null,
    }));
  }

  return {
    async listStudents({ type, page, limit, q, event_id: eventId }) {
      const event = await resolveEvent(eventId);
      const from = (page - 1) * limit;
      const to = from + limit - 1;
      const [{ rows, total }, names] = await Promise.all([
        registrations.page({ eventId: event.id, type, q, from, to }),
        adminNameMap(),
      ]);
      return {
        ok: true,
        rows: enrichAttendedBy(rows, names),
        total,
        page,
        limit,
      };
    },

    async exportStudents({ type, format, event_id: eventId }) {
      const event = await resolveEvent(eventId);
      const [rawRows, names] = await Promise.all([
        registrations.exportRows({ eventId: event.id, type }),
        adminNameMap(),
      ]);
      const rows = enrichAttendedBy(rawRows, names);

      const headers =
        type === 'attended'
          ? ['Sr', 'Name', 'Roll No', 'Branch', 'Registered At', 'Attended At', 'Entered By']
          : ['Sr', 'Name', 'Roll No', 'Branch', 'Status', 'Registered At'];

      const cells = rows.map((r, idx) =>
        type === 'attended'
          ? [
              idx + 1,
              r.name,
              r.roll_no,
              r.branch,
              formatIst(r.created_at),
              formatIst(r.attended_at),
              r.attended_by_name ?? '',
            ]
          : [idx + 1, r.name, r.roll_no, r.branch, r.status, formatIst(r.created_at)],
      );

      const slug = type === 'attended' ? 'attended' : 'registered';
      const datePart = new Date().toISOString().slice(0, 10);
      const baseName = `goonj-${slug}-${datePart}`;

      if (format === 'csv') {
        return {
          filename: `${baseName}.csv`,
          contentType: 'text/csv; charset=utf-8',
          body: toCsv(headers, cells),
        };
      }

      const title = `${event.name} — ${type === 'attended' ? 'Attended' : 'Registered'} Students`;
      return {
        filename: `${baseName}.docx`,
        contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        body: await buildDocxBuffer(headers, cells, title),
      };
    },
  };
}
