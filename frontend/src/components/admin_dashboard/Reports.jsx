import React, { useState, useEffect, useCallback, useRef } from "react";
import { RefreshCw, Search, Building2, Car, ShieldCheck, Award, FileText, Loader2, AlertCircle } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import ValetReport from "../reports/ValetReport";
import ManagerReport from "../reports/ManagerReport";
import { getRevenue, getSystemReports } from "../../api/adminApi";
import { getBuildings } from "../../api/areaApi";
import { getIncidents } from "../../api/parkingApi";
import BranchSelector from "../common/BranchSelector";
import { addConradPuneLogo, loadConradPuneLogoDataUrl } from "../../utils/pdfBranding";
import "./Reports.css";

const formatDateInput = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const getRevenueRange = (days) => {
  const toDate = new Date();
  const fromDate = new Date(toDate);
  fromDate.setDate(fromDate.getDate() - days + 1);
  return { fromDate: formatDateInput(fromDate), toDate: formatDateInput(toDate) };
};

const getInclusiveDays = ({ fromDate, toDate }) => {
  const [fromYear, fromMonth, fromDay] = fromDate.split("-").map(Number);
  const [toYear, toMonth, toDay] = toDate.split("-").map(Number);
  const from = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const to = Date.UTC(toYear, toMonth - 1, toDay);
  return Math.floor((to - from) / 86400000) + 1;
};

const formatRevenueMoney = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);

const formatRevenuePdfMoney = (value) =>
  `Rs. ${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0)}`;

const formatRevenueDateTime = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

const formatRevenueDay = (value) => {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
};

const formatRevenueAxis = (value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);

