import React, { useCallback, useEffect, useRef, useState } from "react";
import { Building2, FileText, Search } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { getSystemReports } from "../../api/adminApi";
import "./css/ManagerReport.css";

const PAGE_SIZE = 15;

const formatDateInput = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getInitialRange = () => {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 6);
  return { fromDate: formatDateInput(from), toDate: formatDateInput(to) };
};

const formatMoney = (value) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2
}).format(Number(value) || 0);

// jsPDF's built-in Helvetica font does not reliably contain the Indian rupee glyph.
const formatPdfMoney = (value) => `INR ${new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
}).format(Number(value) || 0)}`;

const formatActivityDate = (value) => value
  ? new Date(value).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })
  : "—";

export default function ManagerReport({ selectedHotel = "all", hotels = [], refreshKey = 0, managerView = false }) {
  const [currentUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem("user") || "null"); }
    catch { return null; }
  });
  const [managers, setManagers] = useState([]);
  const [ownManagerReport, setOwnManagerReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [dateRange, setDateRange] = useState(getInitialRange);
  const [appliedRange, setAppliedRange] = useState(getInitialRange);
  const [error, setError] = useState("");
  const abortRef = useRef(null);
  const requestIdRef = useRef(0);

  const loadManagers = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const reqId = ++requestIdRef.current;

    setLoading(true);
    setError("");
    try {
      const res = await getSystemReports({
        hotelId: selectedHotel,
        period: "weekly",
        date_from: appliedRange.fromDate,
        date_to: appliedRange.toDate,
        tz_offset: String(-new Date().getTimezoneOffset()),
        include_manager_sessions: "true",
      }, { signal: controller.signal });
      if (controller.signal.aborted || reqId !== requestIdRef.current) return;
      if (!res?.success) throw new Error(res?.message || "Unable to load manager activity.");
      setManagers(res.managerPerformance || []);
      const ownReport = managerView ? (res.currentManagerReport || null) : null;
      setOwnManagerReport(ownReport);
      if (managerView && !ownReport) {
        setError("Your manager report data or authorized branch assignment could not be resolved.");
      }
    } catch (loadError) {
      if (loadError?.name !== "AbortError" && reqId === requestIdRef.current) {
        setManagers([]);
        setOwnManagerReport(null);
        setError(loadError?.message || "Unable to load manager report.");
      }
    } finally {
      if (!controller.signal.aborted && reqId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [appliedRange, selectedHotel, managerView]);

  useEffect(() => {
    loadManagers();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadManagers, refreshKey]);
  useEffect(() => { setPage(1); }, [selectedHotel, appliedRange]);

  const filtered = managers.filter((m) => {
    const q = search.toLowerCase();
    return (
      !q ||
      (m.name || "").toLowerCase().includes(q) ||
      (m.email || "").toLowerCase().includes(q) ||
      (m.hotel_name || "").toLowerCase().includes(q) ||
      (m.branch_address || "").toLowerCase().includes(q)
    );
  });

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const summary = [
    { label: "Managers", value: filtered.length },
    { label: "Sessions on assigned floors", value: filtered.reduce((sum, m) => sum + Number(m.total_sessions || 0), 0) },
    { label: "Completed", value: filtered.reduce((sum, m) => sum + Number(m.completed_sessions || 0), 0) },
    { label: "Active", value: filtered.reduce((sum, m) => sum + Number(m.active_sessions || 0), 0) },
    { label: "Paid revenue", value: formatMoney(filtered.reduce((sum, m) => sum + Number(m.total_revenue || 0), 0)) },
  ];
  const visibleSummary = managerView
    ? summary.filter((item) => item.label !== "Paid revenue")
    : summary;

  const applyDateRange = () => {
    if (!dateRange.fromDate || !dateRange.toDate || dateRange.fromDate > dateRange.toDate) {
      setError("Choose a valid From Date and To Date.");
      return;
    }
    setError("");
    setPage(1);
    setAppliedRange({ ...dateRange });
  };

  const downloadPDF = (manager = null) => {
    const exportManagers = manager ? [manager] : filtered;
    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const generatedAt = new Date();
    const dateLabel = generatedAt.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

    const branchName = manager
      ? (manager.hotel_name || "Hotel Branch")
      : (selectedHotel === "all"
          ? "All Branches"
          : (hotels || []).find((h) => h.id === selectedHotel)?.building_name || filtered[0]?.hotel_name || "Selected Branch");

    doc.setFillColor(50, 22, 77);
    doc.rect(0, 0, pageWidth, 28, "F");
    doc.setFont("times", "bold");
    doc.setFontSize(13);
    doc.setTextColor(197, 161, 90);
    doc.text(branchName.toUpperCase(), 14, 10);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(255, 255, 255);
    doc.text(manager ? `${manager.name || manager.manager_name} — Manager Report` : "Manager Report", 14, 19);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(248, 245, 237);
    doc.text(`Branch: ${branchName}    |    Period: ${appliedRange.fromDate} to ${appliedRange.toDate}    |    Generated: ${dateLabel}`, 14, 25);

    autoTable(doc, {
      head: [["#", "Manager", "Email", "Phone", "Hotel Branch", "Branch Address", "Assigned Floors", "Active", "Paid Revenue", "Status"]],
      body: exportManagers.map((entry, index) => [
        index + 1,
        entry.name || entry.manager_name || "—",
        entry.email || "—",
        entry.phone || "—",
        entry.hotel_name || "Unassigned",
        entry.branch_address || "Not available",
        entry.floor_name || "—",
        entry.active_sessions || 0,
        formatPdfMoney(entry.total_revenue),
        entry.is_active !== false ? "Active" : "Inactive",
      ]),
      columnStyles: {
        0: { cellWidth: 10, halign: "center" },
        1: { cellWidth: 30 },
        2: { cellWidth: 38 },
        3: { cellWidth: 25 },
        4: { cellWidth: 30 },
        5: { cellWidth: 42 },
        6: { cellWidth: 26 },
        7: { cellWidth: 18, halign: "center" },
        8: { cellWidth: 26, halign: "right" },
        9: { cellWidth: 24, halign: "center" },
      },
      startY: 36,
      margin: { left: 14, right: 14, bottom: 16 },
      styles: {
        font: "helvetica",
        fontSize: 9,
        cellPadding: 3.2,
        textColor: [50, 45, 54],
        lineColor: [229, 221, 206],
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: [229, 221, 206],
        textColor: [50, 22, 77],
        fontStyle: "bold",
      },
      alternateRowStyles: { fillColor: [250, 247, 240] },
      didDrawPage: (data) => {
        doc.setDrawColor(197, 161, 90);
        doc.setLineWidth(0.3);
        doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(50, 22, 77);
        doc.text(`${branchName.toUpperCase()}  |  Manager Report`, 14, pageHeight - 7);
        doc.setTextColor(107, 91, 116);
        doc.text(`Page ${data.pageNumber}`, pageWidth - 14, pageHeight - 7, { align: "right" });
      },
    });

    if (manager) {
      const activityTableY = doc.lastAutoTable.finalY + 8;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(50, 22, 77);
      doc.text("Vehicle Parking Details", 14, activityTableY);
      autoTable(doc, {
        head: [["Ticket", "Vehicle", "Model", "Parking Slot", "Status", "Checked In", "Completed", "Payment", "Amount"]],
        body: (manager.activity_sessions || []).length > 0
          ? manager.activity_sessions.map((activity) => [
            activity.ticket_code || "—",
            activity.vehicle_number || "—",
            activity.vehicle_model || "—",
            activity.parking_slot || "—",
            String(activity.status || "—").replaceAll("_", " "),
            formatActivityDate(activity.checked_in_at),
            formatActivityDate(activity.completed_at),
            activity.payment_status || "—",
            formatPdfMoney(activity.amount),
          ])
          : [[manager.total_sessions > 0
            ? "Session details were not returned by the report API. Restart the backend and generate this PDF again."
            : "No sessions were recorded for this manager in the selected date range.", "", "", "", "", "", "", "", ""]],
        columnStyles: {
          0: { cellWidth: 28 },
          1: { cellWidth: 32 },
          2: { cellWidth: 32 },
          3: { cellWidth: 26 },
          4: { cellWidth: 30 },
          5: { cellWidth: 34 },
          6: { cellWidth: 34 },
          7: { cellWidth: 25 },
          8: { cellWidth: 28, halign: "right" },
        },
        startY: activityTableY + 4,
        margin: { left: 14, right: 14, bottom: 16 },
        styles: { font: "helvetica", fontSize: 8, cellPadding: 2.6, textColor: [50, 45, 54] },
        headStyles: { fillColor: [229, 221, 206], textColor: [50, 22, 77], fontStyle: "bold" },
        alternateRowStyles: { fillColor: [250, 247, 240] },
      });
    }
    const filename = manager
      ? `manager-report-${String(manager.name || manager.manager_name || "manager").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${generatedAt.toISOString().slice(0, 10)}.pdf`
      : `manager-report-${generatedAt.toISOString().slice(0, 10)}.pdf`;
    doc.save(filename);
  };

  const downloadOwnManagerPDF = () => {
    const manager = ownManagerReport?.manager_id === currentUser?.id ? ownManagerReport : null;
    if (!manager) {
      setError("Your manager report data is unavailable. Refresh the report and try again.");
      return;
    }

    if (!manager.hotel_id || !manager.hotel_name || manager.hotel_name === "Unassigned") {
      setError("Your authorized hotel branch could not be resolved. Contact an administrator before downloading this report.");
      return;
    }

    const activities = Array.isArray(manager.activity_sessions) ? manager.activity_sessions : [];
    const totalSessions = Number(manager.total_sessions);
    if (manager.total_sessions == null || !Number.isFinite(totalSessions) || totalSessions !== activities.length) {
      setError("The report API returned incomplete session details. Refresh the report before downloading.");
      return;
    }
    if ([manager.completed_sessions, manager.active_sessions, manager.total_revenue].some((value) => value == null || !Number.isFinite(Number(value)))) {
      setError("The report API returned incomplete summary values. Refresh the report before downloading.");
      return;
    }

    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const generatedAt = new Date();
    const branchName = manager.hotel_name;
    const managerName = manager.manager_name || manager.name || "—";
    const displayMetric = (value) => value != null && Number.isFinite(Number(value)) ? String(Number(value)) : "—";
    const footer = (data) => {
      doc.setDrawColor(197, 161, 90);
      doc.setLineWidth(0.3);
      doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(50, 22, 77);
      doc.text(`${branchName.toUpperCase()}  |  Manager Report`, 14, pageHeight - 7);
      doc.setTextColor(107, 91, 116);
      doc.text(`Page ${data.pageNumber}`, pageWidth - 14, pageHeight - 7, { align: "right" });
    };

    doc.setFillColor(50, 22, 77);
    doc.rect(0, 0, pageWidth, 28, "F");
    doc.setFont("times", "bold");
    doc.setFontSize(13);
    doc.setTextColor(197, 161, 90);
    doc.text(branchName.toUpperCase(), 14, 10);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(255, 255, 255);
    doc.text(`${managerName} — Manager Report`, 14, 19);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(248, 245, 237);
    doc.text(`Branch: ${branchName}    |    Period: ${appliedRange.fromDate} to ${appliedRange.toDate}    |    Generated: ${generatedAt.toLocaleDateString("en-IN")}`, 14, 25);

    autoTable(doc, {
      head: [["Report Information", "Database Value"]],
      body: [
        ["Manager Name", managerName],
        ["Manager Email", manager.email || "—"],
        ["Manager Phone", manager.phone || "—"],
        ["Hotel Branch", branchName],
        ["Branch Address", manager.branch_address || "—"],
        ["Assigned Floors", manager.floor_name || "—"],
        ["Total Sessions", displayMetric(manager.total_sessions)],
        ["Completed Sessions", displayMetric(manager.completed_sessions)],
        ["Active Sessions", displayMetric(manager.active_sessions)],
        ["Paid Revenue", manager.total_revenue != null ? formatPdfMoney(manager.total_revenue) : "—"],
      ],
      startY: 34,
      margin: { left: 14, right: 14, bottom: 16 },
      styles: { font: "helvetica", fontSize: 9, cellPadding: 3, textColor: [50, 45, 54], lineColor: [229, 221, 206], lineWidth: 0.15 },
      headStyles: { fillColor: [229, 221, 206], textColor: [50, 22, 77], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [250, 247, 240] },
      columnStyles: { 0: { cellWidth: 64, fontStyle: "bold" }, 1: { cellWidth: "auto" } },
      didDrawPage: footer,
    });

    const activityTableY = doc.lastAutoTable.finalY + 9;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(50, 22, 77);
    doc.text("Vehicle Parking Details", 14, activityTableY);
    autoTable(doc, {
      head: [["Ticket Number", "Vehicle Number", "Vehicle Model", "Parking Slot", "Status", "Checked In", "Completed", "Payment Status", "Amount"]],
      body: activities.length
        ? activities.map((activity) => [
          activity.ticket_code || "—",
          activity.vehicle_number || "—",
          activity.vehicle_model || "—",
          activity.parking_slot || "—",
          String(activity.status || "—").replaceAll("_", " "),
          formatActivityDate(activity.checked_in_at),
          formatActivityDate(activity.completed_at),
          activity.payment_status || "—",
          activity.amount != null ? formatPdfMoney(activity.amount) : "—",
        ])
        : [["No parking sessions matched the selected date range.", "", "", "", "", "", "", "", ""]],
      columnStyles: {
        0: { cellWidth: 26 }, 1: { cellWidth: 29 }, 2: { cellWidth: 29 },
        3: { cellWidth: 22 }, 4: { cellWidth: 27 }, 5: { cellWidth: 30 },
        6: { cellWidth: 30 }, 7: { cellWidth: 28 }, 8: { cellWidth: 25, halign: "right" },
      },
      startY: activityTableY + 4,
      margin: { left: 14, right: 14, bottom: 16 },
      styles: { font: "helvetica", fontSize: 7.5, cellPadding: 2.5, textColor: [50, 45, 54], overflow: "linebreak" },
      headStyles: { fillColor: [229, 221, 206], textColor: [50, 22, 77], fontStyle: "bold" },
      alternateRowStyles: { fillColor: [250, 247, 240] },
      didDrawPage: footer,
    });

    const safeName = String(managerName).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "manager";
    doc.save(`manager-report-${safeName}-${generatedAt.toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <section className={`manager-report${managerView ? " manager-report-manager-view" : ""}`} style={{ background: "#fff", borderRadius: "14px", border: "1px solid #e5e7eb", overflow: "hidden" }}>
      {/* Header */}
      <div style={{ padding: "18px 20px", borderBottom: "1px solid #f1f5f9", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.25rem", color: "#32164d" }}>
            Manager Report
          </h2>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <button
            type="button"
            onClick={managerView ? downloadOwnManagerPDF : downloadPDF}
            disabled={loading || (managerView ? ownManagerReport?.manager_id !== currentUser?.id : filtered.length === 0)}
            className="manager-report-download"
          >
            <FileText size={13} />
            Download PDF
          </button>
        </div>
      </div>

      <div className="manager-report-date-filters">
        <label>
          <span>From Date</span>
          <input type="date" value={dateRange.fromDate} max={dateRange.toDate} onChange={(event) => setDateRange((current) => ({ ...current, fromDate: event.target.value }))} />
        </label>
        <label>
          <span>To Date</span>
          <input type="date" value={dateRange.toDate} min={dateRange.fromDate} onChange={(event) => setDateRange((current) => ({ ...current, toDate: event.target.value }))} />
        </label>
        <button type="button" className="manager-report-generate" onClick={applyDateRange} disabled={loading}>
          {loading ? "Generating..." : "Generate Report"}
        </button>
      </div>
      {error && <div className="manager-report-message" role="alert">{error}</div>}

      <div className="manager-report-summary-grid">
        {visibleSummary.map((item) => (
          <div className="manager-report-summary-card" key={item.label}>
            <span>{item.label}</span>
            <strong>{item.value}</strong>
          </div>
        ))}
      </div>

      {/* Search */}
      <div className="manager-report-search-row" style={{ padding: "12px 20px", borderBottom: "1px solid #f1f5f9", display: "flex", alignItems: "center", gap: "8px", background: "#fafafa" }}>
        <Search size={14} color="#9ca3af" />
        <input
          type="text"
          placeholder="Search by manager, hotel or branch address..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          className="manager-report-search-input"
          style={{ border: "none", background: "transparent", outline: "none", fontSize: "13px", color: "#374151", flex: 1 }}
        />
        {search && (
          <button type="button" onClick={() => setSearch("")} style={{ border: "none", background: "none", cursor: "pointer", color: "#9ca3af", fontSize: "12px" }}>✕</button>
        )}
      </div>

      {/* Table */}
      <div className="manager-report-table-wrap" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
          <thead>
            <tr>
              {["#", "Manager", "Branch Address", "Hotel Branch", "Assigned Floors", "Sessions", "Completed", "Active", "Paid Revenue", "Status", "PDF"].map((heading) => (
                <th key={heading}>{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan="11" style={{ textAlign: "center", padding: "32px", color: "#9ca3af", fontSize: "13px" }}>Loading manager report...</td></tr>
            ) : pageRows.length === 0 ? (
              <tr><td colSpan="11" style={{ textAlign: "center", padding: "32px", color: "#9ca3af", fontSize: "13px" }}>{error ? "Manager report could not be loaded." : "No managers found for this date range."}</td></tr>
            ) : pageRows.map((m, idx) => (
              <tr key={m.manager_id || idx} style={{ borderBottom: "1px solid #f1f5f9", transition: "background 0.1s" }}
                onMouseEnter={(e) => e.currentTarget.style.background = "#faf8f3"}
                onMouseLeave={(e) => e.currentTarget.style.background = "transparent"}
              >
                <td style={{ padding: "12px 16px", color: "#9ca3af", fontWeight: "600" }}>{(page - 1) * PAGE_SIZE + idx + 1}</td>
                <td style={{ padding: "12px 16px" }}>
                  <div style={{ fontWeight: "700", color: "#1f2937" }}>{m.manager_name || m.name || "—"}</div>
                  <div style={{ fontSize: "11.5px", color: "#6b7280", marginTop: "2px" }}>{m.email || ""}</div>
                </td>
                <td style={{ padding: "12px 16px", minWidth: "180px", color: "#6b5b74" }}>{m.branch_address || "Not available"}</td>
                <td style={{ padding: "12px 16px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "5px", fontWeight: "600", color: "#42235e" }}>
                    <Building2 size={13} />
                    {m.hotel_name || "Unassigned"}
                  </div>
                </td>
                <td style={{ padding: "12px 16px", color: "#374151" }}>{m.floor_name || "—"}</td>
                <td style={{ padding: "12px 16px", color: "#32164d", fontWeight: "700" }}>{m.total_sessions || 0}</td>
                <td style={{ padding: "12px 16px", color: "#32164d" }}>{m.completed_sessions || 0}</td>
                <td style={{ padding: "12px 16px", color: "#32164d" }}>{m.active_sessions || 0}</td>
                <td style={{ padding: "12px 16px", color: "#32164d", fontWeight: "700", whiteSpace: "nowrap" }}>{formatMoney(m.total_revenue)}</td>
                <td style={{ padding: "12px 16px" }}>
                  <span style={{ padding: "3px 9px", borderRadius: "12px", fontSize: "11px", fontWeight: "700", background: m.is_active !== false ? "#dcfce7" : "#fee2e2", color: m.is_active !== false ? "#15803d" : "#b91c1c" }}>
                    {m.is_active !== false ? "Active" : "Inactive"}
                  </span>
                </td>
                <td style={{ padding: "12px 16px" }}>
                  <button type="button" className="manager-report-row-pdf" onClick={() => downloadPDF(m)} title={"Download " + (m.manager_name || m.name) + " PDF"}>
                    <FileText size={14} />
                    PDF
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination + summary */}
      {filtered.length > 0 && (
        <div style={{ padding: "12px 20px", borderTop: "1px solid #f1f5f9", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
          <span style={{ fontSize: "12px", color: "#6b7280" }}>
            Showing {Math.min((page - 1) * PAGE_SIZE + 1, filtered.length)}–{Math.min(page * PAGE_SIZE, filtered.length)} of {filtered.length} managers
          </span>
          <div style={{ display: "flex", gap: "4px" }}>
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => (
              <button key={p} type="button" onClick={() => setPage(p)}
                style={{ width: "28px", height: "28px", borderRadius: "6px", border: "none", cursor: "pointer", fontWeight: "700", fontSize: "12px", background: p === page ? "#42235e" : "#f3f4f6", color: p === page ? "#fff" : "#374151" }}>
                {p}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
