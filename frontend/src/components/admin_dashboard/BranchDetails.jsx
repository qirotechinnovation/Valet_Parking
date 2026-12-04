import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Calendar,
  Car,
  CheckCircle2,
  Clock3,
  Layers,
  Mail,
  MapPin,
  RefreshCw,
  ShieldAlert,
  User,
  Users,
  CarFront,
  ChevronRight,
} from "lucide-react";
import { getBuildingById } from "../../api/areaApi";
import { getParkingSlots } from "../../api/parkingApi";
import { getApiBaseUrl } from "../../api/apiConfig";
import "./BranchDetails.css";

const getHotelImageUrl = (imagePath) => {
  const raw = String(imagePath || "").trim();
  if (!raw || raw === "null" || raw === "undefined") return "";
  if (/^https?:\/\//i.test(raw) || raw.startsWith("data:")) return raw;
  return `${getApiBaseUrl()}${raw.startsWith("/") ? "" : "/"}${raw}`;
};

const ROLE_DISPLAY_NAMES = {
  super_admin: "Super Admin",
  manager: "Manager",
  parking_admin: "Parking Admin",
  valet: "Valet",
  valet_attendant: "Valet Attendant",
  reception_security: "Reception / Security",
  cashier: "Cashier",
  customer: "Customer",
};

export default function BranchDetails({ branchId, initialBranch, onBack, fontScopeClass = "" }) {
  const [branch, setBranch] = useState(initialBranch || null);
  const [loading, setLoading] = useState(!initialBranch?.floors);
  const [error, setError] = useState("");
  const [occupiedSlots, setOccupiedSlots] = useState([]);
  const [showAllOccupied, setShowAllOccupied] = useState(false);
  const [hotelImageFailed, setHotelImageFailed] = useState(false);

  const loadDetails = async () => {
    if (!branchId) return;
    try {
      setLoading(true);
      setError("");

      const [branchRes, slotsRes] = await Promise.allSettled([
        getBuildingById(branchId),
        getParkingSlots({ hotelId: branchId }),
      ]);

      if (branchRes.status === "fulfilled" && branchRes.value?.success && branchRes.value.branch) {
        setBranch(branchRes.value.branch);
      } else if (branchRes.status === "rejected") {
        throw new Error(branchRes.reason?.message || "Failed to load branch details.");
      }

      if (slotsRes.status === "fulfilled" && slotsRes.value?.slots) {
        const rawSlots = Array.isArray(slotsRes.value.slots) ? slotsRes.value.slots : [];
        const occ = rawSlots.filter(
          (s) => String(s.status || "").toLowerCase() === "occupied" || Boolean(s.assigned_vehicle)
        );
        setOccupiedSlots(occ);
      }
    } catch (err) {
      console.error("Error fetching branch details:", err);
      setError(err?.message || "Failed to load branch details.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetails();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId]);

  const summary = branch?.summary || {
    total_levels: branch?.floors_count ?? (branch?.floors?.length || 0),
    total_slots: branch?.slots_count ?? 0,
    available_slots: branch?.available_slots ?? 0,
    occupied_slots: branch?.occupied_slots ?? 0,
    total_staff: branch?.total_staff ?? (branch?.staff?.length || 0),
  };

  const isInactive = String(branch?.status || "active").toLowerCase() === "inactive";
  const hotelImageUrl = getHotelImageUrl(
    branch?.image_url || branch?.building_image_url || branch?.photo_url || branch?.image
  );

  const rawAddress = branch?.display_address || branch?.address || "";
  const locationName = branch?.location || "Not specified";
  const manager = branch?.manager || null;

  useEffect(() => {
    setHotelImageFailed(false);
  }, [hotelImageUrl]);

  return (
    <div className={`branch-details-page ${fontScopeClass}`}>
      {/* Top action header with Back button */}
      <div className="branch-details-header">
        <button
          type="button"
          className="branch-details-back-btn"
          onClick={onBack}
        >
          <ArrowLeft size={16} />
          <span>Back to Infrastructure</span>
        </button>
      </div>

      {error && (
        <div className="branch-details-alert error">
          <ShieldAlert size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading && !branch ? (
        <div className="branch-details-loading">
          <RefreshCw size={28} className="spin" />
          <p>Loading branch details...</p>
        </div>
      ) : !branch ? (
        <div className="branch-details-empty">
          <Building2 size={36} />
          <h3>Branch Information Unavailable</h3>
          <p>Could not locate records for this hotel branch.</p>
          <button type="button" className="branch-details-back-btn" onClick={onBack}>
            Return to List
          </button>
        </div>
      ) : (
        <div className="branch-details-body">
          {/* SECTION A: BRANCH OVERVIEW */}
          <section className="branch-section branch-overview-card">
            <div className="branch-overview-hero">
              <div className={`branch-overview-icon ${hotelImageUrl && !hotelImageFailed ? "has-hotel-image" : ""}`}>
                {hotelImageUrl && !hotelImageFailed ? (
                  <img
                    src={hotelImageUrl}
                    alt={`${branch.building_name} hotel`}
                    onError={() => setHotelImageFailed(true)}
                  />
                ) : (
                  <Building2 size={32} />
                )}
              </div>
              <div className="branch-overview-title-block">
                <div className="branch-tag-row">
                  <span className="branch-eyebrow">HOTEL BRANCH OVERVIEW</span>
                  <span className={`branch-status-badge ${isInactive ? "inactive" : "active"}`}>
                    <span className="status-dot" />
                    {isInactive ? "Inactive" : "Active"}
                  </span>
                </div>
                <h2>{branch.building_name}</h2>
                <div className="branch-id-row">
                  <span className="branch-id-label">Branch ID:</span>
                  <code className="branch-id-code">{branch.id}</code>
                </div>
              </div>
            </div>

            <div className="branch-gold-divider" />

            <div className="branch-overview-grid">
              <div className="branch-overview-item">
                <div className="item-icon"><User size={18} /></div>
                <div className="item-copy">
                  <label>Branch Manager</label>
                  <strong>{manager?.name || "No Manager Assigned"}</strong>
                </div>
              </div>

              <div className="branch-overview-item">
                <div className="item-icon"><Mail size={18} /></div>
                <div className="item-copy">
                  <label>Manager Email</label>
                  <span>{manager?.email || "—"}</span>
                </div>
              </div>

              <div className="branch-overview-item">
                <div className="item-icon"><MapPin size={18} /></div>
                <div className="item-copy">
                  <label>City / Location</label>
                  <strong>{locationName}</strong>
                </div>
              </div>

              <div className="branch-overview-item">
                <div className="item-icon"><Calendar size={18} /></div>
                <div className="item-copy">
                  <label>Created Date</label>
                  <span>
                    {branch.created_at
                      ? new Date(branch.created_at).toLocaleDateString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })
                      : "—"}
                  </span>
                </div>
              </div>
            </div>

            <div className="branch-address-banner">
              <MapPin size={16} />
              <div>
                <strong>Full Address:</strong>
                <span>{rawAddress || "Address not provided"}</span>
              </div>
            </div>
          </section>

          {/* SECTION B: INFRASTRUCTURE SUMMARY CARDS */}
          <section className="branch-section">
            <div className="branch-section-heading">
              <div className="heading-accent" />
              <h3>Infrastructure Summary</h3>
            </div>

            <div className="branch-summary-grid">
              <div className="branch-stat-card">
                <div className="stat-icon-wrap levels">
                  <Layers size={22} />
                </div>
                <div className="stat-copy">
                  <span className="stat-label">Total Levels</span>
                  <strong className="stat-value">{summary.total_levels}</strong>
                </div>
              </div>

              <div className="branch-stat-card">
                <div className="stat-icon-wrap total-slots">
                  <Car size={22} />
                </div>
                <div className="stat-copy">
                  <span className="stat-label">Total Parking Slots</span>
                  <strong className="stat-value">{summary.total_slots}</strong>
                </div>
              </div>

              <div className="branch-stat-card">
                <div className="stat-icon-wrap available">
                  <CheckCircle2 size={22} />
                </div>
                <div className="stat-copy">
                  <span className="stat-label">Available Slots</span>
                  <strong className="stat-value available">{summary.available_slots}</strong>
                </div>
              </div>

              <div className="branch-stat-card">
                <div className="stat-icon-wrap occupied">
                  <Clock3 size={22} />
                </div>
                <div className="stat-copy">
                  <span className="stat-label">Occupied Slots</span>
                  <strong className="stat-value occupied">{summary.occupied_slots}</strong>
                </div>
              </div>

              <div className="branch-stat-card">
                <div className="stat-icon-wrap staff">
                  <Users size={22} />
                </div>
                <div className="stat-copy">
                  <span className="stat-label">Assigned Staff</span>
                  <strong className="stat-value">{summary.total_staff}</strong>
                </div>
              </div>
            </div>

            {/* OCCUPIED SLOTS SUB-SECTION */}
            <div className="branch-occupied-section">
              <div className="branch-occupied-header">
                <div className="branch-occupied-title">
                  <CarFront size={16} />
                  <h4>Live Occupied Slots</h4>
                  <span className="occupied-count-tag">{occupiedSlots.length} active</span>
                </div>
                {occupiedSlots.length > 4 && (
                  <button
                    type="button"
                    className="branch-view-all-btn"
                    onClick={() => setShowAllOccupied(!showAllOccupied)}
                  >
                    <span>{showAllOccupied ? "Show Less" : `View All (${occupiedSlots.length})`}</span>
                    <ChevronRight size={14} className={showAllOccupied ? "rotate-90" : ""} />
                  </button>
                )}
              </div>

              {occupiedSlots.length === 0 ? (
                <div className="branch-no-occupied-box">
                  <CheckCircle2 size={18} />
                  <span>No Occupied Slots currently at this branch. All bays are available or in maintenance.</span>
                </div>
              ) : (
                <div className="branch-occupied-cards-row">
                  {(showAllOccupied ? occupiedSlots : occupiedSlots.slice(0, 4)).map((slot) => {
                    const vehicleNo = slot.assigned_vehicle || "—";
                    const customerName = slot.customer_name || slot.driver_name || "Guest";
                    const floorLabel = slot.floor_name || (slot.floor_number !== undefined ? `Floor ${slot.floor_number}` : "");

                    return (
                      <div key={slot.id || slot.slot_number} className="branch-occupied-card">
                        <div className="occupied-card-top">
                          <span className="occupied-slot-pill">{slot.slot_number}</span>
                          <span className="occupied-status-badge">
                            <span className="status-dot-pulse" />
                            Occupied
                          </span>
                        </div>

                        <div className="occupied-vehicle-row">
                          <Car size={15} />
                          <strong className="occupied-vehicle-no">{vehicleNo}</strong>
                        </div>

                        <div className="occupied-driver-row">
                          <User size={13} />
                          <span className="occupied-driver-name" title={customerName}>
                            {customerName}
                          </span>
                        </div>

                        {floorLabel && (
                          <div className="occupied-floor-tag">
                            <Layers size={11} />
                            <span>{floorLabel}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* SECTION C: PARKING LEVEL DETAILS TABLE */}
          <section className="branch-section">
            <div className="branch-section-heading">
              <div className="heading-accent" />
              <h3>Parking Level Details</h3>
              <span className="heading-badge">{branch.floors?.length || 0} Levels</span>
            </div>

            <div className="branch-table-container">
              <table className="branch-data-table">
                <thead>
                  <tr>
                    <th>Level Name</th>
                    <th>Floor #</th>
                    <th>Total Slots</th>
                    <th>Available Slots</th>
                    <th>Occupied Slots</th>
                    <th>Level Status</th>
                  </tr>
                </thead>
                <tbody>
                  {!branch.floors || branch.floors.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="table-empty-cell">
                        No parking levels configured for this branch yet.
                      </td>
                    </tr>
                  ) : (
                    branch.floors.map((fl) => {
                      const levelInactive = String(fl.status || "active").toLowerCase() === "inactive";
                      return (
                        <tr key={fl.id}>
                          <td>
                            <div className="level-name-cell">
                              <Layers size={16} />
                              <strong>{fl.floor_name}</strong>
                            </div>
                          </td>
                          <td>
                            <span className="floor-number-pill">
                              {fl.floor_number ?? "0"}
                            </span>
                          </td>
                          <td>
                            <strong>{fl.total_slots ?? 0}</strong>
                          </td>
                          <td>
                            <span className="slot-badge available">
                              {fl.available_slots ?? 0}
                            </span>
                          </td>
                          <td>
                            <span className="slot-badge occupied">
                              {fl.occupied_slots ?? 0}
                            </span>
                          </td>
                          <td>
                            <span className={`branch-status-badge small ${levelInactive ? "inactive" : "active"}`}>
                              <span className="status-dot" />
                              {levelInactive ? "Inactive" : "Active"}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* SECTION D: ASSIGNED STAFF DETAILS TABLE */}
          <section className="branch-section">
            <div className="branch-section-heading">
              <div className="heading-accent" />
              <h3>Assigned Staff Details</h3>
              <span className="heading-badge">{branch.staff?.length || 0} Members</span>
            </div>

            <div className="branch-table-container">
              <table className="branch-data-table">
                <thead>
                  <tr>
                    <th>Staff Name</th>
                    <th>Role</th>
                    <th>Email</th>
                    <th>Phone Number</th>
                    <th>Availability</th>
                    <th>Account Status</th>
                  </tr>
                </thead>
                <tbody>
                  {!branch.staff || branch.staff.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="table-empty-cell">
                        No staff members assigned to this hotel branch yet.
                      </td>
                    </tr>
                  ) : (
                    branch.staff.map((st) => {
                      const isUserInactive = st.is_active === false;
                      const isAssignmentActive = st.assignment_active !== false;
                      const roleDisplay = ROLE_DISPLAY_NAMES[st.role] || st.role || "Staff";
                      return (
                        <tr key={st.id}>
                          <td>
                            <div className="staff-name-cell">
                              <div className="staff-avatar-circle">
                                {(st.name || "U").charAt(0).toUpperCase()}
                              </div>
                              <strong>{st.name || "Unknown"}</strong>
                            </div>
                          </td>
                          <td>
                            <span className="staff-role-pill">{roleDisplay}</span>
                          </td>
                          <td>
                            <span className="staff-email-text">{st.email || "—"}</span>
                          </td>
                          <td>
                            <span className="staff-phone-text">{st.phone || "—"}</span>
                          </td>
                          <td>
                            <span className={`branch-status-badge small ${isAssignmentActive ? "active" : "inactive"}`}>
                              <span className="status-dot" />
                              {isAssignmentActive ? "Assigned" : "Unassigned"}
                            </span>
                          </td>
                          <td>
                            <span className={`branch-status-badge small ${!isUserInactive ? "active" : "inactive"}`}>
                              <span className="status-dot" />
                              {!isUserInactive ? "Active" : "Inactive"}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
