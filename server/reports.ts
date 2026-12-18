import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import type { RawImportRow } from '../src/shared/examEngine';

export async function generateCertificatePdfBuffer(params: {
  studentName: string;
  examTitle: string;
  scorePercentage: number;
  rank: number;
  verificationCode: string;
  issuedAt: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const w = doc.page.width;
    const h = doc.page.height;

    // Clean academic border
    doc.rect(24, 24, w - 48, h - 48).lineWidth(2).stroke('#1E40AF');
    doc.rect(32, 32, w - 64, h - 64).lineWidth(0.75).stroke('#6D28D9');

    doc
      .fillColor('#1E40AF')
      .fontSize(13)
      .font('Helvetica-Bold')
      .text('SCIENCE OLYMPIANS · NATIONAL ACADEMIC COUNCIL', 0, 72, { align: 'center' });

    doc
      .fillColor('#0F172A')
      .fontSize(34)
      .font('Helvetica-Bold')
      .text('Certificate of Academic Merit', 0, 112, { align: 'center' });

    doc
      .fillColor('#475569')
      .fontSize(13)
      .font('Helvetica')
      .text('Learn. Practice. Compete. Excel.', 0, 158, { align: 'center' });

    doc
      .fillColor('#334155')
      .fontSize(14)
      .text('This certificate is proudly awarded to', 0, 210, { align: 'center' });

    doc
      .fillColor('#1E3A8A')
      .fontSize(28)
      .font('Helvetica-Bold')
      .text(params.studentName, 0, 242, { align: 'center' });

    doc
      .fillColor('#334155')
      .fontSize(14)
      .font('Helvetica')
      .text(
        `for achieving ${params.scorePercentage.toFixed(1)}% (Rank #${params.rank}) in`,
        0,
        292,
        { align: 'center' }
      );

    doc
      .fillColor('#0F172A')
      .fontSize(20)
      .font('Helvetica-Bold')
      .text(params.examTitle, 0, 324, { align: 'center' });

    const formattedDate = new Date(params.issuedAt).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });

    doc
      .fillColor('#475569')
      .fontSize(11)
      .font('Helvetica')
      .text(`Issued on ${formattedDate}`, 72, h - 110)
      .text(`Verification ID: ${params.verificationCode}`, 0, h - 110, { align: 'center' })
      .text('Director of Examinations', w - 230, h - 110);

    doc.end();
  });
}

export async function generateStudyMaterialPdfBuffer(params: {
  title: string;
  subjectName: string;
  className: string;
  description: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 54 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fillColor('#1E40AF').fontSize(11).font('Helvetica-Bold').text('SCIENCE OLYMPIANS · STUDY COMPENDIUM');
    doc.moveDown(0.5);
    doc.fillColor('#0F172A').fontSize(22).font('Helvetica-Bold').text(params.title);
    doc.moveDown(0.3);
    doc
      .fillColor('#475569')
      .fontSize(11)
      .font('Helvetica')
      .text(`${params.subjectName} · ${params.className}`);
    doc.moveDown(1);
    doc.moveTo(54, doc.y).lineTo(540, doc.y).stroke('#CBD5E1');
    doc.moveDown(1);

    doc.fillColor('#1E293B').fontSize(12).font('Helvetica').text(params.description, { lineGap: 5 });
    doc.moveDown(1.2);
    doc.font('Helvetica-Bold').fontSize(13).text('Core Principles & Olympiad Strategy');
    doc.moveDown(0.4);
    doc
      .font('Helvetica')
      .fontSize(11)
      .text(
        '1. Always verify dimensional consistency before substituting numerical values.\n' +
          '2. Sketch free-body, ray, or molecular geometry diagrams to eliminate sign errors.\n' +
          '3. Track negative-marking risk: eliminate at least two options before guessing on competitive papers.\n' +
          '4. Review edge cases (limiting reagents, zero-friction boundaries, and critical angles).',
        { lineGap: 6 }
      );

    doc.end();
  });
}

export async function generateExamClassReportPdfBuffer(params: {
  examTitle: string;
  subjectName: string;
  className: string;
  totalMarks: number;
  rows: Array<{
    studentName: string;
    email: string;
    obtainedMarks: number;
    percentage: number;
    accuracy: number;
    violationCount: number;
    reviewStatus: string;
    passed: boolean;
  }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fillColor('#1E40AF').fontSize(11).font('Helvetica-Bold').text('SCIENCE OLYMPIANS · FACULTY ASSESSMENT REPORT');
    doc.moveDown(0.3);
    doc.fillColor('#0F172A').fontSize(18).font('Helvetica-Bold').text(params.examTitle);
    doc
      .fillColor('#475569')
      .fontSize(10)
      .font('Helvetica')
      .text(`${params.subjectName} · ${params.className} · Max Marks: ${params.totalMarks} · Attempts: ${params.rows.length}`);
    doc.moveDown(1);

    const startY = doc.y;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#0F172A');
    doc.text('Student', 40, startY, { width: 140 });
    doc.text('Score', 190, startY, { width: 65 });
    doc.text('%', 260, startY, { width: 45 });
    doc.text('Accuracy', 310, startY, { width: 60 });
    doc.text('Flags', 375, startY, { width: 45 });
    doc.text('Status', 425, startY, { width: 120 });

    doc.moveTo(40, startY + 14).lineTo(555, startY + 14).stroke('#CBD5E1');
    let y = startY + 22;

    doc.font('Helvetica').fontSize(9);
    for (const r of params.rows) {
      if (y > 760) {
        doc.addPage();
        y = 50;
      }
      doc.fillColor('#1E293B').text(r.studentName, 40, y, { width: 140 });
      doc.text(`${r.obtainedMarks}/${params.totalMarks}`, 190, y, { width: 65 });
      doc.text(`${r.percentage.toFixed(1)}%`, 260, y, { width: 45 });
      doc.text(`${r.accuracy.toFixed(1)}%`, 310, y, { width: 60 });
      doc.text(String(r.violationCount), 375, y, { width: 45 });
      doc.text(`${r.passed ? 'Passed' : 'Needs Review'} (${r.reviewStatus})`, 425, y, { width: 125 });
      y += 18;
    }

    doc.end();
  });
}