function Reports({
  hotels: controlledHotels,
  selectedHotel: controlledHotel,
  onHotelChange: controlledOnHotelChange,
} = {}) {
  const currentUser = React.useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "{}");
    } catch {
      return {};
    }
  }, []);
  const isManager = currentUser?.role === "manager" || currentUser?.role === "parking_admin";

  const [initialRevenueRange] = useState(() => getRevenueRange(30));
  const [revenueFromDate, setRevenueFromDate] = useState(initialRevenueRange.fromDate);
  const [revenueToDate, setRevenueToDate] = useState(initialRevenueRange.toDate);
  const [appliedRevenueRange, setAppliedRevenueRange] = useState(initialRevenueRange);
  const [revenueReportData, setRevenueReportData] = useState(null);
  const [revenueReportLoading, setRevenueReportLoading] = useState(true);
  const [revenueReportError, setRevenueReportError] = useState("");
  const revenueRequestId = useRef(0);
  const revenueAbortRef = useRef(null);
  const systemRequestId = useRef(0);
  const systemAbortRef = useRef(null);

  const [internalSelectedHotel, setInternalSelectedHotel] = useState("all");
  const [internalHotels, setInternalHotels] = useState([]);
  const isControlledBranch = !isManager && controlledHotel !== undefined && typeof controlledOnHotelChange === "function";
  const selectedHotel = isControlledBranch ? controlledHotel : internalSelectedHotel;
  const setSelectedHotel = isControlledBranch ? controlledOnHotelChange : setInternalSelectedHotel;
  const hotels = !isManager && Array.isArray(controlledHotels) && controlledHotels.length > 0
    ? controlledHotels
    : internalHotels;

  const reportPeriod = "daily";
  const [activeReportTab, setActiveReportTab] = useState(() => isManager ? "managerReport" : "overview");
  const [subTabRefreshKey, setSubTabRefreshKey] = useState(0);
  const [vehiclePdfStatus, setVehiclePdfStatus] = useState(null);
  const [revenuePdfStatus, setRevenuePdfStatus] = useState(null);

  const [systemReports, setSystemReports] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [vehicleIncidents, setVehicleIncidents] = useState([]);
  const [vehicleIncidentsLoading, setVehicleIncidentsLoading] = useState(false);
  const [vehicleIncidentsError, setVehicleIncidentsError] = useState("");

  // Load buildings on mount when not supplied by parent
  useEffect(() => {
    if (!isManager && Array.isArray(controlledHotels) && controlledHotels.length > 0) {
      setInternalHotels(controlledHotels);
      return undefined;
    }

    let active = true;
    getBuildings()
      .then((res) => {
        if (!active) return;
        if (res?.buildings && Array.isArray(res.buildings)) {
          if (isManager) {
            const myHotel = currentUser?.assigned_hotel_id
              ? res.buildings.find((b) => b.id === currentUser.assigned_hotel_id) || res.buildings[0]
              : res.buildings[0];
            setInternalHotels(myHotel ? [myHotel] : res.buildings);
            if (myHotel) {
              setInternalSelectedHotel(myHotel.id);
            }
          } else {
            setInternalHotels(res.buildings);
          }
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.error("Error loading hotels in reports:", err);
        }
      });
    return () => {
      active = false;
    };
  }, [isManager, currentUser?.assigned_hotel_id, controlledHotels]);

  const loadData = useCallback(async () => {
    systemAbortRef.current?.abort();
    const controller = new AbortController();
    systemAbortRef.current = controller;
    const requestId = ++systemRequestId.current;

    try {
      setLoading(true);
      setError("");
      const systemRes = await getSystemReports(
        { hotelId: selectedHotel, period: reportPeriod },
        { signal: controller.signal }
      );
      if (controller.signal.aborted || requestId !== systemRequestId.current) return;
      if (!systemRes?.success) {
        throw new Error(systemRes?.message || "Failed to load reporting data.");
      }
      setSystemReports(systemRes);
    } catch (err) {
      if (err?.name === "AbortError" || requestId !== systemRequestId.current) return;
      console.error("Load reports data error:", err);
      setError(err?.message || "Failed to load reporting data.");
    } finally {
      if (!controller.signal.aborted && requestId === systemRequestId.current) {
        setLoading(false);
      }
    }
  }, [selectedHotel, reportPeriod]);

  const loadRevenueReport = useCallback(async (dateRange, hotelId) => {
    revenueAbortRef.current?.abort();
    const controller = new AbortController();
    revenueAbortRef.current = controller;
    const requestId = ++revenueRequestId.current;
    if (!dateRange?.fromDate || !dateRange?.toDate || dateRange.fromDate > dateRange.toDate) {
      setRevenueReportError("Choose a valid date range.");
      setRevenueReportLoading(false);
      return;
    }

    try {
      setRevenueReportLoading(true);
      setRevenueReportError("");
      const response = await getRevenue(
        getInclusiveDays(dateRange),
        hotelId,
        dateRange,
        { signal: controller.signal }
      );
      if (controller.signal.aborted || requestId !== revenueRequestId.current) return;
      if (!response?.success) {
        throw new Error(response?.message || "Unable to load revenue report.");
      }
      setRevenueReportData(response);
    } catch (err) {
      if (err?.name !== "AbortError" && requestId === revenueRequestId.current) {
        setRevenueReportError(err?.message || "Unable to load revenue report.");
      }
    } finally {
      if (!controller.signal.aborted && requestId === revenueRequestId.current) {
        setRevenueReportLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadData();
    return () => {
      systemAbortRef.current?.abort();
    };
  }, [loadData]);

  useEffect(() => {
    if (activeReportTab === "overview") {
      loadRevenueReport(appliedRevenueRange, selectedHotel);
    }
    return () => {
      revenueAbortRef.current?.abort();
    };
  }, [activeReportTab, appliedRevenueRange, selectedHotel, loadRevenueReport]);

  useEffect(() => {
    if (activeReportTab !== "vehicles") return undefined;
    const controller = new AbortController();
    let isCurrentRequest = true;
    setVehicleIncidentsLoading(true);
    setVehicleIncidentsError("");
    setVehicleIncidents([]);

    getIncidents(
      selectedHotel && selectedHotel !== "all" ? { hotelId: selectedHotel } : {},
      { signal: controller.signal }
    )
      .then((response) => {
        if (!response?.success) {
          throw new Error(response?.message || "Unable to load vehicle incident counts.");
        }
        if (isCurrentRequest) {
          setVehicleIncidents(Array.isArray(response.incidents) ? response.incidents : []);
        }
      })
      .catch((incidentError) => {
        if (incidentError?.name !== "AbortError" && isCurrentRequest) {
          setVehicleIncidentsError(incidentError?.message || "Unable to load vehicle incident counts.");
        }
      })
      .finally(() => {
        if (isCurrentRequest && !controller.signal.aborted) setVehicleIncidentsLoading(false);
      });

    return () => {
      isCurrentRequest = false;
      controller.abort();
    };
  }, [activeReportTab, selectedHotel, subTabRefreshKey]);

  const revenueSummary = revenueReportData?.summary;
  const revenueDaily = revenueReportData?.daily || [];
  const revenueTransactions = revenueReportData?.transactions || [];
  const revenuePeak = Math.max(0, ...revenueDaily.map((item) => Number(item.value || 0)));
  const revenueAxisTicks = [1, 0.75, 0.5, 0.25, 0].map((fraction) => revenuePeak * fraction);
  const isReportsRefreshing = loading || (activeReportTab === "overview" && revenueReportLoading);
  const vehicleLinkedIncidents = vehicleIncidents.filter((incident) => Boolean(
    incident?.parking_session_id || incident?.vehicle_plate || incident?.session?.vehicle?.license_plate
  ));
  const vehicleIncidentStatusCounts = vehicleLinkedIncidents.reduce((counts, incident) => {
    const status = String(incident?.status || "").toLowerCase().replace(/[\s-]+/g, "_");
    if (Object.prototype.hasOwnProperty.call(counts, status)) counts[status] += 1;
    return counts;
  }, { open: 0, in_review: 0, resolved: 0, closed: 0 });

  const downloadVehicleReportPdf = async () => {
    if (loading) return;
    setVehiclePdfStatus(null);

    try {
      const logoDataUrl = await loadConradPuneLogoDataUrl();
      const categories = systemReports?.vehicleCategories || [];
      const generatedAt = new Date();
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const branchName = selectedHotel === "all"
        ? "All Branches"
        : hotels.find((hotel) => hotel.id === selectedHotel)?.building_name || "Selected Branch";
      const generatedLabel = generatedAt.toLocaleString("en-IN", {
        day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", hour12: true,
      });
      const display = (value) => value === null || value === undefined || value === "" ? "—" : String(value);
      doc.setFillColor(50, 22, 77);
      doc.rect(0, 0, pageWidth, 34, "F");
      doc.setFillColor(197, 161, 90);
      doc.rect(0, 34, pageWidth, 1.2, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(15);
      doc.setTextColor(255, 255, 255);
      addConradPuneLogo(doc, logoDataUrl, 14, 3, 42);
      doc.setFontSize(12);
      doc.text("Visiting Vehicle Categories", 14, 22);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.setTextColor(245, 238, 225);
      doc.text(`Branch: ${branchName}  |  Period: ${reportPeriod}`, 14, 29);
      doc.text(`Generated: ${generatedLabel}`, pageWidth - 14, 17, { align: "right" });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(50, 22, 77);
      doc.text("A. Visiting Vehicle Categories", 14, 44);
      autoTable(doc, {
        head: [["Vehicle Category", "Total Vehicles", "Share", "Category Progress"]],
        body: categories.length
          ? categories.map((category) => [display(category.category), display(category.count), `${Number(category.percentage) || 0}%`, ""])
          : [["No category records for this selection", "—", "—", ""]],
        startY: 48,
        margin: { left: 14, right: 14, bottom: 14 },
        styles: { font: "helvetica", fontSize: 9, cellPadding: { top: 3, right: 4, bottom: 4, left: 4 }, textColor: [59, 49, 65], lineColor: [229, 221, 206], lineWidth: 0.2 },
        headStyles: { fillColor: [241, 238, 229], textColor: [50, 22, 77], fontStyle: "bold" },
        alternateRowStyles: { fillColor: [250, 248, 243] },
        columnStyles: { 0: { cellWidth: 65 }, 1: { cellWidth: 45 }, 2: { cellWidth: 35 }, 3: { cellWidth: "auto" } },
        didDrawCell: ({ section, column, row, cell }) => {
          if (section !== "body" || column.index !== 3 || !categories[row.index]) return;
          const percent = Math.min(100, Math.max(0, Number(categories[row.index].percentage) || 0));
          const barX = cell.x + 4;
          const barY = cell.y + cell.height - 2.5;
          const barWidth = Math.max(0, cell.width - 8);
          doc.setFillColor(237, 232, 221);
          doc.roundedRect(barX, barY, barWidth, 1.6, 0.8, 0.8, "F");
          if (percent > 0 && barWidth > 0) {
            doc.setFillColor(197, 161, 90);
            doc.roundedRect(barX, barY, barWidth * percent / 100, 1.6, 0.8, 0.8, "F");
          }
        },
      });

      const pageCount = doc.internal.getNumberOfPages();
      for (let page = 1; page <= pageCount; page += 1) {
        doc.setPage(page);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(115, 103, 123);
        doc.text(`Page ${page} of ${pageCount}`, pageWidth - 14, pageHeight - 7, { align: "right" });
      }

      doc.save(`vehicle-categories-report-${generatedAt.toISOString().slice(0, 10)}.pdf`);
      setVehiclePdfStatus({ type: "success", message: "Vehicle categories PDF downloaded." });
    } catch (exportError) {
      console.error("Vehicle report PDF export failed:", exportError);
      setVehiclePdfStatus({ type: "error", message: exportError?.message || "Unable to generate the vehicle report PDF." });
    }
  };

  const downloadRevenueReportPdf = async () => {
    if (revenueReportLoading || !revenueReportData) return;
    setRevenuePdfStatus(null);

    try {
      const logoDataUrl = await loadConradPuneLogoDataUrl();
      const generatedAt = new Date();
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const branchName = selectedHotel === "all"
        ? "All Branches"
        : hotels.find((hotel) => hotel.id === selectedHotel)?.building_name || "Selected Branch";
      const rangeLabel = `${appliedRevenueRange.fromDate} to ${appliedRevenueRange.toDate}`;
      const generatedLabel = generatedAt.toLocaleString("en-IN", {
        day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", hour12: true,
      });
      const display = (value) => value === null || value === undefined || value === "" ? "—" : String(value);
      const drawHeader = () => {
        doc.setFillColor(50, 22, 77);
        doc.rect(0, 0, pageWidth, 41, "F");
        doc.setFont("times", "bold");
        doc.setFontSize(13);
        doc.setTextColor(197, 161, 90);
        addConradPuneLogo(doc, logoDataUrl, 14, 2, 36);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(17);
        doc.setTextColor(255, 255, 255);
        doc.text("Revenue Report", 14, 21);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(248, 245, 237);
        doc.text(`Branch: ${branchName}`, 14, 28);
        doc.text(`Range: ${rangeLabel}`, 14, 32);
        doc.text(`Generated: ${generatedLabel}`, 14, 36);
      };
      const tableOptions = {
        margin: { left: 14, right: 14, top: 48, bottom: 14 },
        styles: { font: "helvetica", fontSize: 8, cellPadding: 3, overflow: "linebreak", textColor: [59, 49, 65], lineColor: [229, 221, 206], lineWidth: 0.2 },
        headStyles: { fillColor: [241, 238, 229], textColor: [50, 22, 77], fontStyle: "bold" },
        alternateRowStyles: { fillColor: [250, 248, 243] },
        didDrawPage: drawHeader,
      };

      drawHeader();
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(50, 22, 77);
      doc.text("Revenue Summary", 14, 49);
      autoTable(doc, {
        ...tableOptions,
        startY: 52,
        head: [["Total Revenue", "Payments", "Average Daily Revenue", "Average Payment"]],
        body: [[
          formatRevenuePdfMoney(revenueSummary?.period),
          display(revenueSummary?.count || 0),
          formatRevenuePdfMoney(revenueReportData?.days ? (revenueSummary?.period || 0) / revenueReportData.days : 0),
          formatRevenuePdfMoney(revenueSummary?.average),
        ]],
      });

      let nextY = (doc.lastAutoTable?.finalY || 58) + 9;
      if (nextY > pageHeight - 25) {
        doc.addPage();
        drawHeader();
        nextY = 49;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(50, 22, 77);
      doc.text("Payments by method", 14, nextY);
      autoTable(doc, {
        ...tableOptions,
        startY: nextY + 3,
        head: [["Payment Method", "Payment Count", "Amount"]],
        body: revenueSummary?.by_method?.length
          ? revenueSummary.by_method.map((method) => [display(method.method), display(method.count), formatRevenuePdfMoney(method.amount)])
          : [["No payment methods in this range", "—", "—"]],
        columnStyles: { 0: { cellWidth: 109 }, 1: { cellWidth: 80 }, 2: { cellWidth: 80 } },
      });

      nextY = (doc.lastAutoTable?.finalY || nextY + 15) + 9;
      if (nextY > pageHeight - 35) {
        doc.addPage();
        drawHeader();
        nextY = 49;
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(50, 22, 77);
      doc.text("Payments in selected range", 14, nextY);
      autoTable(doc, {
        ...tableOptions,
        startY: nextY + 3,
        head: [["Paid", "Invoice", "Ticket", "Vehicle", "Valet", "Slot", "Method", "Amount"]],
        body: revenueTransactions.length
          ? revenueTransactions.map((payment) => [
              formatRevenueDateTime(payment.paid_at),
              display(payment.invoice_number),
              display(payment.ticket_code),
              display(payment.vehicle_number),
              display(payment.valet_name),
              display(payment.parking_slot),
              display(payment.payment_method),
              formatRevenuePdfMoney(payment.amount),
            ])
          : [["No payments in this range", "—", "—", "—", "—", "—", "—", "—"]],
        columnStyles: {
          0: { cellWidth: 38 }, 1: { cellWidth: 35 }, 2: { cellWidth: 34 }, 3: { cellWidth: 38 },
          4: { cellWidth: 38 }, 5: { cellWidth: 26 }, 6: { cellWidth: 30 }, 7: { cellWidth: 30 },
        },
      });

      const pageCount = doc.internal.getNumberOfPages();
      for (let page = 1; page <= pageCount; page += 1) {
        doc.setPage(page);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(115, 103, 123);
        doc.text(`Page ${page} of ${pageCount}`, pageWidth - 14, pageHeight - 7, { align: "right" });
      }

      doc.save(`revenue-report-${appliedRevenueRange.fromDate}-to-${appliedRevenueRange.toDate}.pdf`);
    } catch (exportError) {
      console.error("Revenue report PDF export failed:", exportError);
      setRevenuePdfStatus({ type: "error", message: exportError?.message || "Unable to generate the revenue report PDF." });
    }
  };

  return (
    <div className="reports-page">
      {/* HEADER WITH HOTEL & PERIOD FILTERS */}
      <section className="reports-header">
        <div className="reports-heading-row">
          <div className="reports-title-block">
            <div className="reports-title-section">
              <span className="reports-title-accent" aria-hidden="true" />
              <div className="reports-title-copy">
                <h2 className="admin-page-title">
                  Reports
                </h2>
              </div>
            </div>
          </div>

          <div className="reports-controls">
            <button
              type="button"
              className="act-btn primary admin-report-refresh-action"
              onClick={() => {
                loadData();
                if (activeReportTab === "overview") {
                  loadRevenueReport(appliedRevenueRange, selectedHotel);
                } else {
                  setSubTabRefreshKey((k) => k + 1);
                }
              }}
              disabled={isReportsRefreshing}
            >
              <RefreshCw size={13} className={isReportsRefreshing ? "refresh-spinning" : ""} />
              <span>{isReportsRefreshing ? "Refreshing..." : "Refresh"}</span>
            </button>
          </div>
        </div>

        {/* Keep branch selection on its own row directly below the heading. */}
        {hotels.length > 0 && (
          <div className="reports-branch-filter">
            <BranchSelector
              hotels={hotels}
              selectedHotel={selectedHotel}
              onSelectHotel={setSelectedHotel}
              label="Hotel Branch:"
              allLabel="All Hotels"
              size="sm"
            />
          </div>
        )}
      </section>

      {/* SUB-NAV REPORT SECTIONS */}
      <div className="reports-tabs" role="tablist" aria-label="Performance report sections">
        {[
          ...(!isManager ? [{ id: "overview", label: "Revenue Report" }] : []),
          { id: "managerReport", label: "Manager Report" },
          { id: "valetReport", label: "Valet Report" },
          { id: "vehicles", label: "Car Report" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeReportTab === tab.id}
            onClick={() => setActiveReportTab(tab.id)}
            className={`reports-tab${activeReportTab === tab.id ? " is-active" : ""}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="reports-error">
          ⚠️ {error}
        </div>
      )}

      {/* Revenue Report */}
      {activeReportTab === "overview" && (
        <>
          <div className="reports-revenue-shell">
            <header className="reports-revenue-header">
              <h2>Revenue Report</h2>
              <button
                type="button"
                className="vr-btn vr-btn-ghost reports-revenue-pdf-button"
                onClick={downloadRevenueReportPdf}
                disabled={revenueReportLoading || !revenueReportData}
              >
                <FileText size={16} />
                Download PDF
              </button>
            </header>
          <section className="reports-revenue-content" aria-label="Revenue report details">
            <div className="reports-revenue-date-filters">
              <label className="reports-revenue-date-field">
                <span>From Date</span>
                <input
                  type="date"
                  value={revenueFromDate}
                  max={revenueToDate || formatDateInput(new Date())}
                  onChange={(event) => {
                    setRevenueFromDate(event.target.value);
                    setRevenueReportError("");
                  }}
                />
              </label>
              <label className="reports-revenue-date-field">
                <span>To Date</span>
                <input
                  type="date"
                  value={revenueToDate}
                  min={revenueFromDate || undefined}
                  max={formatDateInput(new Date())}
                  onChange={(event) => {
                    setRevenueToDate(event.target.value);
                    setRevenueReportError("");
                  }}
                />
              </label>
              <div className="reports-revenue-actions">
                <button
                  type="button"
                  className="reports-revenue-search"
                  disabled={revenueReportLoading}
                  onClick={() => {
                    if (!revenueFromDate || !revenueToDate) {
                      setRevenueReportError("Select both a From Date and a To Date.");
                      return;
                    }
                    if (revenueFromDate > revenueToDate) {
                      setRevenueReportError("From Date cannot be later than To Date.");
                      return;
                    }
                    setRevenueReportError("");
                    setAppliedRevenueRange({ fromDate: revenueFromDate, toDate: revenueToDate });
                  }}
                >
                  <Search size={17} />
                  Search
                </button>
              </div>
            </div>

            {revenueReportError && (
              <div className="reports-revenue-error" role="alert">{revenueReportError}</div>
            )}
            {revenuePdfStatus?.type === "error" && (
              <div className={`reports-vehicle-pdf-status is-${revenuePdfStatus.type}`} role={revenuePdfStatus.type === "error" ? "alert" : "status"}>
                {revenuePdfStatus.message}
              </div>
            )}

            <div className="reports-revenue-summary-grid">
              <article className="reports-revenue-card">
                <span>Total Revenue</span><strong>{revenueReportLoading ? "—" : formatRevenueMoney(revenueSummary?.period)}</strong>
              </article>
              <article className="reports-revenue-card">
                <span>Payments</span><strong>{revenueReportLoading ? "—" : (revenueSummary?.count || 0)}</strong>
              </article>
              <article className="reports-revenue-card">
                <span>Average Daily Revenue</span><strong>{revenueReportLoading ? "—" : formatRevenueMoney(revenueReportData?.days ? (revenueSummary?.period || 0) / revenueReportData.days : 0)}</strong>
              </article>
              <article className="reports-revenue-card">
                <span>Average Payment</span><strong>{revenueReportLoading ? "—" : formatRevenueMoney(revenueSummary?.average)}</strong>
              </article>
            </div>

            <section className="reports-revenue-panel">
              <h3>Revenue per day</h3>
              {revenueReportLoading && <p className="reports-revenue-loading"><Loader2 size={16} /> Loading revenue...</p>}
              <div className="reports-revenue-chart">
                <div className="reports-revenue-y-axis" aria-hidden="true">
                  {revenueAxisTicks.map((tick, index) => <span key={index}>{formatRevenueAxis(tick)}</span>)}
                </div>
                <div className="reports-revenue-plot" role="group" aria-label="Revenue per day chart">
                  <div className="reports-revenue-gridlines" aria-hidden="true">
                    {revenueAxisTicks.map((tick, index) => <span key={index} />)}
                  </div>
                  <div className="reports-revenue-bars">
                    {revenueDaily.map((item) => (
                      <div className="reports-revenue-bar" key={item.date} tabIndex={0} aria-label={`${formatRevenueDay(item.date)}: ${formatRevenueMoney(item.value)}`}>
                        <div className="reports-revenue-bar-fill" style={{ height: `${revenuePeak ? Math.max(2, Number(item.value || 0) / revenuePeak * 100) : 2}%` }}>
                          <span className="reports-revenue-tooltip"><strong>{formatRevenueMoney(item.value)}</strong><small>{formatRevenueDay(item.date)}</small></span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="reports-revenue-chart-axis">
                <span>{revenueDaily.length ? formatRevenueDay(revenueDaily[0].date) : ""}</span>
                <span>{revenueDaily.length ? formatRevenueDay(revenueDaily[revenueDaily.length - 1].date) : ""}</span>
              </div>
            </section>

            <section className="reports-revenue-panel reports-revenue-payments">
              <h3>Payments in selected range</h3>
              {revenueReportLoading ? (
                <p className="reports-revenue-loading"><Loader2 size={16} /> Loading payments...</p>
              ) : revenueTransactions.length === 0 ? (
                <p className="reports-revenue-empty">No payments in this period.</p>
              ) : (
                <div className="reports-revenue-table-wrap" role="region" aria-label="Payments in selected range" tabIndex={0}>
                  <table>
                    <caption>Up to 100 most recent payments within the selected date range</caption>
                    <thead><tr>
                      <th>Paid</th><th>Hotel Branch</th><th>Invoice</th><th>Ticket</th><th>Vehicle</th><th>Valet</th><th>Slot</th><th>Method</th><th>Amount</th>
                    </tr></thead>
                    <tbody>{revenueTransactions.map((payment) => (
                      <tr key={payment.id}>
                        <td>{formatRevenueDateTime(payment.paid_at)}</td>
                        <td>{payment.hotel_name || "General"}</td>
                        <td>{payment.invoice_number || "—"}</td>
                        <td>{payment.ticket_code || "—"}</td>
                        <td>{payment.vehicle_number || "—"}</td>
                        <td>{payment.valet_name || "—"}</td>
                        <td>{payment.parking_slot || "—"}</td>
                        <td>{payment.payment_method || "—"}</td>
                        <td>{formatRevenueMoney(payment.amount)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </section>
          </section>
          </div>

        </>
      )}

      {/* TAB 2: HOTEL-WISE COMPARISON TABLE */}
      {activeReportTab === "hotels" && (
        <div style={{ background: "#fff", borderRadius: "14px", border: "1px solid #e5e7eb", padding: "20px", boxShadow: "0 2px 8px rgba(0,0,0,0.02)" }}>
          <h3 style={{ margin: "0 0 4px 0", fontSize: "16px", fontWeight: "700", color: "#1f2937" }}>
            Hotel Branch Performance & Occupancy Breakdown
          </h3>
          <p style={{ margin: "0 0 16px 0", fontSize: "13px", color: "#6b7280" }}>
            Comparative parking volumes, revenue, and infrastructure utilization across branches.
          </p>

          <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
            <thead>
              <tr style={{ background: "#f8fafc", borderBottom: "2px solid #e2e8f0" }}>
                <th style={{ padding: "12px 14px", fontSize: "12px", fontWeight: "700", color: "#475569" }}>HOTEL BRANCH</th>
                <th style={{ padding: "12px 14px", fontSize: "12px", fontWeight: "700", color: "#475569" }}>TOTAL SLOTS</th>
                <th style={{ padding: "12px 14px", fontSize: "12px", fontWeight: "700", color: "#475569" }}>OCCUPIED</th>
                <th style={{ padding: "12px 14px", fontSize: "12px", fontWeight: "700", color: "#475569" }}>OCCUPANCY %</th>
                <th style={{ padding: "12px 14px", fontSize: "12px", fontWeight: "700", color: "#475569" }}>TOTAL SESSIONS</th>
                <th style={{ padding: "12px 14px", fontSize: "12px", fontWeight: "700", color: "#475569" }}>REVENUE</th>
                <th style={{ padding: "12px 14px", fontSize: "12px", fontWeight: "700", color: "#475569" }}>STAFF COUNT</th>
              </tr>
            </thead>
            <tbody>
              {(!systemReports?.hotelReports || systemReports.hotelReports.length === 0) ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: "center", padding: "30px", color: "#6b7280" }}>
                    No hotel branch metrics available for the selected period.
                  </td>
                </tr>
              ) : (
                systemReports.hotelReports.map((h) => (
                  <tr key={h.hotel_id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ padding: "12px 14px", fontWeight: "600", color: "#42235e", display: "flex", alignItems: "center", gap: "6px" }}>
                      <Building2 size={16} />
                      {h.hotel_name}
                    </td>
                    <td style={{ padding: "12px 14px" }}>{h.totalSlots}</td>
                    <td style={{ padding: "12px 14px" }}>{h.occupiedSlots}</td>
                    <td style={{ padding: "12px 14px" }}>
                      <span style={{
                        padding: "3px 8px",
                        borderRadius: "12px",
                        fontSize: "12px",
                        fontWeight: "600",
                        background: h.occupancyRate > 75 ? "#fee2e2" : h.occupancyRate > 40 ? "#fef3c7" : "#ecfdf5",
                        color: h.occupancyRate > 75 ? "#991b1b" : h.occupancyRate > 40 ? "#92400e" : "#065f46"
                      }}>
                        {h.occupancyRate}%
                      </span>
                    </td>
                    <td style={{ padding: "12px 14px", fontWeight: "600" }}>{h.sessionsCount}</td>
                    <td style={{ padding: "12px 14px", fontWeight: "700", color: "#15803d" }}>
                      ₹{Number(h.revenue || 0).toLocaleString("en-IN")}
                    </td>
                    <td style={{ padding: "12px 14px" }}>{h.staffCount} staff</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: STAFF & VALET PERFORMANCE */}
      {activeReportTab === "valets" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px" }}>
          {/* Valet Performance */}
          <div style={{ background: "#fff", borderRadius: "14px", border: "1px solid #e5e7eb", padding: "20px" }}>
            <h3 style={{ margin: "0 0 4px 0", fontSize: "16px", fontWeight: "700", color: "#1f2937", display: "flex", alignItems: "center", gap: "6px" }}>
              <Award size={18} color="#42235e" />
              Valet Staff Performance
            </h3>
            <p style={{ margin: "0 0 14px 0", fontSize: "12.5px", color: "#6b7280" }}>
              Vehicles parked and completed returns by valet attendants.
            </p>

            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "8px 10px", fontSize: "11.5px", fontWeight: "700", color: "#475569" }}>VALET</th>
                  <th style={{ padding: "8px 10px", fontSize: "11.5px", fontWeight: "700", color: "#475569" }}>HOTEL</th>
                  <th style={{ padding: "8px 10px", fontSize: "11.5px", fontWeight: "700", color: "#475569" }}>PARKED</th>
                  <th style={{ padding: "8px 10px", fontSize: "11.5px", fontWeight: "700", color: "#475569" }}>RETURNS</th>
                  <th style={{ padding: "8px 10px", fontSize: "11.5px", fontWeight: "700", color: "#475569" }}>REVENUE</th>
                </tr>
              </thead>
              <tbody>
                {(!systemReports?.valetPerformance || systemReports.valetPerformance.length === 0) ? (
                  <tr>
                    <td colSpan="5" style={{ textAlign: "center", padding: "24px", color: "#6b7280" }}>
                      No valet activity logged yet.
                    </td>
                  </tr>
                ) : (
                  systemReports.valetPerformance.map((v) => (
                    <tr key={v.valet_id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "10px", fontWeight: "600", fontSize: "13px" }}>{v.name}</td>
                      <td style={{ padding: "10px", fontSize: "12px", color: "#6b7280" }}>{v.hotel_name || "General"}</td>
                      <td style={{ padding: "10px", fontWeight: "600" }}>{v.sessionsHandled}</td>
                      <td style={{ padding: "10px", color: "#15803d", fontWeight: "600" }}>{v.returnsCompleted}</td>
                      <td style={{ padding: "10px", fontWeight: "700" }}>₹{Number(v.revenueCollected || 0).toLocaleString("en-IN")}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Manager Performance */}
          <div style={{ background: "#fff", borderRadius: "14px", border: "1px solid #e5e7eb", padding: "20px" }}>
            <h3 style={{ margin: "0 0 4px 0", fontSize: "16px", fontWeight: "700", color: "#1f2937", display: "flex", alignItems: "center", gap: "6px" }}>
              <ShieldCheck size={18} color="#42235e" />
              Manager Assignments & Coverage
            </h3>
            <p style={{ margin: "0 0 14px 0", fontSize: "12.5px", color: "#6b7280" }}>
              Active managers and their hotel floor supervision.
            </p>

            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  <th style={{ padding: "8px 10px", fontSize: "11.5px", fontWeight: "700", color: "#475569" }}>MANAGER</th>
                  <th style={{ padding: "8px 10px", fontSize: "11.5px", fontWeight: "700", color: "#475569" }}>EMAIL</th>
                  <th style={{ padding: "8px 10px", fontSize: "11.5px", fontWeight: "700", color: "#475569" }}>HOTEL BRANCH</th>
                  <th style={{ padding: "8px 10px", fontSize: "11.5px", fontWeight: "700", color: "#475569" }}>ASSIGNED FLOOR</th>
                </tr>
              </thead>
              <tbody>
                {(!systemReports?.managerPerformance || systemReports.managerPerformance.length === 0) ? (
                  <tr>
                    <td colSpan="4" style={{ textAlign: "center", padding: "24px", color: "#6b7280" }}>
                      No manager assignments found.
                    </td>
                  </tr>
                ) : (
                  systemReports.managerPerformance.map((m) => (
                    <tr key={m.manager_id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                      <td style={{ padding: "10px", fontWeight: "600", fontSize: "13px" }}>{m.name}</td>
                      <td style={{ padding: "10px", fontSize: "12px", color: "#6b7280" }}>{m.email}</td>
                      <td style={{ padding: "10px", fontWeight: "600", color: "#42235e" }}>{m.hotel_name || "General"}</td>
                      <td style={{ padding: "10px", fontSize: "12.5px" }}>{m.floor_name || "All Floors"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Car Report: vehicle categories */}
      {activeReportTab === "vehicles" && (
        <div className="reports-vehicle-tab">
          <div className="reports-vehicle-tab-header">
            <h3 style={{ margin: 0, fontSize: "16px", fontWeight: "700", color: "#1f2937" }}>
              Car Report
            </h3>
            <button
              type="button"
              className="vr-btn vr-btn-ghost"
              onClick={downloadVehicleReportPdf}
              disabled={loading}
            >
              <FileText size={16} />
              Download PDF
            </button>
          </div>
          {vehiclePdfStatus && (
            <div className={`reports-vehicle-pdf-status is-${vehiclePdfStatus.type}`} role={vehiclePdfStatus.type === "error" ? "alert" : "status"}>
              {vehiclePdfStatus.message}
            </div>
          )}

          <section className="reports-vehicle-incident-summary" aria-label="Vehicle incident summary">
            <div className="reports-vehicle-incident-icon"><AlertCircle size={21} /></div>
            <div className="reports-vehicle-incident-content">
              <div className="reports-vehicle-incident-title">
                <h4>Vehicle Incidents</h4>
                <strong>{vehicleIncidentsLoading ? "—" : vehicleIncidentsError ? "—" : vehicleLinkedIncidents.length}</strong>
              </div>
              {vehicleIncidentsError ? (
                <p role="alert">Incident counts are currently unavailable.</p>
              ) : (
                <div className="reports-vehicle-incident-statuses" aria-label="Incident statuses">
                  <span>Open <strong>{vehicleIncidentsLoading ? "—" : vehicleIncidentStatusCounts.open}</strong></span>
                  <span>In Review <strong>{vehicleIncidentsLoading ? "—" : vehicleIncidentStatusCounts.in_review}</strong></span>
                  <span>Resolved <strong>{vehicleIncidentsLoading ? "—" : vehicleIncidentStatusCounts.resolved}</strong></span>
                  <span>Closed <strong>{vehicleIncidentsLoading ? "—" : vehicleIncidentStatusCounts.closed}</strong></span>
                </div>
              )}
            </div>
          </section>

        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "20px" }}>
          {/* Vehicle Categories */}
          <div style={{ background: "#fff", borderRadius: "14px", border: "1px solid #e5e7eb", padding: "20px" }}>
            <h3 style={{ margin: "0 0 4px 0", fontSize: "16px", fontWeight: "700", color: "#1f2937", display: "flex", alignItems: "center", gap: "6px" }}>
              <Car size={18} color="#42235e" />
              Visiting Vehicle Categories
            </h3>
            <p style={{ margin: "0 0 16px 0", fontSize: "12.5px", color: "#6b7280" }}>
              Vehicle counts by category across the selected branch.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {(!systemReports?.vehicleCategories || systemReports.vehicleCategories.length === 0) ? (
                <div style={{ padding: "20px", textAlign: "center", color: "#6b7280" }}>
                  No vehicle category records available.
                </div>
              ) : (
                systemReports.vehicleCategories.map((cat) => (
                  <div key={cat.category} style={{ background: "#fafafa", padding: "12px", borderRadius: "10px", border: "1px solid #f0f0f0" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
                      <span style={{ fontWeight: "700", fontSize: "13px", color: "#1f2937" }}>{cat.category}</span>
                      <span style={{ fontSize: "12.5px", fontWeight: "600", color: "#42235e" }}>{cat.count} vehicles ({cat.percentage}%)</span>
                    </div>
                    <div style={{ width: "100%", height: "7px", background: "#f3f4f6", borderRadius: "4px", overflow: "hidden" }}>
                      <div style={{ width: `${cat.percentage}%`, height: "100%", background: "#42235e", borderRadius: "4px" }} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>
        </div>
      )}
      {activeReportTab === "valetReport" && (
        <ValetReport selectedHotel={selectedHotel} refreshKey={subTabRefreshKey} />
      )}

      {activeReportTab === "managerReport" && (
        <ManagerReport selectedHotel={selectedHotel} hotels={hotels} refreshKey={subTabRefreshKey} managerView={isManager} />
      )}
    </div>
  );
}

export default Reports;
