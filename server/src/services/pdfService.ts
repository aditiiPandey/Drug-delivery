import PDFDocument from 'pdfkit';
import type { DatabaseSync } from 'node:sqlite';
import { calculateAgeAtDate, formatReferenceInterval } from './referenceEngine.js';
import type { ReferenceRangeRow, ResultStatus, Sex } from '../types/domain.js';

export interface ReportDetailPayload {
  report: {
    id: number;
    report_code: string;
    report_title: string;
    report_type: string;
    collection_date: string;
    generated_at: string;
    verified_at: string | null;
    verification_status: 'pending' | 'partial' | 'verified';
    authenticity_hash: string;
    is_demo: number;
    order_code: string | null;
    generated_by_name: string | null;
    verified_by_name: string | null;
  };
  laboratory: {
    id: number;
    code: string;
    name: string;
    address: string;
    contact: string;
    accreditation: string | null;
    header_note: string | null;
    footer_disclaimer: string;
  };
  patient: {
    id: number;
    patient_code: string;
    full_name: string;
    date_of_birth: string;
    age_years: number;
    sex: Sex;
    blood_group: string | null;
    contact: string;
    is_demo: number;
  };
  verifiedResults: Array<{
    id: number;
    test_name: string;
    test_code: string;
    category_name: string;
    measured_value: number;
    unit: string;
    reference_interval: string;
    result_status: ResultStatus;
    verification_status: string;
    source: string;
    collection_date: string;
    method: string | null;
    interpretation: string | null;
    verified_by_name: string | null;
    verified_at: string | null;
  }>;
  unverifiedResults: Array<{
    id: number;
    test_name: string;
    test_code: string;
    category_name: string;
    measured_value: number;
    unit: string;
    reference_interval: string;
    result_status: ResultStatus;
    verification_status: string;
    source: string;
    collection_date: string;
    entered_by_name: string | null;
  }>;
}

