/**
 * GET /api/admin/export
 * Exports registered or attended students as .docx or .csv.
 *
 * Query params:
 *   type=registered|attended
 *   format=docx|csv
 *   event_id (optional, defaults to active event)
 */
import { requireAdmin } from '../../_lib/auth.js';
import { getDb, errBody } from '../../_lib/db.js';
import {
  Document, Packer, Table, TableRow, TableCell,
  Paragraph, TextRun, WidthType, AlignmentType,
  BorderStyle, HeadingLevel,
} from 'docx';
import { z } from 'zod';

const querySchema = z.object({
  type:     z.enum(['registered', 'attended']).default('registered'),
  format:   z.enum(['docx', 'csv']).default('csv'),
  event_id: z.coerce.number().int().positive().optional(),
});

function fmt(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

function buildCsv(rows, type) {
  const headers = type === 'attended'
    ? ['Sr', 'Name', 'Roll No', 'Branch', 'Registered At', 'Attended At', 'Entered By']
    : ['Sr', 'Name', 'Roll No', 'Branch', 'Status', 'Registered At'];

  const lines = [headers.join(',')];
  rows.forEach((r, i) => {
    const cells = type === 'attended'
      ? [i + 1, `"${r.name}"`, r.roll_no, `"${r.branch}"`, fmt(r.created_at), fmt(r.attended_at), r.attended_by ?? '']
      : [i + 1, `"${r.name}"`, r.roll_no, `"${r.branch}"`, r.status, fmt(r.created_at)];
    lines.push(cells.join(','));
  });
  return lines.join('\r\n');
}

function cell(text, bold = false) {
  return new TableCell({
    children: [new Paragraph({
      children: [new TextRun({ text: String(text ?? ''), bold, size: 20 })],
    })],
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
  });
}

async function buildDocx(rows, type, eventName) {
  const headers = type === 'attended'
    ? ['Sr', 'Name', 'Roll No', 'Branch', 'Registered At', 'Attended At', 'Entered By']
    : ['Sr', 'Name', 'Roll No', 'Branch', 'Status', 'Registered At'];

  const headerRow = new TableRow({
    children: headers.map(h => cell(h, true)),
    tableHeader: true,
  });

  const dataRows = rows.map((r, i) => {
    const cells = type === 'attended'
      ? [i + 1, r.name, r.roll_no, r.branch, fmt(r.created_at), fmt(r.attended_at), r.attended_by ?? '']
      : [i + 1, r.name, r.roll_no, r.branch, r.status, fmt(r.created_at)];
    return new TableRow({ children: cells.map(c => cell(c)) });
  });

  const table = new Table({
    rows: [headerRow, ...dataRows],
    width: { size: 100, type: WidthType.PERCENTAGE },
  });

  const doc = new Document({
    sections: [{
      children: [
        new Paragraph({
          text: `${eventName} — ${type === 'attended' ? 'Attended' : 'Registered'} Students`,
          heading: HeadingLevel.HEADING_1,
        }),
        new Paragraph({ text: `Exported: ${fmt(new Date().toISOString())}  |  Total: ${rows.length}` }),
        new Paragraph({ text: '' }),
        table,
      ],
    }],
  });

  return Packer.toBuffer(doc);
}

export default requireAdmin(async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  const parsed = querySchema.safeParse(req.query ?? {});
  if (!parsed.success) {
    return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
  }

  const { type, format, event_id: qEventId } = parsed.data;

  try {
    const db = getDb();

    let eventId = qEventId;
    let eventName = 'Goonj';
    if (!eventId) {
      const { data: ev } = await db.from('events').select('id, name').eq('is_active', true).single();
      if (!ev) return res.status(404).json(errBody('NO_ACTIVE_EVENT', 'No active event.'));
      eventId  = ev.id;
      eventName = ev.name;
    } else {
      const { data: ev } = await db.from('events').select('name').eq('id', eventId).single();
      if (ev) eventName = ev.name;
    }

    // Fetch all rows (up to 2000 — Supabase free row limit per query)
    let query = db
      .from('registrations')
      .select('name, roll_no, branch, status, created_at, attended_at, attended_by')
      .eq('event_id', eventId)
      .order('created_at', { ascending: true })
      .limit(2000);

    if (type === 'attended') query = query.not('attended_at', 'is', null);

    const { data: rows, error } = await query;
    if (error) throw error;

    const slug = type === 'attended' ? 'attended' : 'registered';
    const datePart = new Date().toISOString().slice(0, 10);
    const filename = `goonj-${slug}-${datePart}`;

    if (format === 'csv') {
      const csv = buildCsv(rows ?? [], type);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
      return res.status(200).send(csv);
    }

    // docx
    const buf = await buildDocx(rows ?? [], type, eventName);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.docx"`);
    return res.status(200).send(buf);

  } catch (err) {
    console.error('[export]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Export failed. Try again.'));
  }
});
