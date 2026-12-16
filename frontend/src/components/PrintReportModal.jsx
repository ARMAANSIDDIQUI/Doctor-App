import React, { useEffect, useState } from 'react';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { useModal } from '../context/ModalContext';
import { formatDateDDMMYYYY } from '@/lib/dateUtils';
import api from '@/common/axios';
import {
  extractDoctorId,
  isNoneReference,
  resolveDoctorFromOrder,
  getDoctorDisplayName,
  formatDoctorForPdf,
} from '@/lib/doctorUtils';

const PrintReportModal = ({ isOpen, onClose, orderDetails, doctorDetails }) => {
  const { showAlert } = useModal();
  const [loading, setLoading] = useState(false);
  const [resolvedDoctor, setResolvedDoctor] = useState(null);
  const [loadingDoctor, setLoadingDoctor] = useState(false);

  const rawDoctorId = extractDoctorId(orderDetails?.referredBy);
  const initialResolved = resolveDoctorFromOrder(
    orderDetails,
    [],
    doctorDetails && typeof doctorDetails === 'object' ? doctorDetails : null
  );

  useEffect(() => {
    if (!isOpen || !orderDetails) {
      setResolvedDoctor(null);
      return;
    }

    if (initialResolved) {
      setResolvedDoctor(initialResolved);
      return;
    }

    if (!rawDoctorId || isNoneReference(rawDoctorId)) {
      setResolvedDoctor({ _id: 'none', name: 'None', isNone: true });
      return;
    }

    let cancelled = false;
    setLoadingDoctor(true);
    api
      .get(`/doctor/${rawDoctorId}`)
      .then((res) => {
        if (cancelled) return;
        if (res.data?.doctor === 'none' || !res.data?.doctor) {
          setResolvedDoctor({ _id: 'none', name: 'None', isNone: true });
        } else {
          setResolvedDoctor(res.data.doctor);
        }
      })
      .catch((err) => {
        console.error('Error resolving doctor for print modal:', err);
      })
      .finally(() => {
        if (!cancelled) setLoadingDoctor(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, orderDetails, doctorDetails, rawDoctorId]);

  if (!isOpen || !orderDetails) return null;

  const finalAmount = orderDetails.fees - (orderDetails.discount || 0);
  const effectiveDoctor = resolvedDoctor || initialResolved;

  const generatePdf = async () => {
    setLoading(true);
    try {
      let finalDoctor = effectiveDoctor;
      if (!finalDoctor && rawDoctorId && !isNoneReference(rawDoctorId)) {
        try {
          const docRes = await api.get(`/doctor/${rawDoctorId}`);
          if (docRes.data?.doctor && docRes.data.doctor !== 'none') {
            finalDoctor = docRes.data.doctor;
          }
        } catch (err) {
          console.error('Fallback doctor fetch failed before PDF generation:', err);
        }
      }

      const existingPdfBytes = await fetch('/final.pdf').then(res => res.arrayBuffer());
      const pdfDoc = await PDFDocument.load(existingPdfBytes);
      const [firstPage] = pdfDoc.getPages();
      firstPage.setSize(595, 414);

      const color = rgb(0, 0, 0);
      const boldColor = rgb(0, 0, 0.8);
      const lineHeight = 18;
      const colSpacing = 280;
      const fontSizeText = 11;
      const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

      let yPosition = 414 - 90;
      const startX = 15;
      const secondColX = 595 / 2;

      const fields = [
        { label: 'Date', value: formatDateDDMMYYYY(orderDetails.createdAt) },
        { label: 'S.No', value: orderDetails.serialNo },
        { label: 'Name', value: orderDetails.name, isHighlighted: true },
        { label: 'Age', value: orderDetails.age },
        { label: 'Gender', value: orderDetails.gender },
        { label: 'Address', value: orderDetails.address },
        { label: 'Phone No', value: orderDetails.phoneNo },
        { label: 'Category', value: orderDetails.category },
        { label: 'SubCategory', value: orderDetails.subcategory, isHighlighted: true },
        { label: 'Referred By', value: formatDoctorForPdf(finalDoctor) },
        { label: 'Fees', value: orderDetails.fees },
        orderDetails.discount > 0 && { label: 'Discount', value: orderDetails.discount },
        { label: 'Final Payment', value: finalAmount, isHighlighted: true },
        { label: 'Payment Mode', value: orderDetails.paymentMode },
      ].filter(Boolean);

      const wrapText = (text, maxWidth, font, fontSize) => {
        const words = text.split(' ');
        let lines = [];
        let currentLine = '';

        words.forEach((word) => {
          const testLine = currentLine ? currentLine + ' ' + word : word;
          const width = font.widthOfTextAtSize(testLine, fontSize);
          if (width <= maxWidth) {
            currentLine = testLine;
          } else {
            if (currentLine) lines.push(currentLine);
            currentLine = word;
          }
        });
        if (currentLine) lines.push(currentLine);
        return lines;
      };

      const drawDataInColumn = (x, y, fields) => {
        fields.forEach((field) => {
          const isHighlighted = field.isHighlighted || false;
          const fieldFont = isHighlighted ? boldFont : regularFont;
          const fieldColor = isHighlighted ? boldColor : color;
          const sanitizedValue = String(field.value ?? '').replace(/\n/g, ' ');

          const lines = wrapText(`${field.label}: ${sanitizedValue}`, colSpacing - 10, fieldFont, fontSizeText);
          lines.forEach((line, i) => {
            firstPage.drawText(line, {
              x,
              y: y - i * lineHeight,
              size: fontSizeText,
              font: fieldFont,
              color: fieldColor,
            });
          });

          y -= lines.length * lineHeight + 4;
        });
      };

      drawDataInColumn(startX, yPosition, fields);
      drawDataInColumn(secondColX, yPosition, fields);

      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);

      const link = document.createElement('a');
      link.href = url;
      link.download = `${orderDetails.name.replace(/\s+/g, '_')}_${orderDetails.serialNo}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      const pdfWindow = window.open(url, '_blank');
      if (pdfWindow) {
        pdfWindow.onload = () => pdfWindow.print();
      }

      setTimeout(() => onClose(), 500);
    } catch (err) {
      console.error('PDF error:', err);
      showAlert({
        title: 'Error Generating PDF',
        message: 'There was an issue generating your PDF report. Please try again.',
        type: 'danger'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-30 flex items-center justify-center z-50">
      <div className="bg-white p-6 rounded-xl max-w-lg w-full shadow-lg relative">
        <button
          onClick={onClose}
          className="absolute top-2 right-3 text-gray-500 hover:text-red-600 text-xl font-bold"
        >
          ×
        </button>
        <h2 className="text-xl font-semibold text-center mb-2">Generate & Print Report</h2>
        <div className="text-sm text-gray-600 text-center mb-4 space-y-1">
          <p><strong className="text-gray-800">Patient:</strong> {orderDetails.name} ({orderDetails.serialNo})</p>
          <p>
            <strong className="text-gray-800">Referred By:</strong>{' '}
            {loadingDoctor ? 'Loading...' : getDoctorDisplayName(effectiveDoctor)}
          </p>
        </div>
        <div className="flex flex-col items-center">
          <button
            onClick={generatePdf}
            disabled={loading || loadingDoctor}
            className="bg-green-600 text-white py-2 px-6 rounded-lg text-lg hover:bg-green-700 disabled:opacity-60"
          >
            {loading ? 'Generating...' : loadingDoctor ? 'Loading Doctor...' : 'Generate PDF'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PrintReportModal;