export function getReportDetailData(
  db: DatabaseSync,
  reportId: number
): ReportDetailPayload | null {
  const report = db
    .prepare(
      `SELECT r.*, o.order_code,
              ug.name as generated_by_name,
              uv.name as verified_by_name
       FROM reports r
       LEFT JOIN test_orders o ON o.id = r.order_id
       LEFT JOIN users ug ON ug.id = r.generated_by
       LEFT JOIN users uv ON uv.id = r.verified_by
       WHERE r.id = ?`
    )
    .get(reportId) as
    | (ReportDetailPayload['report'] & {
        patient_id: number;
        order_id: number | null;
        laboratory_id: number;
      })
    | undefined;

  if (!report) return null;

  const laboratory = db
    .prepare('SELECT * FROM laboratories WHERE id = ?')
    .get(report.laboratory_id) as ReportDetailPayload['laboratory'];

  const patientRaw = db
    .prepare(
      'SELECT id, patient_code, full_name, date_of_birth, sex, blood_group, contact, is_demo FROM patients WHERE id = ?'
    )
    .get(report.patient_id) as Omit<ReportDetailPayload['patient'], 'age_years'>;

  const ageYears = Math.floor(calculateAgeAtDate(patientRaw.date_of_birth, report.collection_date));

  const resultsQuery = report.order_id
    ? `WHERE r.order_id = ? AND r.is_current = 1 AND r.verification_status NOT IN ('rejected', 'superseded')`
    : `WHERE r.patient_id = ? AND r.collection_date = ? AND r.is_current = 1 AND r.verification_status NOT IN ('rejected', 'superseded')`;

  const queryParams = report.order_id
    ? [report.order_id]
    : [report.patient_id, report.collection_date];

  const rows = db
    .prepare(
      `SELECT r.*, t.test_name, t.test_code, t.method,
              t.interpretation_low, t.interpretation_high, t.interpretation_normal,
              c.name as category_name,
              ue.name as entered_by_name,
              uv.name as verified_by_name,
              rr.id as rr_id, rr.lower_limit, rr.upper_limit, rr.critical_low, rr.critical_high
       FROM test_results r
       JOIN diagnostic_tests t ON t.id = r.test_id
       JOIN diagnostic_categories c ON c.id = t.category_id
       LEFT JOIN users ue ON ue.id = r.entered_by
       LEFT JOIN users uv ON uv.id = r.verified_by
       LEFT JOIN reference_ranges rr ON rr.id = r.reference_range_id
       ${resultsQuery}
       ORDER BY c.display_order ASC, t.id ASC`
    )
    .all(...queryParams) as Array<{
    id: number;
    test_name: string;
    test_code: string;
    method: string | null;
    interpretation_low: string | null;
    interpretation_high: string | null;
    interpretation_normal: string | null;
    category_name: string;
    measured_value: number;
    unit: string;
    result_status: ResultStatus;
    verification_status: string;
    source: string;
    collection_date: string;
    entered_by_name: string | null;
    verified_by_name: string | null;
    verified_at: string | null;
    rr_id: number | null;
    lower_limit: number | null;
    upper_limit: number | null;
    critical_low: number | null;
    critical_high: number | null;
  }>;

  const verifiedResults: ReportDetailPayload['verifiedResults'] = [];
  const unverifiedResults: ReportDetailPayload['unverifiedResults'] = [];

  for (const row of rows) {
    const fakeRange = row.rr_id
      ? ({
          id: row.rr_id,
          lower_limit: row.lower_limit,
          upper_limit: row.upper_limit,
          critical_low: row.critical_low,
          critical_high: row.critical_high,
        } as ReferenceRangeRow)
      : null;

    const intervalStr = formatReferenceInterval(fakeRange, row.unit);

    if (row.verification_status === 'verified') {
      let interpretation: string | null = null;
      if (row.result_status === 'below_range' || row.result_status === 'critical_low') {
        interpretation = row.interpretation_low;
      } else if (row.result_status === 'above_range' || row.result_status === 'critical_high') {
        interpretation = row.interpretation_high;
      } else if (row.result_status === 'normal') {
        interpretation = row.interpretation_normal;
      }

      verifiedResults.push({
        id: row.id,
        test_name: row.test_name,
        test_code: row.test_code,
        category_name: row.category_name,
        measured_value: row.measured_value,
        unit: row.unit,
        reference_interval: intervalStr,
        result_status: row.result_status,
        verification_status: row.verification_status,
        source: row.source,
        collection_date: row.collection_date,
        method: row.method,
        interpretation,
        verified_by_name: row.verified_by_name,
        verified_at: row.verified_at,
      });
    } else {
      unverifiedResults.push({
        id: row.id,
        test_name: row.test_name,
        test_code: row.test_code,
        category_name: row.category_name,
        measured_value: row.measured_value,
        unit: row.unit,
        reference_interval: 'Pending laboratory verification',
        result_status: 'unverified',
        verification_status: row.verification_status,
        source: row.source,
        collection_date: row.collection_date,
        entered_by_name: row.entered_by_name,
      });
    }
  }

  return {
    report: {
      id: report.id,
      report_code: report.report_code,
      report_title: report.report_title,
      report_type: report.report_type,
      collection_date: report.collection_date,
      generated_at: report.generated_at,
      verified_at: report.verified_at,
      verification_status: report.verification_status,
      authenticity_hash: report.authenticity_hash,
      is_demo: report.is_demo,
      order_code: report.order_code,
      generated_by_name: report.generated_by_name,
      verified_by_name: report.verified_by_name,
    },
    laboratory,
    patient: {
      ...patientRaw,
      age_years: ageYears,
    },
    verifiedResults,
    unverifiedResults,
  };
}

function statusFlagLabel(status: ResultStatus): string {
  switch (status) {
    case 'normal':
      return 'Normal';
    case 'below_range':
      return 'LOW';
    case 'above_range':
      return 'HIGH';
    case 'critical_low':
      return 'CRITICAL LOW';
    case 'critical_high':
      return 'CRITICAL HIGH';
    case 'no_applicable_range':
      return 'No Range';
    default:
      return 'UNVERIFIED';
  }
}

