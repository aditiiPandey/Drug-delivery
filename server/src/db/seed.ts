import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '../services/authService.js';
import { initializeSchema } from './schema.js';
import { withTransaction } from './connection.js';
import { classifyMeasuredValue, selectApplicableReferenceRange } from '../services/referenceEngine.js';
import { encryptSecretValue } from '../services/mfaService.js';
import { seedDefaultPermissionsAndPolicies } from '../services/permissionService.js';
import type { ResultSource, Sex, VerificationStatus } from '../types/domain.js';

export const DEMO_DEV_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

export function seedDatabase(db: DatabaseSync, options?: { force?: boolean }): void {
  initializeSchema(db);

  const existingLabs = db.prepare('SELECT COUNT(*) as cnt FROM laboratories').get() as { cnt: number };
  if (existingLabs.cnt > 0 && !options?.force) {
    return;
  }

  withTransaction(db, () => {
    seedDefaultPermissionsAndPolicies(db);

    // 1. Laboratories
    db.prepare(`
      INSERT INTO laboratories (code, name, address, contact, accreditation, header_note, footer_disclaimer)
      VALUES
        ('LAB-01', 'Apex Clinical Reference Laboratory', '14 Healthcare Enclave, Sector 18, Gurugram, Haryana 122015', '+91-11-4090-2200 | lab@apexclinical.demo', 'NABL Demo Ref #MC-9041', 'Automated Hematology, Clinical Biochemistry & Immunoassay Division', 'DEMO DATA — Illustrative laboratory report for demonstration only. Validate all intervals prior to clinical use.'),
        ('LAB-02', 'Metro Central Pathology Unit', '208 Medical Chambers, Dadar West, Mumbai 400028', '+91-22-4880-3100 | metro@apexclinical.demo', 'ISO 15189 Demo Ref #2209', 'Regional Clinical Pathology Unit', 'DEMO DATA — Illustrative laboratory report for demonstration only.')
    `).run();

    const lab1 = (db.prepare("SELECT id FROM laboratories WHERE code = 'LAB-01'").get() as { id: number }).id;
    const lab2 = (db.prepare("SELECT id FROM laboratories WHERE code = 'LAB-02'").get() as { id: number }).id;

    // 2. Demo Users (one per role + secondary doctor for isolation)
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, phone, password_hash, role, laboratory_id, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active')
    `);

    const adminId = Number(
      insertUser.run('Dr. Arjun Kapoor (Admin)', 'admin@dhms.demo', '+91-98100-00001', hashPassword('DemoAdmin!2026'), 'admin', null).lastInsertRowid
    );
    const doctorId = Number(
      insertUser.run('Dr. Meera Deshmukh', 'doctor@dhms.demo', '+91-98100-00002', hashPassword('DemoDoctor!2026'), 'doctor', null).lastInsertRowid
    );
    const doctor2Id = Number(
      insertUser.run('Dr. Siddharth Rao', 'doctor2@dhms.demo', '+91-98100-00005', hashPassword('DemoDoctor2!2026'), 'doctor', null).lastInsertRowid
    );
    const labProId = Number(
      insertUser.run('Rohan Kulkarni (Senior Technologist)', 'lab@dhms.demo', '+91-98100-00003', hashPassword('DemoLab!2026'), 'lab_professional', lab1).lastInsertRowid
    );
    const patientUserId = Number(
      insertUser.run('Aarav Sharma', 'patient@dhms.demo', '+91-98100-00004', hashPassword('DemoPatient!2026'), 'patient', null).lastInsertRowid
    );

    // Explicitly provisioned Developer / Security Engineer (MFA enabled, zero default patient access)
    const devId = Number(
      db
        .prepare(
          `INSERT INTO users (name, email, phone, password_hash, role, laboratory_id, mfa_secret, mfa_enabled, status)
           VALUES (?, ?, ?, ?, 'developer', NULL, ?, 1, 'active')`
        )
        .run(
          'Vikramaditya Sen (Security Engineer)',
          'dev@dhms.demo',
          '+91-98100-00099',
          hashPassword('DevSecOps!2026#Secure'),
          DEMO_DEV_TOTP_SECRET
        ).lastInsertRowid
    );

    // Encrypted infrastructure secrets metadata (never exposed raw to frontend)
    const s1 = encryptSecretValue('dhms_prod_signing_key_9f83a2');
    const s2 = encryptSecretValue('smtp_relay_key_7c21b9');
    db.prepare(
      `INSERT INTO developer_secrets (secret_key, encrypted_value, masked_preview, category, description, updated_by)
       VALUES
         ('SESSION_HMAC_KEY', ?, ?, 'authentication', 'Primary session token HMAC signing secret', ?),
         ('SMTP_API_KEY', ?, ?, 'integration', 'Outbound clinical alert mail relay credential', ?)`
    ).run(s1.encrypted, s1.maskedPreview, devId, s2.encrypted, s2.maskedPreview, devId);

    // 3. Diagnostic Categories
    const categories = [
      ['CBC', 'Complete Blood Count', 'Cellular blood components, hemoglobin, red cell indices, and leukocyte differential.', 1],
      ['LFT', 'Liver Function Test', 'Hepatic transaminases, cholestatic enzymes, bilirubin fractions, and serum proteins.', 2],
      ['KFT', 'Kidney Function Test', 'Renal filtration markers, nitrogenous waste products, and serum electrolytes.', 3],
      ['CARDIAC', 'Cardiac Profile', 'Myocardial injury and cardiac hemodynamic stress biomarkers.', 4],
      ['LIPID', 'Lipid Profile', 'Cholesterol fractions, triglycerides, and atherogenic ratios.', 5],
      ['GLUCOSE', 'Glucose Profile', 'Glycemic control markers including fasting, postprandial, and glycated hemoglobin.', 6],
      ['INFLAM', 'Inflammatory Markers', 'Acute-phase reactants and systemic inflammation indicators.', 7],
      ['IMMUNE', 'Immune Profile', 'Immunoglobulin classes and configurable autoimmune screening indices.', 8],
      ['TOXICITY', 'Toxicity-Related Indicators', 'Supplementary exposure and organ-monitoring laboratory biomarkers.', 9],
    ] as const;

    const catMap = new Map<string, number>();
    const insCat = db.prepare(`
      INSERT INTO diagnostic_categories (code, name, description, display_order, is_active)
      VALUES (?, ?, ?, ?, 1)
    `);
    for (const [code, name, desc, order] of categories) {
      const id = Number(insCat.run(code, name, desc, order).lastInsertRowid);
      catMap.set(code, id);
    }

    // 4. Diagnostic Tests + Illustrative Reference Ranges
    interface TestSeed {
      cat: string;
      code: string;
      name: string;
      unit: string;
      method: string;
      minP: number;
      maxP: number;
      tox: 'liver' | 'kidney' | 'blood' | 'cardiac' | 'neurological' | 'other' | null;
      lowNote?: string;
      highNote?: string;
      ranges: Array<{
        sex?: 'ALL' | 'M' | 'F';
        ageMin?: number;
        ageMax?: number;
        low: number | null;
        high: number | null;
        critLow?: number | null;
        critHigh?: number | null;
        labId?: number | null;
        effFrom?: string;
        effTo?: string | null;
        notes?: string;
      }>;
    }

    const tests: TestSeed[] = [
      // CBC
      {
        cat: 'CBC', code: 'CBC-HGB', name: 'Hemoglobin', unit: 'g/dL', method: 'SLS-Hemoglobin Spectrophotometry',
        minP: 1.5, maxP: 28, tox: 'blood',
        lowNote: 'Below reference range; evaluate clinically for anemia or blood loss.',
        highNote: 'Above reference range; correlate with hydration status and hematology.',
        ranges: [
          { sex: 'M', ageMin: 18, ageMax: 150, low: 13.0, high: 17.0, critLow: 7.0, critHigh: 20.0, notes: 'Illustrative demo range (Adult Male)' },
          { sex: 'F', ageMin: 18, ageMax: 150, low: 12.0, high: 15.0, critLow: 7.0, critHigh: 19.0, notes: 'Illustrative demo range (Adult Female)' },
          { sex: 'ALL', ageMin: 2, ageMax: 17.99, low: 11.5, high: 15.5, critLow: 7.0, critHigh: 18.5, notes: 'Illustrative demo range (Pediatric)' },
        ],
      },
      {
        cat: 'CBC', code: 'CBC-RBC', name: 'RBC Count', unit: 'million/uL', method: 'Impedance Flow Cytometry',
        minP: 0.5, maxP: 12, tox: 'blood',
        ranges: [
          { sex: 'M', ageMin: 18, ageMax: 150, low: 4.5, high: 5.9 },
          { sex: 'F', ageMin: 18, ageMax: 150, low: 4.0, high: 5.2 },
          { sex: 'ALL', ageMin: 0, ageMax: 17.99, low: 4.0, high: 5.3 },
        ],
      },
      {
        cat: 'CBC', code: 'CBC-WBC', name: 'WBC Count', unit: 'cells/uL', method: 'Fluorescence Flow Cytometry',
        minP: 100, maxP: 300000, tox: 'blood',
        lowNote: 'Leukopenia pattern; review differential counts.',
        highNote: 'Leukocytosis pattern; correlate with infection or inflammatory state.',
        ranges: [
          { sex: 'ALL', ageMin: 18, ageMax: 150, low: 4000, high: 11000, critLow: 1500, critHigh: 30000 },
          { sex: 'ALL', ageMin: 0, ageMax: 17.99, low: 4500, high: 13500, critLow: 1500, critHigh: 30000 },
        ],
      },
      {
        cat: 'CBC', code: 'CBC-PLT', name: 'Platelet Count', unit: 'thousand/uL', method: 'Hydrodynamic Focusing',
        minP: 2, maxP: 2500, tox: 'blood',
        lowNote: 'Thrombocytopenia pattern; monitor bleeding risk.',
        highNote: 'Thrombocytosis pattern; correlate clinically.',
        ranges: [{ sex: 'ALL', ageMin: 0, ageMax: 150, low: 150, high: 450, critLow: 50, critHigh: 1000 }],
      },
      {
        cat: 'CBC', code: 'CBC-HCT', name: 'Hematocrit', unit: '%', method: 'Cumulative Pulse Height',
        minP: 5, maxP: 75, tox: null,
        ranges: [
          { sex: 'M', ageMin: 18, ageMax: 150, low: 40, high: 50, critLow: 21, critHigh: 60 },
          { sex: 'F', ageMin: 18, ageMax: 150, low: 36, high: 44, critLow: 21, critHigh: 56 },
          { sex: 'ALL', ageMin: 0, ageMax: 17.99, low: 35, high: 45 },
        ],
      },
      { cat: 'CBC', code: 'CBC-MCV', name: 'MCV', unit: 'fL', method: 'Automated Analyzer', minP: 35, maxP: 160, tox: null, ranges: [{ low: 80, high: 100 }] },
      { cat: 'CBC', code: 'CBC-MCH', name: 'MCH', unit: 'pg', method: 'Calculated', minP: 10, maxP: 60, tox: null, ranges: [{ low: 27, high: 32 }] },
      { cat: 'CBC', code: 'CBC-MCHC', name: 'MCHC', unit: 'g/dL', method: 'Calculated', minP: 15, maxP: 50, tox: null, ranges: [{ low: 32, high: 36 }] },
      { cat: 'CBC', code: 'CBC-NEUT', name: 'Neutrophils', unit: '%', method: 'Flow Cytometry Differential', minP: 0, maxP: 100, tox: 'blood', ranges: [{ low: 40, high: 75 }] },
      { cat: 'CBC', code: 'CBC-LYMPH', name: 'Lymphocytes', unit: '%', method: 'Flow Cytometry Differential', minP: 0, maxP: 100, tox: null, ranges: [{ low: 20, high: 45 }] },
      { cat: 'CBC', code: 'CBC-MONO', name: 'Monocytes', unit: '%', method: 'Flow Cytometry Differential', minP: 0, maxP: 100, tox: null, ranges: [{ low: 2, high: 10 }] },
      { cat: 'CBC', code: 'CBC-EOS', name: 'Eosinophils', unit: '%', method: 'Flow Cytometry Differential', minP: 0, maxP: 100, tox: null, ranges: [{ low: 1, high: 6 }] },
      { cat: 'CBC', code: 'CBC-BASO', name: 'Basophils', unit: '%', method: 'Flow Cytometry Differential', minP: 0, maxP: 100, tox: null, ranges: [{ low: 0, high: 2 }] },

      // LFT
      {
        cat: 'LFT', code: 'LFT-ALT', name: 'ALT / SGPT', unit: 'U/L', method: 'IFCC without Pyridoxal Phosphate',
        minP: 1, maxP: 10000, tox: 'liver',
        highNote: 'Elevated hepatic transaminase; review for hepatocellular injury or medication effects.',
        ranges: [
          { sex: 'M', low: 10, high: 45, critHigh: 500 },
          { sex: 'F', low: 7, high: 35, critHigh: 500 },
        ],
      },
      {
        cat: 'LFT', code: 'LFT-AST', name: 'AST / SGOT', unit: 'U/L', method: 'IFCC Kinetic UV',
        minP: 1, maxP: 10000, tox: 'liver',
        highNote: 'Elevated AST; interpret with ALT and clinical context.',
        ranges: [{ low: 10, high: 40, critHigh: 500 }],
      },
      {
        cat: 'LFT', code: 'LFT-ALP', name: 'ALP', unit: 'U/L', method: 'PNPP Kinetic',
        minP: 5, maxP: 4000, tox: 'liver',
        ranges: [
          { ageMin: 18, ageMax: 150, low: 44, high: 147 },
          { ageMin: 2, ageMax: 17.99, low: 110, high: 350, notes: 'Illustrative pediatric bone-growth ALP range' },
        ],
      },
      {
        cat: 'LFT', code: 'LFT-GGT', name: 'GGT', unit: 'U/L', method: 'Enzymatic Colorimetric',
        minP: 1, maxP: 3000, tox: 'liver',
        ranges: [
          { sex: 'M', low: 10, high: 71 },
          { sex: 'F', low: 6, high: 42 },
        ],
      },
      {
        cat: 'LFT', code: 'LFT-TBIL', name: 'Total Bilirubin', unit: 'mg/dL', method: 'Diazo Jendrassik-Grof',
        minP: 0.05, maxP: 60, tox: 'liver',
        highNote: 'Hyperbilirubinemia; correlate with direct/indirect fractions.',
        ranges: [{ low: 0.2, high: 1.2, critHigh: 12.0 }],
      },
      { cat: 'LFT', code: 'LFT-DBIL', name: 'Direct Bilirubin', unit: 'mg/dL', method: 'Diazo Direct', minP: 0, maxP: 40, tox: 'liver', ranges: [{ low: 0.0, high: 0.3 }] },
      { cat: 'LFT', code: 'LFT-IBIL', name: 'Indirect Bilirubin', unit: 'mg/dL', method: 'Calculated', minP: 0, maxP: 40, tox: null, ranges: [{ low: 0.1, high: 0.9 }] },
      { cat: 'LFT', code: 'LFT-ALB', name: 'Albumin', unit: 'g/dL', method: 'Bromocresol Green', minP: 0.5, maxP: 8.0, tox: 'liver', ranges: [{ low: 3.5, high: 5.2, critLow: 1.8 }] },
      { cat: 'LFT', code: 'LFT-PROT', name: 'Total Protein', unit: 'g/dL', method: 'Biuret', minP: 1.0, maxP: 15.0, tox: null, ranges: [{ low: 6.4, high: 8.3 }] },
      { cat: 'LFT', code: 'LFT-AGR', name: 'A/G Ratio', unit: 'ratio', method: 'Calculated', minP: 0.1, maxP: 5.0, tox: null, ranges: [{ low: 1.1, high: 2.2 }] },

      // KFT
      {
        cat: 'KFT', code: 'KFT-CREAT', name: 'Serum Creatinine', unit: 'mg/dL', method: 'Enzymatic IDMS-Traceable',
        minP: 0.1, maxP: 35, tox: 'kidney',
        highNote: 'Elevated serum creatinine; evaluate eGFR and hydration/renal perfusion.',
        ranges: [
          { sex: 'M', ageMin: 18, ageMax: 150, low: 0.74, high: 1.35, critHigh: 5.0 },
          { sex: 'F', ageMin: 18, ageMax: 150, low: 0.59, high: 1.04, critHigh: 5.0 },
          { sex: 'ALL', ageMin: 0, ageMax: 17.99, low: 0.3, high: 0.8 },
        ],
      },
      { cat: 'KFT', code: 'KFT-UREA', name: 'Blood Urea', unit: 'mg/dL', method: 'Urease-GLDH', minP: 1, maxP: 400, tox: 'kidney', ranges: [{ low: 15, high: 40 }] },
      { cat: 'KFT', code: 'KFT-BUN', name: 'BUN', unit: 'mg/dL', method: 'Calculated', minP: 1, maxP: 200, tox: 'kidney', ranges: [{ low: 7, high: 20, critHigh: 100 }] },
      {
        cat: 'KFT', code: 'KFT-EGFR', name: 'eGFR', unit: 'mL/min/1.73m2', method: 'CKD-EPI 2021',
        minP: 1, maxP: 200, tox: 'kidney',
        lowNote: 'Reduced estimated GFR; correlate with prior baseline and urinalysis.',
        ranges: [
          { ageMin: 18, ageMax: 150, low: 60, high: 140, critLow: 15 },
        ],
      },
      {
        cat: 'KFT', code: 'KFT-UA', name: 'Uric Acid', unit: 'mg/dL', method: 'Uricase Peroxidase',
        minP: 0.2, maxP: 25, tox: null,
        ranges: [
          { sex: 'M', low: 3.5, high: 7.2 },
          { sex: 'F', low: 2.6, high: 6.0 },
        ],
      },
      { cat: 'KFT', code: 'KFT-NA', name: 'Sodium', unit: 'mEq/L', method: 'Ion-Selective Electrode', minP: 90, maxP: 200, tox: 'kidney', ranges: [{ low: 136, high: 145, critLow: 120, critHigh: 160 }] },
      { cat: 'KFT', code: 'KFT-K', name: 'Potassium', unit: 'mEq/L', method: 'Ion-Selective Electrode', minP: 1.0, maxP: 12.0, tox: 'kidney', ranges: [{ low: 3.5, high: 5.1, critLow: 2.8, critHigh: 6.0 }] },
      { cat: 'KFT', code: 'KFT-CL', name: 'Chloride', unit: 'mEq/L', method: 'Ion-Selective Electrode', minP: 50, maxP: 160, tox: null, ranges: [{ low: 98, high: 107 }] },
      { cat: 'KFT', code: 'KFT-CA', name: 'Calcium', unit: 'mg/dL', method: 'Arsenazo III', minP: 2.0, maxP: 20.0, tox: null, ranges: [{ low: 8.6, high: 10.2, critLow: 6.5, critHigh: 13.0 }] },

      // Cardiac
      { cat: 'CARDIAC', code: 'CARD-TROP', name: 'Troponin I', unit: 'ng/mL', method: 'CLIA High-Sensitivity', minP: 0, maxP: 500, tox: 'cardiac', highNote: 'Elevated myocardial troponin; urgent clinical correlation required.', ranges: [{ low: 0, high: 0.04, critHigh: 0.4 }] },
      { cat: 'CARDIAC', code: 'CARD-CKMB', name: 'CK-MB', unit: 'U/L', method: 'Immunoinhibition', minP: 0, maxP: 1000, tox: 'cardiac', ranges: [{ low: 0, high: 25 }] },
      {
        cat: 'CARDIAC', code: 'CARD-BNP', name: 'NT-proBNP', unit: 'pg/mL', method: 'ECLIA',
        minP: 1, maxP: 50000, tox: 'cardiac',
        ranges: [
          { ageMin: 0, ageMax: 74.99, low: 0, high: 125, critHigh: 1800 },
          { ageMin: 75, ageMax: 150, low: 0, high: 450, critHigh: 1800 },
        ],
      },
      { cat: 'CARDIAC', code: 'CARD-LDH', name: 'LDH', unit: 'U/L', method: 'Lactate to Pyruvate UV', minP: 10, maxP: 8000, tox: 'cardiac', ranges: [{ low: 140, high: 280 }] },

      // Lipid
      { cat: 'LIPID', code: 'LIP-TCHOL', name: 'Total Cholesterol', unit: 'mg/dL', method: 'CHOD-PAP', minP: 20, maxP: 1200, tox: null, ranges: [{ low: 100, high: 200 }] },
      {
        cat: 'LIPID', code: 'LIP-HDL', name: 'HDL Cholesterol', unit: 'mg/dL', method: 'Direct Enzymatic',
        minP: 5, maxP: 200, tox: null,
        ranges: [
          { sex: 'M', low: 40, high: 90 },
          { sex: 'F', low: 50, high: 95 },
        ],
      },
      { cat: 'LIPID', code: 'LIP-LDL', name: 'LDL Cholesterol', unit: 'mg/dL', method: 'Direct Enzymatic', minP: 10, maxP: 800, tox: null, ranges: [{ low: 0, high: 100 }] },
      { cat: 'LIPID', code: 'LIP-VLDL', name: 'VLDL Cholesterol', unit: 'mg/dL', method: 'Calculated', minP: 2, maxP: 300, tox: null, ranges: [{ low: 5, high: 30 }] },
      { cat: 'LIPID', code: 'LIP-TRIG', name: 'Triglycerides', unit: 'mg/dL', method: 'GPO-PAP', minP: 10, maxP: 5000, tox: null, ranges: [{ low: 35, high: 150, critHigh: 1000 }] },
      { cat: 'LIPID', code: 'LIP-RATIO', name: 'Total Cholesterol / HDL Ratio', unit: 'ratio', method: 'Calculated', minP: 0.5, maxP: 25, tox: null, ranges: [{ low: 1.5, high: 4.5 }] },

      // Glucose
      { cat: 'GLUCOSE', code: 'GLU-FBG', name: 'Fasting Blood Glucose', unit: 'mg/dL', method: 'Hexokinase', minP: 10, maxP: 1200, tox: null, ranges: [{ low: 70, high: 99, critLow: 45, critHigh: 400 }] },
      { cat: 'GLUCOSE', code: 'GLU-PPBG', name: 'Postprandial Blood Glucose', unit: 'mg/dL', method: 'Hexokinase', minP: 10, maxP: 1200, tox: null, ranges: [{ low: 70, high: 140, critLow: 45, critHigh: 450 }] },
      { cat: 'GLUCOSE', code: 'GLU-HBA1C', name: 'HbA1c', unit: '%', method: 'HPLC NGSP Certified', minP: 2.0, maxP: 22.0, tox: null, ranges: [{ low: 4.0, high: 5.6 }] },
      { cat: 'GLUCOSE', code: 'GLU-EAG', name: 'Estimated Average Glucose', unit: 'mg/dL', method: 'Calculated from HbA1c', minP: 30, maxP: 600, tox: null, ranges: [{ low: 68, high: 117 }] },

      // Inflammatory
      { cat: 'INFLAM', code: 'INF-CRP', name: 'CRP', unit: 'mg/L', method: 'Immunoturbidimetric', minP: 0, maxP: 600, tox: 'other', ranges: [{ low: 0, high: 5.0 }] },
      {
        cat: 'INFLAM', code: 'INF-ESR', name: 'ESR', unit: 'mm/hr', method: 'Westergren Automated',
        minP: 0, maxP: 180, tox: null,
        ranges: [
          { sex: 'M', low: 0, high: 15 },
          { sex: 'F', low: 0, high: 20 },
        ],
      },
      { cat: 'INFLAM', code: 'INF-PCT', name: 'Procalcitonin', unit: 'ng/mL', method: 'ECLIA', minP: 0, maxP: 200, tox: 'other', ranges: [{ low: 0, high: 0.1, critHigh: 2.0 }] },

      // Immune
      { cat: 'IMMUNE', code: 'IMM-IGG', name: 'IgG', unit: 'mg/dL', method: 'Nephelometry', minP: 50, maxP: 6000, tox: null, ranges: [{ low: 700, high: 1600 }] },
      { cat: 'IMMUNE', code: 'IMM-IGA', name: 'IgA', unit: 'mg/dL', method: 'Nephelometry', minP: 5, maxP: 2000, tox: null, ranges: [{ low: 70, high: 400 }] },
      { cat: 'IMMUNE', code: 'IMM-IGM', name: 'IgM', unit: 'mg/dL', method: 'Nephelometry', minP: 5, maxP: 2000, tox: null, ranges: [{ low: 40, high: 230 }] },
      { cat: 'IMMUNE', code: 'IMM-ANA', name: 'ANA Screen Index', unit: 'index', method: 'ELISA', minP: 0, maxP: 20, tox: null, ranges: [{ low: 0, high: 1.0 }] },

      // Toxicity-related / Neurological / Exposure
      { cat: 'TOXICITY', code: 'TOX-LI', name: 'Serum Lithium', unit: 'mEq/L', method: 'Ion-Selective Electrode', minP: 0, maxP: 8.0, tox: 'neurological', ranges: [{ low: 0.6, high: 1.2, critHigh: 1.5 }] },
      { cat: 'TOXICITY', code: 'TOX-PB', name: 'Blood Lead Level', unit: 'ug/dL', method: 'ICP-MS', minP: 0, maxP: 150, tox: 'neurological', ranges: [{ low: 0, high: 3.5, critHigh: 45 }] },
      { cat: 'TOXICITY', code: 'TOX-MG', name: 'Serum Magnesium', unit: 'mg/dL', method: 'Xylidyl Blue', minP: 0.2, maxP: 10, tox: 'neurological', ranges: [{ low: 1.7, high: 2.4, critLow: 1.0, critHigh: 4.9 }] },
      { cat: 'TOXICITY', code: 'TOX-CHE', name: 'Serum Cholinesterase', unit: 'U/L', method: 'Kinetic Colorimetric', minP: 100, maxP: 25000, tox: 'other', ranges: [{ low: 4620, high: 11500, critLow: 2000 }] },
    ];

    const insTest = db.prepare(`
      INSERT INTO diagnostic_tests (
        category_id, test_name, test_code, unit, method, description,
        plausibility_min, plausibility_max, toxicity_category,
        interpretation_low, interpretation_high, interpretation_normal, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const insRange = db.prepare(`
      INSERT INTO reference_ranges (
        test_id, laboratory_id, age_min_years, age_max_years, sex,
        lower_limit, upper_limit, critical_low, critical_high, method,
        effective_from, effective_to, is_demo, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    const testMap = new Map<string, { id: number; unit: string; method: string; catId: number }>();

    for (const t of tests) {
      const catId = catMap.get(t.cat)!;
      const testId = Number(
        insTest.run(
          catId,
          t.name,
          t.code,
          t.unit,
          t.method,
          `${t.name} quantitative diagnostic assay (${t.unit}).`,
          t.minP,
          t.maxP,
          t.tox,
          t.lowNote ?? null,
          t.highNote ?? null,
          'Observed value falls within configured illustrative laboratory reference interval.'
        ).lastInsertRowid
      );
      testMap.set(t.code, { id: testId, unit: t.unit, method: t.method, catId });

      for (const r of t.ranges) {
        insRange.run(
          testId,
          r.labId ?? null,
          r.ageMin ?? 0,
          r.ageMax ?? 150,
          r.sex ?? 'ALL',
          r.low,
          r.high,
          r.critLow ?? null,
          r.critHigh ?? null,
          t.method,
          r.effFrom ?? '2020-01-01',
          r.effTo ?? null,
          r.notes ?? 'Illustrative demo reference interval — validate prior to clinical deployment.'
        );
      }
    }

    // 5. Six Fictional Demo Patients
    const insPat = db.prepare(`
      INSERT INTO patients (user_id, patient_code, full_name, date_of_birth, sex, blood_group, contact, email, address, emergency_contact, status, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1)
    `);

    const p1 = Number(insPat.run(patientUserId, 'PAT-DEMO-001', 'Aarav Sharma', '1984-05-14', 'M', 'O+', '+91-98100-00004', 'patient@dhms.demo', '42 Vasant Vihar, New Delhi', 'Neha Sharma (+91-98100-11220)').lastInsertRowid);
    const p2 = Number(insPat.run(null, 'PAT-DEMO-002', 'Priya Nair', '1991-09-22', 'F', 'A+', '+91-98201-44510', 'priya.nair@example.demo', '18 Indiranagar, Bengaluru', 'Rajesh Nair (+91-98201-44511)').lastInsertRowid);
    const p3 = Number(insPat.run(null, 'PAT-DEMO-003', 'Vikram Mehta', '1962-11-03', 'M', 'B+', '+91-98330-77120', 'vikram.mehta@example.demo', '75B Marine Drive, Mumbai', 'Kavita Mehta (+91-98330-77121)').lastInsertRowid);
    const p4 = Number(insPat.run(null, 'PAT-DEMO-004', 'Ananya Iyer', '1978-02-18', 'F', 'AB+', '+91-98400-33219', 'ananya.iyer@example.demo', '11 Adyar, Chennai', 'Suresh Iyer (+91-98400-33220)').lastInsertRowid);
    const p5 = Number(insPat.run(null, 'PAT-DEMO-005', 'Kabir Verma', '2016-07-10', 'M', 'O-', '+91-98111-88901', 'verma.family@example.demo', '9 Sector 14, Gurugram', 'Ritu Verma (+91-98111-88902)').lastInsertRowid);
    const p6 = Number(insPat.run(null, 'PAT-DEMO-006', 'Sunita Kulkarni', '1972-04-28', 'F', 'B-', '+91-98220-55612', 'sunita.k@example.demo', '24 Kothrud, Pune', 'Anil Kulkarni (+91-98220-55613)').lastInsertRowid);

    // Doctor assignments (Patients 1-5 to doctor@dhms.demo; Patient 6 to doctor2@dhms.demo for strict RBAC verification)
    const insAssign = db.prepare(`
      INSERT INTO doctor_patient_assignments (doctor_id, patient_id, access_status, notes)
      VALUES (?, ?, 'active', ?)
    `);
    insAssign.run(doctorId, p1, 'Primary longitudinal diagnostic review');
    insAssign.run(doctorId, p2, 'Hematology follow-up');
    insAssign.run(doctorId, p3, 'Renal and cardiac biomarker surveillance');
    insAssign.run(doctorId, p4, 'Metabolic and glycemic monitoring');
    insAssign.run(doctorId, p5, 'Pediatric annual wellness panel');
    insAssign.run(doctor2Id, p6, 'Assigned exclusively to Dr. Siddharth Rao');

    // 6. Medical History entries
    const insHist = db.prepare(`
      INSERT INTO medical_history (patient_id, entry_type, title, condition, medications, allergies, notes, recorded_by, recorded_at, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insHist.run(p1, 'condition', 'Dyslipidemia & Mild Hepatic Steatosis', 'Borderline hyperlipidemia', 'Atorvastatin 10 mg OD', 'No known drug allergies', 'DEMO DATA — Periodic LFT and Lipid monitoring advised every 3 months.', doctorId, '2026-06-15');
    insHist.run(p1, 'allergy', 'Sulfa Sensitivity', null, null, 'Sulfamethoxazole (mild rash)', 'DEMO DATA — Avoid sulfonamide antimicrobials.', doctorId, '2026-06-15');
    insHist.run(p2, 'condition', 'Microcytic Anemia Evaluation', 'Iron-deficiency pattern', 'Ferrous ascorbate 100 mg OD', 'Penicillin (hives)', 'DEMO DATA — Follow-up CBC scheduled.', doctorId, '2026-08-10');
    insHist.run(p3, 'condition', 'Chronic Kidney Disease Stage 3b & Hypertension', 'Hypertensive nephropathy', 'Telmisartan 40 mg OD, Furosemide 20 mg', 'Iodinated contrast sensitivity', 'DEMO DATA — Close monitoring of Serum Potassium, Creatinine, and eGFR.', doctorId, '2026-09-01');
    insHist.run(p4, 'condition', 'Type 2 Diabetes Mellitus', 'Non-insulin dependent diabetes', 'Metformin 500 mg BD', 'None reported', 'DEMO DATA — Quarterly HbA1c and lipid surveillance.', doctorId, '2026-07-20');
    insHist.run(p5, 'visit', 'Annual Pediatric Screening', 'Healthy developmental milestone', 'None', 'None', 'DEMO DATA — Age-appropriate reference intervals applied.', doctorId, '2026-10-05');

    // Helper to seed orders, results, and reports cleanly via reference engine
    const patientMeta = new Map<number, { dob: string; sex: Sex }>([
      [p1, { dob: '1984-05-14', sex: 'M' }],
      [p2, { dob: '1991-09-22', sex: 'F' }],
      [p3, { dob: '1962-11-03', sex: 'M' }],
      [p4, { dob: '1978-02-18', sex: 'F' }],
      [p5, { dob: '2016-07-10', sex: 'M' }],
      [p6, { dob: '1972-04-28', sex: 'F' }],
    ]);

    let orderSeq = 1;
    let reportSeq = 1;

    function seedPanel(params: {
      patientId: number;
      labId: number;
      catCode: string;
      date: string;
      items: Array<{
        code: string;
        value: number;
        verification?: VerificationStatus;
        source?: ResultSource;
      }>;
    }) {
      const catId = catMap.get(params.catCode)!;
      const orderCode = `ORD-DEMO-${String(orderSeq++).padStart(4, '0')}`;
      const allVerified = params.items.every((i) => (i.verification ?? 'verified') === 'verified');
      const someVerified = params.items.some((i) => (i.verification ?? 'verified') === 'verified');
      const orderStatus = allVerified ? 'completed' : 'processing';

      const orderId = Number(
        db
          .prepare(
            `INSERT INTO test_orders (order_code, patient_id, laboratory_id, category_id, order_date, status, ordered_by, is_demo)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
          )
          .run(orderCode, params.patientId, params.labId, catId, params.date, orderStatus, labProId)
          .lastInsertRowid
      );

      const pInfo = patientMeta.get(params.patientId)!;
      const createdResultIds: number[] = [];

      for (const item of params.items) {
        const test = testMap.get(item.code)!;
        const verStatus: VerificationStatus = item.verification ?? 'verified';
        const src: ResultSource = item.source ?? 'laboratory_entered';
        const range = selectApplicableReferenceRange(db, {
          testId: test.id,
          laboratoryId: params.labId,
          method: test.method,
          patientSex: pInfo.sex,
          patientDob: pInfo.dob,
          collectionDate: params.date,
        });
        const resStatus = classifyMeasuredValue(item.value, range, verStatus);

        const rId = Number(
          db
            .prepare(
              `INSERT INTO test_results (
                order_id, patient_id, test_id, measured_value, unit, reference_range_id,
                result_status, verification_status, source, entered_by, verified_by,
                collection_date, version, is_current, is_demo, verified_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?)`
            )
            .run(
              orderId,
              params.patientId,
              test.id,
              item.value,
              test.unit,
              range?.id ?? null,
              resStatus,
              verStatus,
              src,
              src === 'patient_entered' ? patientUserId : labProId,
              verStatus === 'verified' ? labProId : null,
              params.date,
              verStatus === 'verified' ? `${params.date}T14:30:00Z` : null
            ).lastInsertRowid
        );
        createdResultIds.push(rId);
      }

      const rptCode = `RPT-DEMO-${String(reportSeq++).padStart(4, '0')}`;
      const rptVerStatus = allVerified ? 'verified' : someVerified ? 'partial' : 'pending';
      const catName =
        (db.prepare('SELECT name FROM diagnostic_categories WHERE id = ?').get(catId) as { name: string }).name;
      const hash = crypto
        .createHash('sha256')
        .update(`${rptCode}:${params.patientId}:${params.date}`)
        .digest('hex')
        .slice(0, 16)
        .toUpperCase();

      db.prepare(
        `INSERT INTO reports (
          report_code, patient_id, order_id, laboratory_id, category_id,
          report_title, report_type, collection_date, generated_at, generated_by,
          verified_by, verified_at, verification_status, authenticity_hash, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, 'panel', ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        rptCode,
        params.patientId,
        orderId,
        params.labId,
        catId,
        `${catName} Diagnostic Report`,
        params.date,
        `${params.date}T15:00:00Z`,
        labProId,
        rptVerStatus === 'verified' ? labProId : null,
        rptVerStatus === 'verified' ? `${params.date}T15:00:00Z` : null,
        rptVerStatus,
        hash
      );

      return createdResultIds;
    }

    // Patient 1 (Aarav Sharma): 3 historical timepoints showing trends & repeated ALT elevation + 1 patient-submitted unverified glucose
    seedPanel({
      patientId: p1, labId: lab1, catCode: 'CBC', date: '2026-06-15',
      items: [
        { code: 'CBC-HGB', value: 14.4 },
        { code: 'CBC-RBC', value: 4.9 },
        { code: 'CBC-WBC', value: 6800 },
        { code: 'CBC-PLT', value: 245 },
        { code: 'CBC-HCT', value: 43.2 },
        { code: 'CBC-MCV', value: 88.2 },
      ],
    });
    seedPanel({
      patientId: p1, labId: lab1, catCode: 'LFT', date: '2026-06-15',
      items: [
        { code: 'LFT-ALT', value: 54 }, // Above range
        { code: 'LFT-AST', value: 36 },
        { code: 'LFT-ALP', value: 98 },
        { code: 'LFT-GGT', value: 64 },
        { code: 'LFT-TBIL', value: 0.9 },
        { code: 'LFT-ALB', value: 4.3 },
      ],
    });
    seedPanel({
      patientId: p1, labId: lab1, catCode: 'LFT', date: '2026-09-12',
      items: [
        { code: 'LFT-ALT', value: 68 }, // Repeated abnormality
        { code: 'LFT-AST', value: 44 }, // Above range
        { code: 'LFT-ALP', value: 112 },
        { code: 'LFT-GGT', value: 78 }, // Above range
        { code: 'LFT-TBIL', value: 1.1 },
        { code: 'LFT-ALB', value: 4.2 },
      ],
    });
    const p1LftLatest = seedPanel({
      patientId: p1, labId: lab1, catCode: 'LFT', date: '2026-11-28',
      items: [
        { code: 'LFT-ALT', value: 74 }, // Repeated abnormality
        { code: 'LFT-AST', value: 46 }, // Above range
        { code: 'LFT-ALP', value: 118 },
        { code: 'LFT-GGT', value: 82 }, // Above range
        { code: 'LFT-TBIL', value: 1.3 }, // Above range
        { code: 'LFT-ALB', value: 4.1 },
      ],
    });
    seedPanel({
      patientId: p1, labId: lab1, catCode: 'CBC', date: '2026-11-28',
      items: [
        { code: 'CBC-HGB', value: 14.6 },
        { code: 'CBC-RBC', value: 5.0 },
        { code: 'CBC-WBC', value: 7100 },
        { code: 'CBC-PLT', value: 238 },
        { code: 'CBC-HCT', value: 44.0 },
        { code: 'CBC-MCV', value: 88.0 },
        { code: 'CBC-NEUT', value: 58 },
        { code: 'CBC-LYMPH', value: 32 },
      ],
    });
    seedPanel({
      patientId: p1, labId: lab1, catCode: 'KFT', date: '2026-11-28',
      items: [
        { code: 'KFT-CREAT', value: 1.02 },
        { code: 'KFT-UREA', value: 26 },
        { code: 'KFT-BUN', value: 12.1 },
        { code: 'KFT-EGFR', value: 89 },
        { code: 'KFT-NA', value: 140 },
        { code: 'KFT-K', value: 4.3 },
      ],
    });
    seedPanel({
      patientId: p1, labId: lab1, catCode: 'LIPID', date: '2026-11-28',
      items: [
        { code: 'LIP-TCHOL', value: 214 }, // Above range
        { code: 'LIP-HDL', value: 44 },
        { code: 'LIP-LDL', value: 138 }, // Above range
        { code: 'LIP-TRIG', value: 162 }, // Above range
        { code: 'LIP-RATIO', value: 4.86 }, // Above range
      ],
    });
    // Unverified patient-submitted reading for Patient 1
    seedPanel({
      patientId: p1, labId: lab1, catCode: 'GLUCOSE', date: '2026-12-05',
      items: [
        { code: 'GLU-FBG', value: 108, verification: 'unverified', source: 'patient_entered' },
      ],
    });

    // Patient 2 (Priya Nair) — Below-range Hemoglobin
    seedPanel({
      patientId: p2, labId: lab1, catCode: 'CBC', date: '2026-08-10',
      items: [
        { code: 'CBC-HGB', value: 9.8 }, // Below range
        { code: 'CBC-RBC', value: 3.8 }, // Below range
        { code: 'CBC-WBC', value: 6100 },
        { code: 'CBC-PLT', value: 290 },
        { code: 'CBC-MCV', value: 74 }, // Below range
      ],
    });
    seedPanel({
      patientId: p2, labId: lab1, catCode: 'CBC', date: '2026-11-18',
      items: [
        { code: 'CBC-HGB', value: 10.6 }, // Still below range
        { code: 'CBC-RBC', value: 4.1 },
        { code: 'CBC-WBC', value: 6400 },
        { code: 'CBC-PLT', value: 275 },
        { code: 'CBC-MCV', value: 77 }, // Below range
      ],
    });

    // Patient 3 (Vikram Mehta) — Kidney & Cardiac toxicity alerts including Critical Potassium
    seedPanel({
      patientId: p3, labId: lab1, catCode: 'KFT', date: '2026-09-01',
      items: [
        { code: 'KFT-CREAT', value: 1.85 },
        { code: 'KFT-UREA', value: 52 },
        { code: 'KFT-BUN', value: 24.3 },
        { code: 'KFT-EGFR', value: 39 },
        { code: 'KFT-NA', value: 137 },
        { code: 'KFT-K', value: 5.3 },
      ],
    });
    const p3KftLatest = seedPanel({
      patientId: p3, labId: lab1, catCode: 'KFT', date: '2026-12-01',
      items: [
        { code: 'KFT-CREAT', value: 2.38 }, // Above range + rapid rise
        { code: 'KFT-UREA', value: 68 },
        { code: 'KFT-BUN', value: 31.8 },
        { code: 'KFT-EGFR', value: 29 }, // Below range
        { code: 'KFT-NA', value: 135 }, // Below range
        { code: 'KFT-K', value: 6.2 }, // CRITICAL HIGH
      ],
    });
    const p3Cardiac = seedPanel({
      patientId: p3, labId: lab1, catCode: 'CARDIAC', date: '2026-12-01',
      items: [
        { code: 'CARD-TROP', value: 0.08 }, // Above range
        { code: 'CARD-CKMB', value: 29 }, // Above range
        { code: 'CARD-BNP', value: 640 }, // Above range
        { code: 'CARD-LDH', value: 265 },
      ],
    });

    // Patient 4 (Ananya Iyer) — Glucose & Inflammatory
    seedPanel({
      patientId: p4, labId: lab1, catCode: 'GLUCOSE', date: '2026-11-22',
      items: [
        { code: 'GLU-FBG', value: 158 },
        { code: 'GLU-PPBG', value: 226 },
        { code: 'GLU-HBA1C', value: 7.9 },
        { code: 'GLU-EAG', value: 180 },
      ],
    });
    seedPanel({
      patientId: p4, labId: lab1, catCode: 'INFLAM', date: '2026-11-22',
      items: [
        { code: 'INF-CRP', value: 11.4 },
        { code: 'INF-ESR', value: 28 },
      ],
    });

    // Patient 5 (Kabir Verma, pediatric)
    seedPanel({
      patientId: p5, labId: lab1, catCode: 'CBC', date: '2026-10-05',
      items: [
        { code: 'CBC-HGB', value: 12.8 },
        { code: 'CBC-WBC', value: 7800 },
        { code: 'CBC-PLT', value: 310 },
      ],
    });
    seedPanel({
      patientId: p5, labId: lab1, catCode: 'LFT', date: '2026-10-05',
      items: [
        { code: 'LFT-ALT', value: 22 },
        { code: 'LFT-ALP', value: 225 }, // Normal under pediatric age range 110-350!
      ],
    });

    // Patient 6 (Sunita Kulkarni — Lab 2, Dr. Siddharth Rao)
    seedPanel({
      patientId: p6, labId: lab2, catCode: 'CBC', date: '2026-11-10',
      items: [
        { code: 'CBC-HGB', value: 13.1 },
        { code: 'CBC-WBC', value: 6200 },
      ],
    });

    // 7. Toxicity Assessments
    const insTox = db.prepare(`
      INSERT INTO toxicity_assessments (patient_id, category, assessment_date, related_result_ids, review_status, clinical_notes, reviewed_by, reviewed_at, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insTox.run(
      p1,
      'liver',
      '2026-11-28',
      JSON.stringify(p1LftLatest),
      'monitoring',
      'DEMO DATA — Progressive mild ALT/AST/GGT elevation across 3 consecutive panels. Correlate with lipid therapy and repeat LFT in 6 weeks.',
      doctorId,
      '2026-11-29T10:15:00Z'
    );
    insTox.run(
      p3,
      'kidney',
      '2026-12-01',
      JSON.stringify(p3KftLatest),
      'escalated',
      'DEMO DATA — Verified Serum Potassium 6.2 mEq/L (critical high) and rising Creatinine. Immediate clinical evaluation initiated.',
      doctorId,
      '2026-12-01T16:00:00Z'
    );
    insTox.run(
      p3,
      'cardiac',
      '2026-12-01',
      JSON.stringify(p3Cardiac),
      'pending_review',
      'DEMO DATA — Mildly elevated Troponin I and NT-proBNP awaiting clinical correlation.',
      null,
      null
    );

    // 8. Initial Notifications
    db.prepare(`
      INSERT INTO notifications (user_id, title, message, severity, entity_type, entity_id)
      VALUES
        (?, 'Critical Laboratory Value', 'DEMO DATA — Vikram Mehta: Potassium = 6.2 mEq/L (Verified Critical High).', 'critical', 'patient', ?),
        (?, 'Pending Verification', 'DEMO DATA — Aarav Sharma submitted Fasting Blood Glucose (108 mg/dL) awaiting lab verification.', 'info', 'patient', ?),
        (?, 'System Seeded', 'Demo laboratory catalogue, 6 fictional patients, and illustrative reference intervals initialized.', 'info', 'system', ?)
    `).run(doctorId, p3, labProId, p1, adminId, 1);
  });
}
