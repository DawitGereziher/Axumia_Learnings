import PDFDocument from 'pdfkit';

export interface CertificatePdfData {
  issuerName: string;
  studentName: string;
  courseTitle: string;
  courseVersion: number | null;
  instructorName: string;
  certificateNumber: string;
  dateStr: string;
  verifyUrl: string;
  revoked: boolean;
}

/** A4 landscape certificate. Built on request from the frozen certificate fields. */
export function buildCertificatePdf(data: CertificatePdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      layout: 'landscape',
      size: 'A4',
      margin: 0,
      info: {
        Title: `Certificate ${data.certificateNumber}`,
        Author: data.issuerName,
        Subject: data.courseTitle,
      },
    });
    const buffers: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => buffers.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);

    const width = doc.page.width;
    const height = doc.page.height;
    const center = { align: 'center' as const };

    doc.rect(0, 0, width, height).fill('#080a0f');
    doc
      .rect(20, 20, width - 40, height - 40)
      .lineWidth(3)
      .stroke('#d4af37');
    doc
      .rect(28, 28, width - 56, height - 56)
      .lineWidth(1)
      .stroke('#6b5a1e');

    doc
      .fillColor('#d4af37')
      .fontSize(14)
      .text(data.issuerName.toUpperCase(), 0, 75, {
        ...center,
        characterSpacing: 3,
      });
    doc
      .fillColor('#f8fafc')
      .fontSize(28)
      .text('CERTIFICATE OF COMPLETION', 0, 105, {
        ...center,
        characterSpacing: 2,
      });
    doc
      .fillColor('#94a3b8')
      .fontSize(13)
      .text('This is to certify that', 0, 160, center);
    doc
      .fillColor('#818cf8')
      .fontSize(32)
      .text(data.studentName, 0, 195, center);
    doc
      .fillColor('#94a3b8')
      .fontSize(13)
      .text('has successfully completed the online course', 0, 250, center);
    doc
      .fillColor('#f8fafc')
      .fontSize(22)
      .text(data.courseTitle, 40, 285, {
        ...center,
        width: width - 80,
      });
    if (data.courseVersion) {
      doc
        .fillColor('#64748b')
        .fontSize(10)
        .text(`Course version ${data.courseVersion}`, 0, 318, center);
    }

    const y = 370;
    doc.fillColor('#94a3b8').fontSize(11).text('Date issued', 100, y);
    doc
      .fillColor('#f8fafc')
      .fontSize(12)
      .text(data.dateStr, 100, y + 18);

    doc
      .fillColor('#94a3b8')
      .fontSize(11)
      .text('Certificate number', width / 2 - 110, y, {
        align: 'center',
        width: 220,
      });
    doc
      .fillColor('#d4af37')
      .fontSize(12)
      .text(data.certificateNumber, width / 2 - 130, y + 18, {
        align: 'center',
        width: 260,
      });

    doc
      .fillColor('#94a3b8')
      .fontSize(11)
      .text('Instructor', width - 270, y, {
        align: 'right',
        width: 170,
      });
    doc
      .fillColor('#f8fafc')
      .fontSize(12)
      .text(data.instructorName, width - 270, y + 18, {
        align: 'right',
        width: 170,
      });

    doc
      .fillColor('#94a3b8')
      .fontSize(10)
      .text(`Check this certificate at ${data.verifyUrl}`, 40, height - 70, {
        ...center,
        width: width - 80,
        link: data.verifyUrl,
      });

    if (data.revoked) {
      doc
        .save()
        .rotate(-20, { origin: [width / 2, height / 2] })
        .fillColor('#ef4444')
        .opacity(0.55)
        .fontSize(72)
        .text('REVOKED', 0, height / 2 - 40, center)
        .restore();
    }
    doc.end();
  });
}
