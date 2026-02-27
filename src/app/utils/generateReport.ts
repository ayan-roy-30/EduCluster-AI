import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

// ── Types (mirrored from TeacherDashboard) ────────────────────────

type ClassInfo = {
  className: string;
  totalStudents: number;
  subject: string;
  term: string;
};

type Cluster = {
  name: string;
  count: number;
  avgScore: number;
  color: string;
  description: string;
};

type SubjectClusterDistribution = {
  subject: string;
  highPerf: number;
  steady: number;
  developing: number;
  needs: number;
};

type AtRiskStudent = {
  name: string;
  id: string;
  avgScore: number;
  subjects: string[];
  lastActive: string;
};

type AiInsight = {
  type: string;
  message: string;
  action: string;
  priority: "High" | "Medium" | "Low";
};

type TeacherAnalysis = {
  classInfo: ClassInfo;
  clusters: Cluster[];
  subjectPerformance: SubjectClusterDistribution[];
  atRiskStudents: AtRiskStudent[];
  aiInsights: AiInsight[];
  generatedAt: string;
};

// ── Helper colours ────────────────────────────────────────────────

function hexToRgb(hex: string): [number, number, number] {
  hex = hex.replace("#", "");
  return [
    parseInt(hex.substring(0, 2), 16),
    parseInt(hex.substring(2, 4), 16),
    parseInt(hex.substring(4, 6), 16),
  ];
}

const BRAND_PRIMARY: [number, number, number] = [59, 130, 246]; // blue-500
const BRAND_PURPLE: [number, number, number] = [139, 92, 246];  // violet-500
const GRAY_700: [number, number, number] = [51, 65, 85];
const GRAY_500: [number, number, number] = [100, 116, 139];
const WHITE: [number, number, number] = [255, 255, 255];

// ── Main export ───────────────────────────────────────────────────

