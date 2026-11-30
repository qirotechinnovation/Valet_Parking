import React, { useCallback, useEffect, useState } from "react";
import {
  X,
  Search,
  CheckCircle2,
  Upload,
  Trash2,
  Car,
  ParkingSquare,
  AlertCircle,
  Banknote,
  CreditCard,
  Printer,
  UserCheck,
  MessageCircle
} from "lucide-react";
import { openTicketDraft } from "../../utils/whatsappDraft";
import {
  createReceptionSession,
  createVehicleInspection,
  getVehicles,
  uploadInspectionPhoto
} from "../../api/receptionApi";
import "./css/ReceptionDashboard.css";
import "./css/ReceptionVehicleModal.css";
import "./css/CheckInVehicleModal.css";

const MAX_PHOTO_SIZE = 10 * 1024 * 1024;
const MAX_INSPECTION_PHOTOS = 10;

const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp"
];

const ALLOWED_IMAGE_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".webp"
];

const createInspectionPhoto = (file) => ({
  file,
  previewUrl: URL.createObjectURL(file)
});

const CheckInVehicleModal = ({
  onClose,
  onSuccess,
  preselectedVehicle = null
}) => {
  const [vehicleSearch, setVehicleSearch] = useState(
    preselectedVehicle?.license_plate || ""
  );

  const [vehicleId, setVehicleId] = useState(
    preselectedVehicle?.id || ""
  );

  const [selectedVehicle, setSelectedVehicle] = useState(
    preselectedVehicle || null
  );

  const [vehicles, setVehicles] = useState(
    preselectedVehicle ? [preselectedVehicle] : []
  );

  const [vehicleDropdownOpen, setVehicleDropdownOpen] = useState(false);
  const [loadingVehicles, setLoadingVehicles] = useState(false);

  const [parkingType, setParkingType] = useState("valet");

  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [amount, setAmount] = useState("");

  const [loading, setLoading] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(null);

  const [conditionStatus, setConditionStatus] = useState("good");
  const [damageDescription, setDamageDescription] = useState("");
  const [inspectionNotes, setInspectionNotes] = useState("");

  const [inspectionPhotos, setInspectionPhotos] = useState([]);

  const searchVehicles = useCallback(async (q) => {
    try {
      setLoadingVehicles(true);

      const res = await getVehicles(q, { forCheckIn: true });

      if (res && res.success) {
        setVehicles(res.vehicles || []);
        setVehicleDropdownOpen(true);
      }
    } catch (err) {
      console.warn("Search vehicles error:", err);
    } finally {
      setLoadingVehicles(false);
    }
  }, []);

  useEffect(() => {
    if (!preselectedVehicle) {
      searchVehicles("");
    }
  }, [preselectedVehicle, searchVehicles]);

  useEffect(() => {
    return () => {
      inspectionPhotos.forEach(({ previewUrl }) => {
        if (previewUrl) {
          URL.revokeObjectURL(previewUrl);
        }
      });
    };
  }, [inspectionPhotos]);

  const handleVehicleSearch = (e) => {
    const q = e.target.value;

    setVehicleSearch(q);
    setVehicleId("");
    setSelectedVehicle(null);

    searchVehicles(q);
  };

  const selectVehicle = (vehicle) => {
    setVehicleId(vehicle.id);
    setSelectedVehicle(vehicle);
    setVehicleSearch(vehicle.license_plate);
    setVehicleDropdownOpen(false);
  };

  const validateInspectionPhoto = (file) => {
    const extension = `.${file.name
      .split(".")
      .pop()
      ?.toLowerCase()}`;

    const validMimeType = ALLOWED_IMAGE_TYPES.includes(file.type);
    const validExtension =
      ALLOWED_IMAGE_EXTENSIONS.includes(extension);

    if (!validMimeType || !validExtension) {
      return `${file.name}: Only JPEG, PNG and WebP images are allowed.`;
    }

    if (file.size > MAX_PHOTO_SIZE) {
      return `${file.name}: Image size must be 10 MB or smaller.`;
    }

    if (file.size === 0) {
      return `${file.name}: The selected file is empty.`;
    }

    return null;
  };

  const isDuplicatePhoto = (file, currentPhotos) => {
    return currentPhotos.some(
      ({ file: existingFile }) =>
        existingFile.name === file.name &&
        existingFile.size === file.size &&
        existingFile.lastModified === file.lastModified
    );
  };

  const handleInspectionPhotoChange = (event) => {
    const selectedFiles = Array.from(event.target.files || []);

    if (selectedFiles.length === 0) {
      return;
    }

    const validFiles = [];
    const validationErrors = [];
    let remainingPhotoSlots = Math.max(
      0,
      MAX_INSPECTION_PHOTOS - inspectionPhotos.length
    );

    selectedFiles.forEach((file) => {
      const validationError = validateInspectionPhoto(file);

      if (validationError) {
        validationErrors.push(validationError);
        return;
      }

      if (isDuplicatePhoto(file, inspectionPhotos)) {
        validationErrors.push(
          `${file.name}: This photo is already selected.`
        );
        return;
      }

      if (remainingPhotoSlots === 0) {
        validationErrors.push(
          `You can upload a maximum of ${MAX_INSPECTION_PHOTOS} photos.`
        );
        return;
      }

      validFiles.push(file);
      remainingPhotoSlots -= 1;
    });

    if (validationErrors.length > 0) {
      setError(validationErrors.join(" "));
    } else {
      setError("");
    }

    if (validFiles.length > 0) {
      setInspectionPhotos((current) => [
        ...current,
        ...validFiles.map(createInspectionPhoto)
      ]);
    }

    event.target.value = "";
  };

  const removeInspectionPhoto = (indexToRemove) => {
    setInspectionPhotos((current) => {
      const photoToRemove = current[indexToRemove];

      if (photoToRemove?.previewUrl) {
        URL.revokeObjectURL(photoToRemove.previewUrl);
      }

      return current.filter(
        (_, index) => index !== indexToRemove
      );
    });
  };

  const resetInspection = () => {
    setInspectionPhotos((current) => {
      current.forEach(({ previewUrl }) => {
        if (previewUrl) {
          URL.revokeObjectURL(previewUrl);
        }
      });

      return [];
    });

    setConditionStatus("good");
    setDamageDescription("");
    setInspectionNotes("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!vehicleId) {
      setError("Please select a vehicle to check in.");
      return;
    }

    const paidAmount = Number(amount);

    if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
      setError("Please enter the amount collected from the customer.");
      return;
    }

    if (
      conditionStatus === "damaged" &&
      !damageDescription.trim()
    ) {
      setError("Please describe the visible damage.");
      return;
    }

    try {
      setLoading(true);

      let userObj = null;
      try {
        userObj = JSON.parse(localStorage.getItem("user") || "null");
      } catch {}

      const res = await createReceptionSession({
        vehicle_id: vehicleId,
        parking_type: parkingType,
        payment_method: paymentMethod,
        amount: paidAmount,
        hotel_id: userObj?.assigned_hotel_id || undefined,
        branch_name: userObj?.assigned_hotel_name || undefined
      });

      if (!res || !res.success || !res.session?.id) {
        throw new Error(
          res?.message || "Failed to check in vehicle."
        );
      }

      console.log("INSPECTION PAYLOAD", {
        session_id: res.session?.id,
        vehicle_id: vehicleId,
        inspection_stage: "initial",
        condition_status: conditionStatus,
        damage_description: damageDescription.trim() || undefined,
        inspection_notes: inspectionNotes.trim() || undefined
      });

      const inspectionResponse =
        await createVehicleInspection({
          session_id: res.session?.id,
          vehicle_id: vehicleId,
          inspection_stage: "initial",
          condition_status: conditionStatus,
          damage_description:
            damageDescription.trim() || undefined,
          inspection_notes:
            inspectionNotes.trim() || undefined,
        });


      if (
        !inspectionResponse ||
        !inspectionResponse.success ||
        !inspectionResponse.inspection?.id
      ) {
        throw new Error(
          inspectionResponse?.message ||
          "Vehicle was checked in, but inspection could not be recorded."
        );
      }

      if (inspectionPhotos.length > 0) {
        setUploadingPhotos(true);

        const uploadResults = await Promise.allSettled(
          inspectionPhotos.map(({ file }) =>
            uploadInspectionPhoto(
              inspectionResponse.inspection.id,
              file
            )
          )
        );

        setUploadingPhotos(false);

        const failedUploads = uploadResults.filter(
          (result) => result.status === "rejected"
        );

        if (failedUploads.length > 0) {
          const firstError = failedUploads[0]?.reason;

          throw new Error(
            firstError?.message ||
              `${failedUploads.length} inspection photo${failedUploads.length > 1 ? "s" : ""} could not be uploaded. The session and inspection were created, but please verify the inspection photos.`
          );
        }
      }

      setCreated({
        session: res.session,
        ticket: res.ticket,
        payment: res.payment,
        customer: res.customer || selectedVehicle?.customer || null,
        vehicle: res.vehicle || selectedVehicle || null,
        whatsapp: res.whatsapp,
        valet: res.valet || null,
        valetMessage: res.valet_assignment?.message || ""
      });

      if (onSuccess) {
        onSuccess(res.session);
      }
    } catch (err) {
      console.error("Check-in error:", err);

      setError(
        err?.message ||
        "An error occurred while checking in the vehicle."
      );
    } finally {
      setUploadingPhotos(false);
      setLoading(false);
    }
  };

  const handleCheckInAnother = () => {
    setCreated(null);

    setVehicleSearch("");
    setVehicleId("");
    setSelectedVehicle(null);
    setAmount("");
    setPaymentMethod("cash");

    resetInspection();

    setError("");
  };

  const ticketCode =
    created?.ticket?.ticket_code ||
    created?.session?.ticket_code ||
    "—";

  const handlePrint = () => {
    document.body.classList.add("printing-receipt");

    const cleanup = () => {
      document.body.classList.remove("printing-receipt");
      window.removeEventListener("afterprint", cleanup);
    };

    window.addEventListener("afterprint", cleanup);
    window.print();
  };

  const receiptPayment = created?.payment;
  const receiptAmount = Number(
    receiptPayment?.total_amount ?? amount ?? 0
  );
  const receiptMethod =
    receiptPayment?.payment_method || paymentMethod;
  const receiptEntry = created?.session?.checked_in_at
    ? new Date(created.session.checked_in_at)
    : new Date();

  return (
    <div
      className="reception-modal-overlay"
      onClick={onClose}
    >
      <div
        className="reception-modal check-in-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="reception-modal-header">
          <div>
            <p className="modal-eyebrow">
              VEHICLE CHECK-IN
            </p>

            <h3>Check-In Vehicle</h3>

            <span>
              Create a new parking session
            </span>
          </div>

          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            disabled={loading}
          >
            <X size={18} />
          </button>
        </div>

        {created ? (
          <div className="modal-success-body">
            <div className="modal-success-icon">
              <CheckCircle2 size={40} />
            </div>

            <h4>Vehicle Checked In!</h4>

            <p>
              The parking session and vehicle inspection
              have been recorded successfully.
            </p>

            {created.session?.parking_type === "valet" && (
              created.valet ? (
                <div className="valet-assigned-banner" role="status">
                  <UserCheck size={20} />
                  <div>
                    <span>Assigned valet</span>
                    <strong>{created.valet.name}</strong>
                    {created.valet.phone && <small>{created.valet.phone}</small>}
                  </div>
                </div>
              ) : (
                <div className="valet-assigned-banner valet-assigned-banner--none" role="status">
                  <AlertCircle size={20} />
                  <div>
                    <span>No valet assigned</span>
                    <small>
                      {created.valetMessage ||
                        "Assign a valet from Valet Management."}
                    </small>
                  </div>
                </div>
              )
            )}

            <div className="parking-receipt" id="parking-receipt">
              <div className="parking-receipt-head">
                <Car size={26} />
                <h5>PARKING RECEIPT</h5>
                <p>Valet Parking</p>
              </div>

              <div className="parking-receipt-ticket">
                Ticket# <strong>{ticketCode}</strong>
              </div>

              <div className="parking-receipt-grid">
                <div>
                  <span>Entry Time</span>
                  <strong>
                    {receiptEntry.toLocaleTimeString("en-IN", {
                      hour: "2-digit",
                      minute: "2-digit"
                    })}
                  </strong>
                  <small>
                    {receiptEntry.toLocaleDateString("en-IN")}
                  </small>
                </div>

                <div>
                  <span>Vehicle</span>
                  <strong>
                    {selectedVehicle?.license_plate || "—"}
                  </strong>
                  <small style={{ textTransform: "capitalize" }}>
                    {created.session?.parking_type || parkingType}
                  </small>
                </div>

                <div>
                  <span>Payment Mode</span>
                  <strong style={{ textTransform: "capitalize" }}>
                    {receiptMethod}
                  </strong>
                  <small>
                    {receiptPayment?.invoice_number || ""}
                  </small>
                </div>

                <div>
                  <span>PAID</span>
                  <strong>
                    ₹{receiptAmount.toFixed(2)}
                  </strong>
                  <small>Status: Paid</small>
                </div>
              </div>

              {created.ticket?.qr_code && (
                <img
                  className="parking-receipt-qr"
                  src={created.ticket.qr_code}
                  alt={`QR code for ticket ${ticketCode}`}
                />
              )}

              <p className="parking-receipt-thanks">
                THANK YOU AND DRIVE SAFELY
              </p>
            </div>

            <div style={{ display: "flex", gap: "10px", width: "100%", justifyContent: "center", margin: "14px 0" }}>
              <button
                type="button"
                className="modal-btn-secondary receipt-print-btn"
                onClick={handlePrint}
                style={{ flex: 1 }}
              >
                <Printer size={15} />
                Print Receipt
              </button>

              <button
                type="button"
                className="modal-btn-secondary"
                onClick={() => openTicketDraft({
                  ticket_code: ticketCode,
                  vehicle: created.vehicle || selectedVehicle,
                  customer: created.customer || selectedVehicle?.customer,
                  session: created.session
                })}
                style={{
                  flex: 1,
                  background: "#25D366",
                  color: "#ffffff",
                  border: "none",
                  fontWeight: "600",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "6px",
                  borderRadius: "8px",
                  cursor: "pointer",
                  padding: "10px 14px",
                  fontSize: "0.85rem"
                }}
                title="Send ticket & dashboard link to customer on WhatsApp"
              >
                <MessageCircle size={15} />
                Send WhatsApp
              </button>
            </div>

            <div className="modal-success-info">
              <div>
                <span>Vehicle</span>

                <strong>
                  {selectedVehicle?.license_plate || "—"}
                </strong>
              </div>

              <div>
                <span>Parking Type</span>

                <strong
                  style={{
                    textTransform: "capitalize"
                  }}
                >
                  {created.session?.parking_type || parkingType}
                </strong>
              </div>

              <div>
                <span>Status</span>

                <strong
                  style={{
                    color: "#047857"
                  }}
                >
                  Checked In
                </strong>
              </div>

              <div>
                <span>Inspection</span>

                <strong
                  style={{
                    textTransform: "capitalize"
                  }}
                >
                  {conditionStatus}
                </strong>
              </div>
            </div>

            <div className="modal-footer">
              <button
                className="modal-btn-secondary"
                onClick={onClose}
              >
                Done
              </button>

              <button
                className="modal-btn-primary"
                onClick={handleCheckInAnother}
              >
                Check-In Another
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="modal-form-body"
          >
            {error && (
              <div className="modal-error">
                {error}
              </div>
            )}

            <div className="modal-field vehicle-field">
              <label>
                Vehicle{" "}
                <span className="required">*</span>
              </label>

              <div
                style={{
                  position: "relative"
                }}
              >
                <div className="modal-input-wrap">
                  <Search size={15} />

                  <input
                    value={vehicleSearch}
                    onChange={handleVehicleSearch}
                    onFocus={() =>
                      setVehicleDropdownOpen(true)
                    }
                    onBlur={() => setVehicleDropdownOpen(false)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        setVehicleDropdownOpen(false);
                      }
                    }}
                    placeholder="Search by license plate, make, or model..."
                    disabled={
                      loading ||
                      inspectionPhotos.length >= MAX_INSPECTION_PHOTOS
                    }
                  />
                </div>

                {vehicleDropdownOpen &&
                  vehicles.length > 0 && (
                    <div className="modal-dropdown">
                      {vehicles.map((vehicle) => (
                        <button
                          key={vehicle.id}
                          type="button"
                          className="modal-dropdown-item"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() =>
                            selectVehicle(vehicle)
                          }
                          disabled={
                            loading || Boolean(vehicle.active_session)
                          }
                        >
                          <strong>
                            <span>{vehicle.license_plate}</span>
                            {vehicle.active_session && (
                              <em>Currently checked in</em>
                            )}
                          </strong>

                          <span>
                            {vehicle.make}{" "}
                            {vehicle.model} •{" "}
                            {vehicle.customer?.name || "—"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                {vehicleDropdownOpen &&
                  !loadingVehicles &&
                  vehicles.length === 0 && (
                    <div className="modal-dropdown">
                      <div className="modal-dropdown-empty">
                        No vehicles found. Register a
                        vehicle first.
                      </div>
                    </div>
                  )}
              </div>

              {selectedVehicle && (
                <div className="modal-selected-vehicle">
                  <strong>
                    {selectedVehicle.license_plate}
                  </strong>{" "}
                  — {selectedVehicle.make}{" "}
                  {selectedVehicle.model}
                  {selectedVehicle.color &&
                    ` (${selectedVehicle.color})`}
                  {selectedVehicle.customer &&
                    ` · ${selectedVehicle.customer.name}`}
                </div>
              )}
            </div>

            <div className="modal-field parking-type-field">
              <label>
                Parking Type{" "}
                <span className="required">*</span>
              </label>

              <div className="parking-type-toggle">
                <button
                  type="button"
                  className={`type-btn ${parkingType === "valet"
                    ? "active"
                    : ""
                    }`}
                  onClick={() =>
                    setParkingType("valet")
                  }
                  disabled={loading}
                >
                  <Car />
                  Valet
                </button>

                <button
                  type="button"
                  className={`type-btn ${parkingType === "self"
                    ? "active"
                    : ""
                    }`}
                  onClick={() =>
                    setParkingType("self")
                  }
                  disabled={loading}
                >
                  <ParkingSquare />
                  Self Park
                </button>
              </div>
            </div>

            <div className="modal-field payment-fields">
              <label>
                Payment{" "}
                <span className="required">*</span>
              </label>

              <div className="parking-type-toggle">
                <button
                  type="button"
                  className={`type-btn ${paymentMethod === "cash"
                    ? "active"
                    : ""
                    }`}
                  onClick={() => setPaymentMethod("cash")}
                  disabled={loading}
                >
                  <Banknote />
                  Cash
                </button>

                <button
                  type="button"
                  className={`type-btn ${paymentMethod === "online"
                    ? "active"
                    : ""
                    }`}
                  onClick={() => setPaymentMethod("online")}
                  disabled={loading}
                >
                  <CreditCard />
                  Online
                </button>
              </div>

              <div className="modal-input-wrap">
                <span className="payment-currency">₹</span>

                <input
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) =>
                    setAmount(event.target.value)
                  }
                  placeholder="Amount collected"
                  disabled={loading}
                />
              </div>

              <small className="payment-help">
                Payment is collected before check-in and
                printed on the parking receipt.
              </small>
            </div>

            <div className="modal-field inspection-fields">
              <label>
                Vehicle Inspection{" "}
                <span className="required">*</span>
              </label>

              <div className="inspection-condition-toggle">
                <button
                  type="button"
                  className={`type-btn ${conditionStatus === "good"
                    ? "active"
                    : ""
                    }`}
                  onClick={() =>
                    setConditionStatus("good")
                  }
                  disabled={loading}
                >
                  Good
                </button>

                <button
                  type="button"
                  className={`type-btn ${conditionStatus === "damaged"
                    ? "active damaged"
                    : ""
                    }`}
                  onClick={() =>
                    setConditionStatus("damaged")
                  }
                  disabled={loading}
                >
                  Damaged
                </button>
              </div>

              {conditionStatus === "damaged" && (
                <textarea
                  value={damageDescription}
                  onChange={(event) =>
                    setDamageDescription(
                      event.target.value
                    )
                  }
                  placeholder="Describe visible damage..."
                  disabled={loading}
                  required
                />
              )}

              <textarea
                value={inspectionNotes}
                onChange={(event) =>
                  setInspectionNotes(
                    event.target.value
                  )
                }
                placeholder="Inspection notes (optional)"
                disabled={loading}
              />

              <div className="inspection-upload-wrapper">
                <label className="inspection-upload-label">
                  <span className="inspection-upload-icon">
                    <Upload size={19} />
                  </span>
                  <span className="inspection-upload-copy">
                    <strong>Add vehicle photos</strong>
                    <small>Choose images from your device</small>
                  </span>

                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={
                      handleInspectionPhotoChange
                    }
                    disabled={loading}
                  />
                </label>

                <small className="inspection-upload-help">
                  JPG, PNG or WebP · Up to 10 MB per image · Maximum {MAX_INSPECTION_PHOTOS} photos
                </small>
              </div>

              {inspectionPhotos.length > 0 && (
                <div className="inspection-photo-previews">
                  {inspectionPhotos.map(
                    ({ file, previewUrl }, index) => (
                      <div
                        className="inspection-photo-preview"
                        key={`${file.name}-${file.lastModified}-${index}`}
                      >
                        <img
                          src={previewUrl}
                          alt={`Inspection preview ${index + 1
                            }`}
                        />

                        <div className="inspection-photo-info">
                          <span title={file.name}>
                            {file.name}
                          </span>

                          <small>
                            {(
                              file.size /
                              (1024 * 1024)
                            ).toFixed(2)}{" "}
                            MB
                          </small>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            removeInspectionPhoto(
                              index
                            )
                          }
                          disabled={loading}
                          title="Remove photo"
                        >
                          <Trash2 size={14} />
                          Remove
                        </button>
                      </div>
                    )
                  )}
                </div>
              )}

              {inspectionPhotos.length > 0 && (
                <small className="inspection-photo-count">
                  {inspectionPhotos.length} photo
                  {inspectionPhotos.length !== 1
                    ? "s"
                    : ""}{" "}
                  selected
                </small>
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="modal-btn-secondary"
                onClick={onClose}
                disabled={loading}
              >
                Cancel
              </button>

              <button
                type="submit"
                className="modal-btn-primary"
                disabled={
                  loading || uploadingPhotos
                }
              >
                {uploadingPhotos
                  ? "Uploading Photos..."
                  : loading
                    ? "Checking In..."
                    : "Confirm Check-In"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default CheckInVehicleModal;
