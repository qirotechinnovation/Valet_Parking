import React, { useEffect, useState, useCallback, useRef } from "react";
import { RefreshCw, Search, Clock, CheckCircle2, ArrowRight, Check, ChevronDown } from "lucide-react";
import {
  getRetrievalRequests,
  startRetrieval,
  markReadyForPickup,
  completeReturn,
} from "../../api/parkingApi";
import { useRealtimeSync } from "../../hooks/useRealtimeSync";
import "./css/RetrievalRequests.css";

const RetrievalRequests = () => {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(null);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const [message, setMessage] = useState("");
  const statusDropdownRef = useRef(null);

  const statusOptions = [
    { value: "all", label: "All Active Requests" },
    { value: "retrieval_requested", label: "Requested" },
    { value: "retrieving", label: "In Retrieval" },
    { value: "ready_for_pickup", label: "Ready for Pickup" },
  ];

  useEffect(() => {
    if (!isStatusDropdownOpen) return undefined;

    const handlePointerDown = (event) => {
      if (!statusDropdownRef.current?.contains(event.target)) {
        setIsStatusDropdownOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setIsStatusDropdownOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isStatusDropdownOpen]);

  const fetchRequests = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError("");

      const params = {};
      if (statusFilter !== "all") {
        params.status = statusFilter;
      }
      if (searchTerm.trim()) {
        params.search = searchTerm.trim();
      }

      const response = await getRetrievalRequests(params);
      if (response && response.success) {
        setRequests(response.requests || []);
      } else {
        throw new Error(response?.message || "Failed to load retrieval requests.");
      }
    } catch (err) {
      console.error("Fetch retrieval requests error:", err);
      if (!silent) setError(err.message || "Failed to load retrieval requests.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [statusFilter, searchTerm]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  useRealtimeSync({
    tables: ["parking_sessions", "parking_slots"],
    onUpdate: () => {
      fetchRequests(true);
    },
    interval: 3500,
  });

  const handleAction = async (id, actionFn, successText) => {
    try {
      setActionLoading(id);
      setError("");
      const response = await actionFn(id);
      if (response && response.success) {
        setMessage(successText);
        setTimeout(() => setMessage(""), 3000);
        await fetchRequests();
      } else {
        throw new Error(response?.message || "Action failed.");
      }
    } catch (err) {
      console.error("Action error:", err);
      setError(err.message || "Failed to process request.");
    } finally {
      setActionLoading(null);
    }
  };

  const getDisplayStatus = (status) => {
    switch (status) {
      case "retrieval_requested":
        return { label: "Requested", className: "requested" };
      case "retrieving":
        return { label: "In Retrieval", className: "in-retrieval" };
      case "ready_for_pickup":
        return { label: "Ready", className: "ready" };
      case "returned_completed":
        return { label: "Completed", className: "completed" };
      default:
        return { label: status || "Unknown", className: "requested" };
    }
  };

  const formatTime = (isoString) => {
    if (!isoString) return "N/A";
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return "N/A";
    return d.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  };

  return (
    <div className="retrievals-container">
      <div className="retrievals-header">
        <div className="retrievals-heading">
          <span className="retrievals-title-accent" aria-hidden="true" />
          <h1 className="admin-page-title">Retrieval Requests</h1>
        </div>
        <button
          className="retrievals-refresh-btn"
          onClick={fetchRequests}
          disabled={loading}
        >
          <RefreshCw size={14} className={loading ? "refresh-spinning" : ""} />
          <span>{loading ? "Refreshing..." : "Refresh"}</span>
        </button>
      </div>

      {message && (
        <div className="retrievals-message retrievals-message--success">
          ✓ {message}
        </div>
      )}

      {error && (
        <div className="retrievals-message retrievals-message--error">
          ⚠️ {error}
        </div>
      )}

      <div className="retrievals-controls">
        <label className="retrievals-search">
          <Search size={17} className="retrievals-search-icon" aria-hidden="true" />
          <input
            type="text"
            className="retrievals-search-input"
            placeholder="Search license plate, customer, slot, valet..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </label>

        <div className="retrievals-filter-dropdown" ref={statusDropdownRef}>
          <button
            type="button"
            className={`retrievals-filter-trigger${isStatusDropdownOpen ? " is-open" : ""}`}
            aria-haspopup="listbox"
            aria-expanded={isStatusDropdownOpen}
            onClick={() => setIsStatusDropdownOpen((open) => !open)}
          >
            <span>{statusOptions.find((option) => option.value === statusFilter)?.label || "All Active Requests"}</span>
            <ChevronDown size={17} aria-hidden="true" />
          </button>
          {isStatusDropdownOpen && (
            <div className="retrievals-filter-menu" role="listbox" aria-label="Filter retrieval requests by status">
              {statusOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={statusFilter === option.value}
                  className={`retrievals-filter-option${statusFilter === option.value ? " is-selected" : ""}`}
                  onClick={() => {
                    setStatusFilter(option.value);
                    setIsStatusDropdownOpen(false);
                  }}
                >
                  <span>{option.label}</span>
                  {statusFilter === option.value && <Check size={16} aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="retrievals-card">
        {loading && requests.length === 0 ? (
          <div className="retrievals-loading">
            <RefreshCw size={25} className="refresh-spinning" aria-hidden="true" />
            <span>Loading retrieval requests...</span>
          </div>
        ) : requests.length === 0 ? (
          <div className="retrievals-empty-state">
            <span className="retrievals-empty-icon"><Clock size={28} aria-hidden="true" /></span>
            <h2>No active retrieval requests</h2>
            <p>All requested vehicles have been picked up.</p>
          </div>
        ) : (
          <div className="retrievals-table-wrap">
          <table className="retrieval-table">
            <thead>
              <tr>
                <th>Ticket / Vehicle</th>
                <th>Customer</th>
                <th>Slot</th>
                <th>Checked-In / Request</th>
                <th>Assigned Valet</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => {
                const statusInfo = getDisplayStatus(r.status);
                const isItemLoading = actionLoading === r.id;

                return (
                  <tr key={r.id}>
                    <td>
                      <div className="retrievals-vehicle-title">
                        {r.vehicle?.license_plate || "N/A"}
                      </div>
                      <span className="retrievals-ticket">
                        Ticket #{r.ticket_code}
                      </span>
                    </td>
                    <td>
                      <div className="retrievals-customer-title">{r.vehicle?.customer?.name || "N/A"}</div>
                      <div className="retrievals-customer-phone">{r.vehicle?.customer?.phone || ""}</div>
                    </td>
                    <td>
                      <span className="slot-badge">{r.parking_slot || "Unassigned"}</span>
                    </td>
                    <td>{formatTime(r.checked_in_at)}</td>
                    <td>{r.valet?.name || "Unassigned"}</td>
                    <td>
                      <span className={`status-tag ${statusInfo.className}`}>
                        {statusInfo.label}
                      </span>
                    </td>
                    <td>
                      <div className="action-buttons">
                        {r.status === "retrieval_requested" && (
                          <button
                            className="act-btn primary"
                            disabled={isItemLoading}
                            onClick={() => handleAction(r.id, startRetrieval, "Retrieval started.")}
                          >
                            <ArrowRight size={12} style={{ marginRight: "4px", verticalAlign: "middle" }} />
                            Start Retrieval
                          </button>
                        )}
                        {r.status === "retrieving" && (
                          <button
                            className="act-btn amber"
                            disabled={isItemLoading}
                            onClick={() => handleAction(r.id, markReadyForPickup, "Vehicle marked ready.")}
                          >
                            <CheckCircle2 size={12} style={{ marginRight: "4px", verticalAlign: "middle" }} />
                            Mark Ready
                          </button>
                        )}
                        {r.status === "ready_for_pickup" && (
                          <button
                            className="act-btn success"
                            disabled={isItemLoading}
                            onClick={() => handleAction(r.id, completeReturn, "Vehicle return completed.")}
                          >
                            <Check size={12} style={{ marginRight: "4px", verticalAlign: "middle" }} />
                            Complete Return
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default RetrievalRequests;