export function generateReportPDF(analysis: TeacherAnalysis, teacherName: string) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 16;
  let y = 0;

  // ── Gradient-style header band ───────────────────────────────────
  doc.setFillColor(...BRAND_PRIMARY);
  doc.rect(0, 0, pageW, 48, "F");
  // Overlay gradient effect
  doc.setFillColor(...BRAND_PURPLE);
  doc.rect(pageW * 0.5, 0, pageW * 0.5, 48, "F");

  // White logo circle
  doc.setFillColor(...WHITE);
  doc.circle(margin + 10, 24, 8, "F");
  doc.setTextColor(...BRAND_PRIMARY);
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("E", margin + 7.3, 27.5);

  // Title
  doc.setTextColor(...WHITE);
  doc.setFontSize(22);
  doc.setFont("helvetica", "bold");
  doc.text("Student Performance Report", margin + 22, 21);

  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("EduCluster AI — AI-Powered Learning Analytics", margin + 22, 29);

  // Right side: date
  const dateStr = analysis.generatedAt
    ? new Date(analysis.generatedAt).toLocaleDateString("en-IN", { dateStyle: "long" })
    : new Date().toLocaleDateString("en-IN", { dateStyle: "long" });
  doc.setFontSize(9);
  doc.text(dateStr, pageW - margin, 29, { align: "right" });

  y = 56;

  // ── Class information bar ────────────────────────────────────────
  doc.setFillColor(241, 245, 249); // slate-100
  doc.roundedRect(margin, y, pageW - margin * 2, 20, 3, 3, "F");

  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...GRAY_700);

  const info = analysis.classInfo;
  const infoItems = [
    `Class: ${info.className || "—"}`,
    `Students: ${info.totalStudents ?? "—"}`,
    `Subject: ${info.subject || "All Subjects"}`,
    `Term: ${info.term || "Current"}`,
    `Teacher: ${teacherName}`,
  ];

  const colW = (pageW - margin * 2) / infoItems.length;
  infoItems.forEach((txt, i) => {
    doc.text(txt, margin + colW * i + 4, y + 12);
  });

  y += 28;

  // ── Section: Cluster Summary ─────────────────────────────────────
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...BRAND_PRIMARY);
  doc.text("Cluster Summary", margin, y);
  y += 2;

  // Colored underline
  doc.setDrawColor(...BRAND_PRIMARY);
  doc.setLineWidth(0.8);
  doc.line(margin, y, margin + 50, y);
  y += 6;

  // Cluster cards as a styled table
  const clusterRows = analysis.clusters.map((c) => [
    c.name,
    String(c.count),
    `${c.avgScore}%`,
    c.description,
  ]);

  autoTable(doc, {
    startY: y,
    head: [["Cluster", "Students", "Avg Score", "Description"]],
    body: clusterRows,
    margin: { left: margin, right: margin },
    theme: "grid",
    headStyles: {
      fillColor: BRAND_PRIMARY,
      textColor: WHITE,
      fontStyle: "bold",
      fontSize: 10,
    },
    bodyStyles: {
      fontSize: 9,
      textColor: GRAY_700,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    didParseCell: (data) => {
      // Color the cluster name cell with its cluster color
      if (data.section === "body" && data.column.index === 0) {
        const cluster = analysis.clusters[data.row.index];
        if (cluster) {
          data.cell.styles.textColor = hexToRgb(cluster.color) as [number, number, number];
          data.cell.styles.fontStyle = "bold";
        }
      }
    },
  });

  y = (doc as any).lastAutoTable.finalY + 10;

  // ── Section: Subject-wise Performance ────────────────────────────
  if (analysis.subjectPerformance.length > 0) {
    // Check if we need a new page
    if (y > pageH - 80) {
      doc.addPage();
      y = 20;
    }

    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...BRAND_PRIMARY);
    doc.text("Subject-wise Cluster Distribution", margin, y);
    y += 2;
    doc.setDrawColor(...BRAND_PRIMARY);
    doc.setLineWidth(0.8);
    doc.line(margin, y, margin + 70, y);
    y += 6;

    const subjRows = analysis.subjectPerformance.map((s) => [
      s.subject,
      String(s.highPerf),
      String(s.steady),
      String(s.developing),
      String(s.needs),
      String(s.highPerf + s.steady + s.developing + s.needs),
    ]);

    autoTable(doc, {
      startY: y,
      head: [["Subject", "High Perf", "Steady", "Developing", "Needs Support", "Total"]],
      body: subjRows,
      margin: { left: margin, right: margin },
      theme: "grid",
      headStyles: {
        fillColor: [99, 102, 241] as [number, number, number], // indigo-500
        textColor: WHITE,
        fontStyle: "bold",
        fontSize: 9,
      },
      bodyStyles: {
        fontSize: 9,
        textColor: GRAY_700,
        halign: "center",
      },
      columnStyles: {
        0: { halign: "left", fontStyle: "bold" },
        1: { textColor: [16, 185, 129] as [number, number, number] }, // emerald
        2: { textColor: [59, 130, 246] as [number, number, number] }, // blue
        3: { textColor: [245, 158, 11] as [number, number, number] }, // amber
        4: { textColor: [239, 68, 68] as [number, number, number] },  // red
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
    });

    y = (doc as any).lastAutoTable.finalY + 10;
  }

  // ── Section: At-Risk Students ────────────────────────────────────
  if (analysis.atRiskStudents.length > 0) {
    if (y > pageH - 80) {
      doc.addPage();
      y = 20;
    }

    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(239, 68, 68); // red-500
    doc.text("At-Risk Students", margin, y);
    y += 2;
    doc.setDrawColor(239, 68, 68);
    doc.setLineWidth(0.8);
    doc.line(margin, y, margin + 40, y);
    y += 6;

    // Warning banner
    doc.setFillColor(254, 242, 242); // red-50
    doc.roundedRect(margin, y, pageW - margin * 2, 12, 2, 2, "F");
    doc.setFontSize(9);
    doc.setFont("helvetica", "italic");
    doc.setTextColor(153, 27, 27); // red-800
    doc.text(
      "These students require immediate attention and personalized intervention strategies.",
      margin + 4,
      y + 7.5
    );
    y += 16;

    const riskRows = analysis.atRiskStudents.map((s, i) => [
      String(i + 1),
      s.name,
      s.id,
      `${s.avgScore}%`,
      s.subjects.join(", "),
    ]);

    autoTable(doc, {
      startY: y,
      head: [["#", "Name", "Student ID", "Avg Score", "Weak Subjects"]],
      body: riskRows,
      margin: { left: margin, right: margin },
      theme: "grid",
      headStyles: {
        fillColor: [239, 68, 68] as [number, number, number],
        textColor: WHITE,
        fontStyle: "bold",
        fontSize: 9,
      },
      bodyStyles: {
        fontSize: 9,
        textColor: GRAY_700,
      },
      columnStyles: {
        0: { cellWidth: 10, halign: "center" },
        3: { halign: "center", textColor: [239, 68, 68] as [number, number, number], fontStyle: "bold" },
      },
      alternateRowStyles: {
        fillColor: [254, 242, 242],
      },
    });

    y = (doc as any).lastAutoTable.finalY + 10;
  }

  // ── Section: AI Insights ─────────────────────────────────────────
  if (analysis.aiInsights.length > 0) {
    if (y > pageH - 70) {
      doc.addPage();
      y = 20;
    }

    doc.setFontSize(14);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...BRAND_PURPLE);
    doc.text("AI-Powered Insights", margin, y);
    y += 2;
    doc.setDrawColor(...BRAND_PURPLE);
    doc.setLineWidth(0.8);
    doc.line(margin, y, margin + 50, y);
    y += 8;

    for (const insight of analysis.aiInsights) {
      if (y > pageH - 40) {
        doc.addPage();
        y = 20;
      }

      const priorityColor: [number, number, number] =
        insight.priority === "High"
          ? [239, 68, 68]
          : insight.priority === "Medium"
            ? [245, 158, 11]
            : [59, 130, 246];

      const bgColor: [number, number, number] =
        insight.priority === "High"
          ? [254, 242, 242]
          : insight.priority === "Medium"
            ? [255, 251, 235]
            : [239, 246, 255];

      // Card background
      doc.setFillColor(...bgColor);
      doc.roundedRect(margin, y, pageW - margin * 2, 22, 2, 2, "F");

      // Left accent bar
      doc.setFillColor(...priorityColor);
      doc.rect(margin, y, 3, 22, "F");

      // Priority badge
      doc.setFontSize(8);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(...priorityColor);
      doc.text(`${insight.priority.toUpperCase()} — ${insight.type}`, margin + 6, y + 6);

      // Message
      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...GRAY_700);
      const lines = doc.splitTextToSize(insight.message, pageW - margin * 2 - 12);
      doc.text(lines, margin + 6, y + 12);

      // Action
      doc.setFontSize(8);
      doc.setTextColor(...GRAY_500);
      doc.text(`Action: ${insight.action}`, margin + 6, y + 19);

      y += 26;
    }
  }

  // ── Footer on every page ─────────────────────────────────────────
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);

    // Bottom line
    doc.setDrawColor(226, 232, 240); // slate-200
    doc.setLineWidth(0.3);
    doc.line(margin, pageH - 14, pageW - margin, pageH - 14);

    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...GRAY_500);
    doc.text("Generated by EduCluster AI — AI-Powered Learning Analytics", margin, pageH - 8);
    doc.text(`Page ${i} of ${totalPages}`, pageW - margin, pageH - 8, { align: "right" });

    // Confidential watermark
    doc.setFontSize(7);
    doc.setTextColor(203, 213, 225); // slate-300
    doc.text("CONFIDENTIAL — FOR AUTHORIZED PERSONNEL ONLY", pageW / 2, pageH - 4, { align: "center" });
  }

  // ── Save ─────────────────────────────────────────────────────────
  const filename = `EduCluster_Report_${info.className?.replace(/\s+/g, "_") || "Class"}_${info.subject?.replace(/\s+/g, "_") || "All"}_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
}