export async function generateExamClassReportExcelBuffer(params: {
  examTitle: string;
  totalMarks: number;
  rows: Array<{
    studentName: string;
    email: string;
    obtainedMarks: number;
    percentage: number;
    correctCount: number;
    incorrectCount: number;
    unattemptedCount: number;
    accuracy: number;
    violationCount: number;
    reviewStatus: string;
    submittedAt: string;
  }>;
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Science Olympians';
  const sheet = workbook.addWorksheet('Class Performance');

  sheet.columns = [
    { header: 'Student Name', key: 'studentName', width: 24 },
    { header: 'Email', key: 'email', width: 28 },
    { header: 'Obtained Marks', key: 'obtainedMarks', width: 15 },
    { header: 'Total Marks', key: 'totalMarks', width: 13 },
    { header: 'Percentage (%)', key: 'percentage', width: 15 },
    { header: 'Correct', key: 'correctCount', width: 10 },
    { header: 'Incorrect', key: 'incorrectCount', width: 10 },
    { header: 'Unattempted', key: 'unattemptedCount', width: 12 },
    { header: 'Accuracy (%)', key: 'accuracy', width: 14 },
    { header: 'Proctoring Flags', key: 'violationCount', width: 16 },
    { header: 'Review Status', key: 'reviewStatus', width: 15 },
    { header: 'Submitted At', key: 'submittedAt', width: 24 },
  ];

  sheet.getRow(1).font = { bold: true };
  for (const r of params.rows) {
    sheet.addRow({ ...r, totalMarks: params.totalMarks });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function generateQuestionTemplateExcelBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Questions Template');
  sheet.columns = [
    { header: 'type', key: 'type', width: 16 },
    { header: 'difficulty', key: 'difficulty', width: 12 },
    { header: 'subject', key: 'subject', width: 14 },
    { header: 'class', key: 'class', width: 12 },
    { header: 'chapter', key: 'chapter', width: 26 },
    { header: 'prompt', key: 'prompt', width: 48 },
    { header: 'formula', key: 'formula', width: 24 },
    { header: 'options', key: 'options', width: 38 },
    { header: 'correctAnswer', key: 'correctAnswer', width: 22 },
    { header: 'explanation', key: 'explanation', width: 38 },
    { header: 'marks', key: 'marks', width: 10 },
    { header: 'negativeMarks', key: 'negativeMarks', width: 14 },
  ];
  sheet.getRow(1).font = { bold: true };
  sheet.addRow({
    type: 'single_mcq',
    difficulty: 'olympiad',
    subject: 'Physics',
    class: 'Class 10',
    chapter: 'Ray Optics & Prisms',
    prompt: 'What is the critical angle for glass of refractive index 1.5 in air?',
    formula: '$$\\sin \\theta_c = \\frac{1}{n}$$',
    options: '41.8 degrees|45.0 degrees|30.0 degrees|60.0 degrees',
    correctAnswer: '41.8 degrees',
    explanation: 'arcsin(1/1.5) = 41.81 degrees.',
    marks: 4,
    negativeMarks: 1,
  });
  sheet.addRow({
    type: 'numerical',
    difficulty: 'hard',
    subject: 'Chemistry',
    class: 'Class 10',
    chapter: 'Chemical Bonding & Stoichiometry',
    prompt: 'How many moles of H2O are produced from 4 moles of H2 reacting with excess O2?',
    formula: '$$2H_2 + O_2 \\rightarrow 2H_2O$$',
    options: '',
    correctAnswer: '4',
    explanation: '1:1 molar ratio between H2 and H2O.',
    marks: 4,
    negativeMarks: 1,
  });
  const buf = await workbook.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function parseUploadedSpreadsheetRows(buffer: Buffer, filename: string): Promise<RawImportRow[]> {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) {
    const text = buffer.toString('utf8');
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return [];
    const parseCsvLine = (line: string): string[] => {
      const result: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = !inQuotes;
        } else if (ch === ',' && !inQuotes) {
          result.push(current.trim());
          current = '';
        } else {
          current += ch;
        }
      }
      result.push(current.trim());
      return result;
    };
    const headers = parseCsvLine(lines[0]);
    return lines.slice(1).map((line) => {
      const vals = parseCsvLine(line);
      const row: Record<string, string> = {};
      headers.forEach((h, idx) => {
        row[h] = vals[idx] ?? '';
      });
      return row as RawImportRow;
    });
  }

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const headers: string[] = [];
  const rows: RawImportRow[] = [];

  sheet.eachRow((row, rowNumber) => {
    const values = row.values as Array<unknown>;
    if (rowNumber === 1) {
      for (let i = 1; i < values.length; i++) {
        headers[i] = String(values[i] ?? '').trim();
      }
      return;
    }
    const obj: Record<string, string> = {};
    for (let i = 1; i < headers.length; i++) {
      const key = headers[i];
      if (!key) continue;
      const cellVal = values[i];
      if (cellVal && typeof cellVal === 'object' && 'text' in (cellVal as any)) {
        obj[key] = String((cellVal as any).text ?? '');
      } else {
        obj[key] = String(cellVal ?? '');
      }
    }
    if (Object.values(obj).some((v) => v.trim() !== '')) {
      rows.push(obj as RawImportRow);
    }
  });

  return rows;
}