export async function generateDiagnosticReportPdf(
  payload: ReportDetailPayload
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 44, bottom: 52, left: 42, right: 42 },
      bufferPages: true,
      info: {
        Title: `${payload.report.report_code} - ${payload.report.report_title}`,
        Author: payload.laboratory.name,
        Subject: 'Diagnostic Laboratory Report',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const leftX = doc.page.margins.left;
    const primaryBlue = '#1F3A5F';
    const tealAccent = '#2A7F7A';
    const textDark = '#1E2630';
    const textMuted = '#6B7280';
    const borderGrey = '#D9D4CB';

    // Header / Letterhead
    doc
      .fillColor(primaryBlue)
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(payload.laboratory.name, leftX, 38);

    doc
      .fillColor(textMuted)
      .font('Helvetica')
      .fontSize(8.5)
      .text(payload.laboratory.address, leftX, 57)
      .text(
        `Contact: ${payload.laboratory.contact}${payload.laboratory.accreditation ? `  |  ${payload.laboratory.accreditation}` : ''}`,
        leftX,
        68
      );

    if (payload.report.is_demo === 1 || payload.patient.is_demo === 1) {
      doc
        .rect(leftX + pageWidth - 115, 38, 115, 20)
        .fillAndStroke('#FDF6E9', '#C98A1B');
      doc
        .fillColor('#8F5E0C')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text('DEMO DATA REPORT', leftX + pageWidth - 115, 44, {
          width: 115,
          align: 'center',
        });
    }

    // Horizontal rule
    doc
      .moveTo(leftX, 86)
      .lineTo(leftX + pageWidth, 86)
      .lineWidth(1.5)
      .strokeColor(primaryBlue)
      .stroke();

    // Patient & Report Identity Grid
    const boxTop = 94;
    doc.rect(leftX, boxTop, pageWidth, 68).lineWidth(0.75).strokeColor(borderGrey).stroke();

    doc.fillColor(textDark).font('Helvetica-Bold').fontSize(9);
    doc.text('Patient Name:', leftX + 10, boxTop + 9);
    doc.font('Helvetica').text(payload.patient.full_name, leftX + 86, boxTop + 9);

    doc.font('Helvetica-Bold').text('Patient ID:', leftX + 10, boxTop + 25);
    doc.font('Helvetica').text(payload.patient.patient_code, leftX + 86, boxTop + 25);

    doc.font('Helvetica-Bold').text('Age / Sex:', leftX + 10, boxTop + 41);
    doc
      .font('Helvetica')
      .text(
        `${payload.patient.age_years} Yrs / ${payload.patient.sex === 'M' ? 'Male' : payload.patient.sex === 'F' ? 'Female' : 'Other'}${payload.patient.blood_group ? `  |  Blood Group: ${payload.patient.blood_group}` : ''}`,
        leftX + 86,
        boxTop + 41
      );

    const rightCol = leftX + pageWidth / 2 + 10;
    doc.font('Helvetica-Bold').text('Report ID:', rightCol, boxTop + 9);
    doc.font('Helvetica').text(payload.report.report_code, rightCol + 92, boxTop + 9);

    doc.font('Helvetica-Bold').text('Collection Date:', rightCol, boxTop + 25);
    doc.font('Helvetica').text(payload.report.collection_date, rightCol + 92, boxTop + 25);

    doc.font('Helvetica-Bold').text('Reported Date:', rightCol, boxTop + 41);
    doc
      .font('Helvetica')
      .text(payload.report.generated_at.slice(0, 10), rightCol + 92, boxTop + 41);

    // Report Title
    let cursorY = boxTop + 82;
    doc
      .fillColor(primaryBlue)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(payload.report.report_title.toUpperCase(), leftX, cursorY, {
        width: pageWidth,
        align: 'left',
      });
    cursorY += 20;

    const drawTableHeader = (y: number) => {
      doc.rect(leftX, y, pageWidth, 22).fill('#F3F1EC');
      doc
        .fillColor(primaryBlue)
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text('INVESTIGATION', leftX + 8, y + 7, { width: 175 })
        .text('OBSERVED VALUE', leftX + 188, y + 7, { width: 85, align: 'right' })
        .text('UNIT', leftX + 282, y + 7, { width: 65 })
        .text('REFERENCE INTERVAL', leftX + 350, y + 7, { width: 95 })
        .text('FLAG', leftX + 448, y + 7, { width: 60, align: 'right' });
      return y + 24;
    };

    const ensureSpace = (needed: number) => {
      if (cursorY + needed > doc.page.height - 85) {
        doc.addPage();
        cursorY = 46;
        return true;
      }
      return false;
    };

    // Section 1: Laboratory-Verified Findings
    doc
      .fillColor(tealAccent)
      .font('Helvetica-Bold')
      .fontSize(9)
      .text('LABORATORY-VERIFIED INVESTIGATIONS', leftX, cursorY);
    cursorY += 14;

    if (payload.verifiedResults.length === 0) {
      doc
        .fillColor(textMuted)
        .font('Helvetica-Oblique')
        .fontSize(9)
        .text('No laboratory-verified results are currently attached to this report.', leftX, cursorY);
      cursorY += 22;
    } else {
      cursorY = drawTableHeader(cursorY);

      for (const r of payload.verifiedResults) {
        if (ensureSpace(34)) {
          cursorY = drawTableHeader(cursorY);
        }

        const flagText = statusFlagLabel(r.result_status);
        const flagColor =
          r.result_status === 'critical_low' || r.result_status === 'critical_high'
            ? '#B83A3A'
            : r.result_status === 'below_range' || r.result_status === 'above_range'
            ? '#C98A1B'
            : r.result_status === 'normal'
            ? '#2F7D5B'
            : textMuted;

        doc
          .fillColor(textDark)
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(r.test_name, leftX + 8, cursorY + 4, { width: 175 });

        doc
          .fillColor(flagColor === '#2F7D5B' ? textDark : flagColor)
          .font(r.result_status === 'normal' ? 'Helvetica' : 'Helvetica-Bold')
          .text(String(r.measured_value), leftX + 188, cursorY + 4, { width: 85, align: 'right' });

        doc
          .fillColor(textMuted)
          .font('Helvetica')
          .text(r.unit, leftX + 282, cursorY + 4, { width: 65 });

        doc
          .fillColor(textDark)
          .text(r.reference_interval, leftX + 350, cursorY + 4, { width: 95 });

        doc
          .fillColor(flagColor)
          .font('Helvetica-Bold')
          .fontSize(8)
          .text(flagText, leftX + 448, cursorY + 5, { width: 60, align: 'right' });

        cursorY += 18;
        if (r.method) {
          doc
            .fillColor(textMuted)
            .font('Helvetica')
            .fontSize(7.5)
            .text(`Method: ${r.method}`, leftX + 8, cursorY, { width: pageWidth - 16 });
          cursorY += 10;
        }
        if (r.interpretation && r.result_status !== 'normal') {
          doc
            .fillColor(textMuted)
            .font('Helvetica-Oblique')
            .fontSize(7.5)
            .text(`Note: ${r.interpretation}`, leftX + 8, cursorY, { width: pageWidth - 16 });
          cursorY += 11;
        }

        doc
          .moveTo(leftX, cursorY + 2)
          .lineTo(leftX + pageWidth, cursorY + 2)
          .lineWidth(0.5)
          .strokeColor('#EAE6DF')
          .stroke();
        cursorY += 6;
      }
    }

    // Section 2: Unverified / Patient-Submitted Results (strictly separated!)
    if (payload.unverifiedResults.length > 0) {
      cursorY += 10;
      ensureSpace(60);
      doc
        .rect(leftX, cursorY, pageWidth, 20)
        .fillAndStroke('#FDF6E9', '#C98A1B');
      doc
        .fillColor('#8F5E0C')
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(
          'UNVERIFIED / PATIENT-SUBMITTED RESULTS (NOT LABORATORY VERIFIED)',
          leftX + 8,
          cursorY + 6
        );
      cursorY += 26;

      cursorY = drawTableHeader(cursorY);
      for (const u of payload.unverifiedResults) {
        if (ensureSpace(26)) {
          cursorY = drawTableHeader(cursorY);
        }
        doc
          .fillColor(textDark)
          .font('Helvetica')
          .fontSize(9)
          .text(u.test_name, leftX + 8, cursorY + 4, { width: 175 })
          .text(String(u.measured_value), leftX + 188, cursorY + 4, { width: 85, align: 'right' })
          .text(u.unit, leftX + 282, cursorY + 4, { width: 65 })
          .fillColor(textMuted)
          .text('Pending verification', leftX + 350, cursorY + 4, { width: 95 })
          .fillColor('#8F5E0C')
          .font('Helvetica-Bold')
          .fontSize(8)
          .text('UNVERIFIED', leftX + 448, cursorY + 5, { width: 60, align: 'right' });

        cursorY += 20;
        doc
          .moveTo(leftX, cursorY)
          .lineTo(leftX + pageWidth, cursorY)
          .lineWidth(0.5)
          .strokeColor('#EAE6DF')
          .stroke();
        cursorY += 4;
      }
    }

    // Verification & Authenticity Block
    cursorY += 16;
    ensureSpace(85);
    doc
      .moveTo(leftX, cursorY)
      .lineTo(leftX + pageWidth, cursorY)
      .lineWidth(0.75)
      .strokeColor(borderGrey)
      .stroke();
    cursorY += 10;

    doc
      .fillColor(textDark)
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(
        `Verification Status: ${payload.report.verification_status.toUpperCase()}`,
        leftX,
        cursorY
      );
    doc
      .font('Helvetica')
      .text(
        `Authorized Laboratory Professional: ${payload.report.verified_by_name ?? 'Pending Sign-off'}`,
        leftX + 220,
        cursorY
      );
    cursorY += 14;
    doc
      .fillColor(textMuted)
      .fontSize(8)
      .text(
        `Generated: ${payload.report.generated_at}   |   Authenticity Code: ${payload.report.authenticity_hash}`,
        leftX,
        cursorY
      );
    cursorY += 14;
    doc
      .fontSize(7.5)
      .text(
        `Medical Disclaimer: ${payload.laboratory.footer_disclaimer} Illustrative demo reference intervals must be validated by an accredited laboratory prior to clinical deployment.`,
        leftX,
        cursorY,
        { width: pageWidth }
      );

    // Add page numbers across all pages
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc
        .fillColor(textMuted)
        .font('Helvetica')
        .fontSize(7.5)
        .text(
          `Diagnostic Health Monitoring System  |  Report ${payload.report.report_code}  |  Page ${i + 1} of ${range.count}`,
          leftX,
          doc.page.height - 32,
          { width: pageWidth, align: 'center' }
        );
    }

    doc.end();
  });
}
