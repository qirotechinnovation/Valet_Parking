import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Download,
  FileText,
  FileSpreadsheet,
  Filter,
  RefreshCw,
  RotateCcw,
  ChevronDown,
  Check,
} from "lucide-react";

import {
  getReportValets,
  getValetReport,
  exportValetReport,
} from "../../api/reportApi";

import "./css/ValetReport.css";

const STATUS_OPTIONS = [
  { value: "checked_in", label: "Checked In" },
  { value: "parked", label: "Parked" },
  { value: "retrieval_requested", label: "Retrieval Requested" },
  { value: "retrieving", label: "Retrieving" },
  { value: "ready_for_pickup", label: "Ready For Pickup" },
  { value: "returned_completed", label: "Returned" },
];

const PAGE_SIZE = 25;

const toInputDate = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const last7DaysRange = () => {
  const today = new Date();
  const start = new Date(today);
  start.setDate(today.getDate() - 6);
  return { from: toInputDate(start), to: toInputDate(today) };
};

const formatMoney = (value) =>
  `Rs. ${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDuration = (minutes) => {
  if (minutes == null) return "-";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
};

const triggerDownload = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const StyledSelect = ({ label, options, value, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const onClick = (event) => {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const selectedOption = options.find((option) => option.value === value);

  return (
    <div className="vr-field" ref={ref}>
      <label>{label}</label>
      <button
        type="button"
        className={`vr-select-btn${open ? " is-open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((isOpen) => !isOpen)}
      >
        <span>{selectedOption?.label || "Select an option"}</span>
        <ChevronDown size={16} className={open ? "vr-select-chevron is-open" : "vr-select-chevron"} />
      </button>
      {open && (
        <div className="vr-select-menu" role="listbox" aria-label={label}>
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <button
                key={option.value || "all"}
                type="button"
                role="option"
                aria-selected={selected}
                className={`vr-select-option${selected ? " is-selected" : ""}`}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              >
                <span>{option.label}</span>
                {selected && <Check size={15} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/* Dropdown with checkboxes. `value` = [] means "everything". */
const MultiSelect = ({
  label,
  allLabel,
  options,
  value,
  onChange,
  searchable = false,
  summaryLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const ref = useRef(null);

  useEffect(() => {
    const onClick = (event) => {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  useEffect(() => {
    if (value.length > 1) onChange([value[value.length - 1]]);
  }, [value, onChange]);

  const visible = term.trim()
    ? options.filter((o) => o.label.toLowerCase().includes(term.trim().toLowerCase()))
    : options;

  const toggle = (id) => {
    onChange([id]);
    setTerm("");
    setOpen(false);
  };

  const selectAll = () => {
    onChange([]);
    setTerm("");
    setOpen(false);
  };

  const text =
    value.length === 0
      ? allLabel
      : value.length === 1
      ? options.find((o) => o.value === value[0])?.label || `1 ${summaryLabel}`
      : `${value.length} ${summaryLabel} selected`;

  return (
    <div className="vr-field" ref={ref}>
      <label>{label}</label>
      <button type="button" className="vr-select-btn" onClick={() => setOpen((o) => !o)}>
        <span>{text}</span>
        <ChevronDown size={16} />
      </button>

      {open && (
        <div className="vr-menu">
          {searchable && (
            <input
              type="text"
              placeholder={`Search ${summaryLabel}...`}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          )}
          <label className="vr-check">
            <input type="checkbox" checked={value.length === 0} onChange={selectAll} />
            {allLabel}
          </label>
          <div className="vr-menu-list">
            {visible.map((option) => (
              <label key={option.value} className="vr-check">
                <input
                  type="checkbox"
                  checked={value[0] === option.value}
                  onChange={() => toggle(option.value)}
                />
                {option.label}
              </label>
            ))}
            {visible.length === 0 && <p className="vr-menu-empty">Nothing found.</p>}
          </div>
        </div>
      )}
    </div>
  );
};

const ValetReport = ({ selectedHotel = "all", refreshKey = 0 }) => {
  const initialRange = last7DaysRange();

  const [valets, setValets] = useState([]);
  const [selectedValets, setSelectedValets] = useState([]); // [] = all valets

  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);
  const [dateField, setDateField] = useState("all");
  const [statuses, setStatuses] = useState([]);
  const [parkingType, setParkingType] = useState("");
  const [paymentStatus, setPaymentStatus] = useState("");

  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState("");
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const reportAbortRef = useRef(null);
  const reportRequestId = useRef(0);

  // Load the valet list for the selected branch.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const params = selectedHotel && selectedHotel !== "all" ? { hotelId: selectedHotel } : {};
    getReportValets(params, { signal: controller.signal })
      .then((response) => {
        if (active && response?.success) {
          const nextValets = response.valets || [];
          setValets(nextValets);
          setSelectedValets((prev) =>
            prev.filter((id) => nextValets.some((v) => v.id === id))
          );
        }
      })
      .catch((err) => {
        if (active && err?.name !== "AbortError") setError(err.message);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [selectedHotel, refreshKey]);

  const buildFilters = useCallback(
    () => ({
      hotelId: selectedHotel && selectedHotel !== "all" ? selectedHotel : "",
      valet_ids: selectedValets,
      date_from: dateFrom ? new Date(`${dateFrom}T00:00:00`).toISOString() : "",
      date_to: dateTo ? new Date(`${dateTo}T23:59:59.999`).toISOString() : "",
      date_field: dateField,
      status: statuses,
      parking_type: parkingType,
      payment_status: paymentStatus,
      tz_offset: -new Date().getTimezoneOffset(),
    }),
    [selectedHotel, selectedValets, dateFrom, dateTo, dateField, statuses, parkingType, paymentStatus]
  );

  const generate = useCallback(async () => {
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError("The 'From' date must not be after the 'To' date.");
      return;
    }

    reportAbortRef.current?.abort();
    const controller = new AbortController();
    reportAbortRef.current = controller;
    const requestId = ++reportRequestId.current;

    try {
      setLoading(true);
      setError("");

      const response = await getValetReport(buildFilters(), { signal: controller.signal });
      if (controller.signal.aborted || requestId !== reportRequestId.current) return;

      if (!response?.success) {
        throw new Error(response?.message || "Failed to generate the report.");
      }

      setReport(response);
      setPage(1);
    } catch (err) {
      if (err?.name !== "AbortError" && requestId === reportRequestId.current) {
        setError(err.message || "Failed to generate the report.");
      }
    } finally {
      if (!controller.signal.aborted && requestId === reportRequestId.current) {
        setLoading(false);
      }
    }
  }, [buildFilters, dateFrom, dateTo]);

  // Reload whenever branch or refreshKey changes.
  useEffect(() => {
    generate();
    return () => {
      reportAbortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedHotel, refreshKey]);

  const download = async (format) => {
    try {
      setDownloading(format);
      setError("");

      const blob = await exportValetReport(buildFilters(), format);
      triggerDownload(blob, `valet-report-${toInputDate(new Date())}.${format}`);
    } catch (err) {
      setError(err.message || "Failed to download the report.");
    } finally {
      setDownloading("");
    }
  };

  const resetFilters = () => {
    const range = last7DaysRange();
    setSelectedValets([]);
    setDateFrom(range.from);
    setDateTo(range.to);
    setDateField("all");
    setStatuses([]);
    setParkingType("");
    setPaymentStatus("");
  };

  const valetOptions = useMemo(
    () =>
      valets.map((v) => ({
        value: v.id,
        label: v.is_active === false ? `${v.name} (inactive)` : v.name,
      })),
    [valets]
  );

  const rows = report?.rows || [];
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const summary = report?.summary;

  return (
    <section className="valet-report">
      <header className="vr-header">
        <div>
          <h2>Valet Report</h2>
        </div>

        <div className="vr-actions">
          <button
            type="button"
            className="vr-btn vr-btn-ghost"
            onClick={() => download("csv")}
            disabled={!!downloading || loading}
          >
            <FileSpreadsheet size={16} />
            {downloading === "csv" ? "Preparing..." : "Download CSV"}
          </button>
          <button
            type="button"
            className="vr-btn vr-btn-ghost"
            onClick={() => download("pdf")}
            disabled={!!downloading || loading}
          >
            <FileText size={16} />
            {downloading === "pdf" ? "Preparing..." : "Download PDF"}
          </button>
        </div>
      </header>

      {/* ---------------------------- FILTERS ---------------------------- */}
      <div className="vr-filters vr-filters-primary vr-filters-no-period">
        <MultiSelect
          label="Valet"
          allLabel="All valets"
          summaryLabel="valets"
          options={valetOptions}
          value={selectedValets}
          onChange={setSelectedValets}
          searchable
        />

        <MultiSelect
          label="Status"
          allLabel="All statuses"
          summaryLabel="statuses"
          options={STATUS_OPTIONS}
          value={statuses}
          onChange={setStatuses}
        />
      </div>

      <div className="vr-filters vr-filters-dates">
        <div className="vr-field">
          <label>From</label>
          <input
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => setDateFrom(e.target.value)}
          />
        </div>
        <div className="vr-field">
          <label>To</label>
          <input
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => setDateTo(e.target.value)}
          />
        </div>
      </div>

      <div className="vr-filters vr-filters-secondary">
          <StyledSelect
            label="Date based on"
            options={[
              { value: "all", label: "All" },
              { value: "checked_in_at", label: "Check-in date" },
              { value: "completed_at", label: "Return date" },
            ]}
            value={dateField}
            onChange={setDateField}
          />

          <StyledSelect
            label="Parking type"
            options={[
              { value: "", label: "All" },
              { value: "valet", label: "Valet" },
              { value: "self", label: "Self" },
            ]}
            value={parkingType}
            onChange={setParkingType}
          />

          <StyledSelect
            label="Payment"
            options={[
              { value: "", label: "All" },
              { value: "paid", label: "Paid" },
              { value: "none", label: "No payment" },
            ]}
            value={paymentStatus}
            onChange={setPaymentStatus}
          />

      </div>

      <div className="vr-generate-row">
        <button
          type="button"
          className="vr-btn vr-btn-primary"
          onClick={generate}
          disabled={loading}
        >
          {loading ? <RefreshCw size={16} className="vr-spin" /> : <Filter size={16} />}
          {loading ? "Generating..." : "Generate report"}
        </button>
        <button type="button" className="vr-btn vr-btn-ghost" onClick={resetFilters}>
          <RotateCcw size={16} />
          Reset
        </button>
      </div>

      {error && <div className="vr-error">{error}</div>}

      {/* ---------------------------- RESULTS ---------------------------- */}
      {summary && (
        <>
          <div className="vr-cards">
            <div className="vr-card">
              <span>Total sessions</span>
              <strong>{summary.total_sessions}</strong>
            </div>
            <div className="vr-card">
              <span>Completed</span>
              <strong>{summary.completed_sessions}</strong>
            </div>
            <div className="vr-card">
              <span>Active</span>
              <strong>{summary.active_sessions}</strong>
            </div>
            <div className="vr-card">
              <span>Paid revenue</span>
              <strong>{formatMoney(summary.total_revenue)}</strong>
            </div>
            <div className="vr-card">
              <span>Avg. duration</span>
              <strong>{formatDuration(summary.avg_duration_minutes)}</strong>
            </div>
          </div>

          <h3 className="vr-subtitle">Valet Performance Summary</h3>
          <div className="vr-table-wrap">
            <table className="vr-table">
              <thead>
                <tr>
                  <th>Valet</th>
                  <th>Sessions</th>
                  <th>Completed</th>
                  <th>Active</th>
                  <th>Revenue</th>
                  <th>Avg. duration</th>
                </tr>
              </thead>
              <tbody>
                {report.by_valet.map((entry) => (
                  <tr key={entry.valet_id || "unassigned"}>
                    <td>{entry.valet_name}</td>
                    <td>{entry.sessions}</td>
                    <td>{entry.completed}</td>
                    <td>{entry.active}</td>
                    <td>{formatMoney(entry.revenue)}</td>
                    <td>{formatDuration(entry.avg_duration_minutes)}</td>
                  </tr>
                ))}
                {report.by_valet.length === 0 && (
                  <tr>
                    <td colSpan={6} className="vr-empty">
                      No sessions match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <h3 className="vr-subtitle">
            Vehicle Parking Details <small>({rows.length})</small>
          </h3>
          <div className="vr-table-wrap">
            <table className="vr-table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Valet</th>
                  <th>Vehicle</th>
                  <th>Customer</th>
                  <th>Slot</th>
                  <th>Status</th>
                  <th>Checked in</th>
                  <th>Returned</th>
                  <th>Duration</th>
                  <th>Payment</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.ticket_code}</td>
                    <td>{row.valet_name}</td>
                    <td>{row.vehicle_number || "-"}</td>
                    <td>{row.customer_name || "-"}</td>
                    <td>{row.parking_slot || "-"}</td>
                    <td>
                      <span className={`vr-status vr-status-${row.status}`}>
                        {row.status_label}
                      </span>
                    </td>
                    <td>{row.checked_in_display || "-"}</td>
                    <td>{row.completed_display || "-"}</td>
                    <td>{row.duration_display || "-"}</td>
                    <td>
                      <span className={`vr-pay vr-pay-${row.payment_status}`}>
                        {row.payment_status}
                      </span>
                    </td>
                    <td>{formatMoney(row.amount)}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={11} className="vr-empty">
                      No sessions match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {rows.length > PAGE_SIZE && (
            <div className="vr-pager">
              <button
                type="button"
                className="vr-btn vr-btn-ghost"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </button>
              <span>
                Page {page} of {pageCount}
              </span>
              <button
                type="button"
                className="vr-btn vr-btn-ghost"
                disabled={page >= pageCount}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          )}

          <p className="vr-footnote">
            <Download size={13} /> CSV and PDF downloads include every matching session,
            not only the page shown above.
          </p>
        </>
      )}
    </section>
  );
};

export default ValetReport;
